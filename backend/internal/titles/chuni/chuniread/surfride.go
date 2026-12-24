package chuniread

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"os"
)

// scene is what the importer needs of a SurfRide scene (.srd), the format of
// the game's interface: which part of which texture a layer shows.
type scene struct {
	textures []sceneTexture
	// layers has the picture lists of each layer, in file order. An image that
	// can change has one entry per state.
	layers map[string][][]cropRef
}

type sceneTexture struct {
	name  string // file name without .dds
	crops []image.Rectangle
}

// cropRef is a crop of a texture; 0xffff in both means no picture.
type cropRef struct{ texture, crop uint16 }

func readScene(path string) (*scene, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	s, err := parseScene(b)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", pathName(path), err)
	}
	return s, nil
}

var errScene = errors.New("not a SurfRide scene this importer knows")

// parseScene goes through the chunks of the file: "vtc0", the size, a tag of
// four letters, two counts and then fields, which start with a key and a type.
func parseScene(b []byte) (*scene, error) {
	start := bytes.Index(b, []byte("vtc0"))
	if start < 0 {
		return nil, errScene
	}
	s := &scene{layers: map[string][][]cropRef{}}
	layer := ""
	for b = b[start:]; len(b) >= 8 && string(b[:4]) == "vtc0"; {
		n := uint64(binary.LittleEndian.Uint32(b[4:]))
		if n < 8 || n > uint64(len(b)-8) {
			return nil, errScene
		}
		tag, body := string(b[8:12]), b[16:8+n]
		b = b[8+n:]
		switch tag {
		case "LAYR":
			name, ok := sceneString(body, 0x03)
			if !ok {
				return nil, errScene
			}
			layer = name
		case "TEX ":
			name, ok := sceneString(body, 0x61)
			if !ok {
				return nil, errScene
			}
			s.textures = append(s.textures, sceneTexture{name: name})
		case "CROP":
			if len(s.textures) == 0 {
				return nil, errScene
			}
			t := &s.textures[len(s.textures)-1]
			for ; len(body) >= 11 && body[0] == 0x65; body = body[11:] {
				if body[1] != 0x45 || body[2] != 2 {
					return nil, errScene
				}
				at := func(i int) int { return int(binary.LittleEndian.Uint16(body[3+2*i:])) }
				t.crops = append(t.crops, image.Rect(at(0), at(1), at(2), at(3)))
			}
		case "CREF":
			var list []cropRef
			for ; len(body) >= 7 && body[0] == 0x4a; body = body[7:] {
				list = append(list, cropRef{binary.LittleEndian.Uint16(body[3:]), binary.LittleEndian.Uint16(body[5:])})
			}
			s.layers[layer] = append(s.layers[layer], list)
		}
	}
	return s, nil
}

// sceneString is the text field with this key.
func sceneString(b []byte, key byte) (string, bool) {
	i := bytes.Index(b, []byte{key, 0x02})
	if i < 0 || i+3 > len(b) || i+3+int(b[i+2]) > len(b) {
		return "", false
	}
	return string(b[i+3 : i+3+int(b[i+2])]), true
}

// list is one of the picture lists of a layer, nil if there is none.
func (s *scene) list(layer string, n int) []cropRef {
	if lists := s.layers[layer]; n < len(lists) {
		return lists[n]
	}
	return nil
}

// part looks up a crop: the texture's name and the area.
func (s *scene) part(c cropRef) (texturePart, bool) {
	if int(c.texture) >= len(s.textures) {
		return texturePart{}, false
	}
	t := s.textures[c.texture]
	if int(c.crop) >= len(t.crops) {
		return texturePart{}, false
	}
	return texturePart{t.name, t.crops[c.crop]}, true
}

// crop finds a crop by the texture's name. The same texture can be in a scene
// more than once, with fewer crops.
func (s *scene) crop(texture string, n int) (texturePart, bool) {
	for _, t := range s.textures {
		if t.name == texture && n < len(t.crops) {
			return texturePart{t.name, t.crops[n]}, true
		}
	}
	return texturePart{}, false
}

// texturePart is an area of one of the interface textures.
type texturePart struct {
	texture string
	area    image.Rectangle
}
