package chuniread

import (
	"encoding/binary"
	"image"
	"image/color"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
)

// sceneChunk is one chunk of a SurfRide scene.
func sceneChunk(tag string, body []byte) []byte {
	b := binary.LittleEndian.AppendUint32([]byte("vtc0"), uint32(8+len(body)))
	return append(append(append(b, tag...), 0, 0, 0, 0), body...)
}

func sceneName(key byte, name string) []byte {
	return append([]byte{key, 2, byte(len(name))}, name...)
}

func sceneCrops(rects ...image.Rectangle) []byte {
	var b []byte
	for _, r := range rects {
		b = append(b, 0x65, 0x45, 2)
		for _, v := range []int{r.Min.X, r.Min.Y, r.Max.X, r.Max.Y} {
			b = binary.LittleEndian.AppendUint16(b, uint16(v))
		}
	}
	return b
}

func sceneList(refs ...cropRef) []byte {
	var b []byte
	for _, r := range refs {
		b = binary.LittleEndian.AppendUint16(append(b, 0x4a, 0x45, 0), r.texture)
		b = binary.LittleEndian.AppendUint16(b, r.crop)
	}
	return b
}

func join(parts ...[]byte) []byte {
	var out []byte
	for _, p := range parts {
		out = append(out, p...)
	}
	return out
}

func TestParseScene(t *testing.T) {
	one, two := image.Rect(1, 2, 3, 4), image.Rect(0, 0, 300, 20)
	b := join([]byte("SRFF header"),
		sceneChunk("TEX ", sceneName(0x61, "tex_a")), sceneChunk("CROP", sceneCrops(one)),
		sceneChunk("TEX ", sceneName(0x61, "tex_b")), sceneChunk("CROP", sceneCrops(one, two)),
		sceneChunk("LAYR", sceneName(3, "first")), sceneChunk("CREF", sceneList(cropRef{1, 1})),
		sceneChunk("NODE", []byte{1, 2, 3}),
		sceneChunk("CREF", sceneList(cropRef{0, 0}, cropRef{0xffff, 0xffff}, cropRef{0, 9})),
		sceneChunk("LAYR", sceneName(3, "second")), sceneChunk("CREF", sceneList(cropRef{0, 0})))
	s, err := parseScene(b)
	if err != nil {
		t.Fatal(err)
	}
	if p, ok := s.part(s.list("first", 0)[0]); !ok || p != (texturePart{"tex_b", two}) {
		t.Errorf("first list: %v %v", p, ok)
	}
	list := s.list("first", 1)
	if len(list) != 3 {
		t.Fatalf("second list: %v", list)
	}
	if p, ok := s.part(list[0]); !ok || p != (texturePart{"tex_a", one}) {
		t.Errorf("second list: %v %v", p, ok)
	}
	for _, c := range list[1:] {
		if _, ok := s.part(c); ok {
			t.Errorf("%v should have no picture", c)
		}
	}
	if len(s.list("second", 0)) != 1 || s.list("second", 1) != nil || s.list("third", 0) != nil {
		t.Error("lists of the wrong layer")
	}
	if p, ok := s.crop("tex_b", 1); !ok || p.area != two {
		t.Errorf("crop: %v %v", p, ok)
	}

	if _, err := parseScene([]byte("something else")); err == nil {
		t.Error("a file without chunks should fail")
	}
	// Cut off or damaged files give an error or less, never a panic.
	for i := range b {
		_, _ = parseScene(b[:i])
		bad := append([]byte{}, b...)
		bad[i] ^= 0xff
		_, _ = parseScene(bad)
	}
}

func TestLogoVersion(t *testing.T) {
	for entry, want := range map[int]int{0: 0, 9: 9, 11: 10, 12: 11, 22: 21} {
		if v, ok := logoVersion(entry); !ok || v != want {
			t.Errorf("entry %d: version %d %v, want %d", entry, v, ok, want)
		}
	}
	if _, ok := logoVersion(10); ok {
		t.Error("PARADISE has the logo of PARADISE LOST")
	}
}

func TestTrimAndMirror(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 6, 5))
	if _, err := imgcodec.Trim(img, 1); err == nil {
		t.Error("an empty picture should fail")
	}
	img.SetNRGBA(1, 2, color.NRGBA{1, 0, 0, 255})
	img.SetNRGBA(3, 3, color.NRGBA{2, 0, 0, 1})
	got, err := imgcodec.Trim(img, 1)
	if err != nil {
		t.Fatal(err)
	}
	if got.Rect != image.Rect(0, 0, 3, 2) || px(got, 0, 0)[0] != 1 || px(got, 2, 1)[0] != 2 {
		t.Errorf("trim: %v %v", got.Rect, got.Pix)
	}
	if got, err := imgcodec.Trim(img, 2); err != nil || got.Rect != image.Rect(0, 0, 1, 1) {
		t.Errorf("trim without the shadow: %v %v", got, err)
	}
	if m := mirror(got); px(m, 2, 0)[0] != 1 || px(m, 0, 1)[0] != 2 {
		t.Errorf("mirror: %v", m.Pix)
	}
}
