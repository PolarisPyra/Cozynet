package chuniread

import (
	"errors"
	"fmt"
	"image"
	"image/draw"
	"os"
	"path/filepath"
	"strconv"

	"github.com/PolarisPyra/Cozynet/backend/internal/assetname"
)

// Pictures the website needs that belong to no item: the version logos, the
// plates behind the trophies, the badges of the result screen and the penguin
// under the avatar items. The game has them in the textures of its interface
// (surfboard, next to A000), and its scenes say where. Kinds are the names of
// the image folders.
const (
	kindLogo   = "logos"            // key: the game version
	kindPlate  = "honorBackgrounds" // key: the trophy's rareType
	kindBadge  = "badges"           // key: the names in resultBadges
	kindAvatar = "avatarStatic"     // key: skin, face, leftHand, rightHand
)

// interfacePicture is one picture to cut out.
type interfacePicture struct {
	kind, key string
	make      func() (*image.NRGBA, error)
}

const (
	logoScene   = "common/versionLogo/CHU_UI_Common_VersionLogo_00.srd"
	logoLayer   = "L_CHU_UI_Common_VersionLogo_00"
	plateScene  = "common/trophyRank/CHU_UI_Character_title_rank_00_v10.srd"
	plateLayer  = "L_player_character_title_rank_big_org"
	badgeScene  = "play/result/CHU_UI_Result_01_v10.srd"
	badgeLayer  = "L_Result_sco_award"
	avatarScene = "play/select/CHU_UI_Select_00_v10.srd"
	faceScene   = "common/commonAvatar/CHU_UI_Common_Avatar_Position_00.srd"

	// skinTexture is the bare penguin, an avatar accessory of its own.
	skinTexture = "avatarAccessory/avatarAccessory01400001/CHU_UI_Avatar_Tex_01400001.dds"
)

// resultBadges says where the lit badges are in badgeLayer: the picture list
// and the entry in it.
var resultBadges = []struct {
	key         string
	list, entry int
}{
	{"alljusticecritical", 1, 0},
	{"alljustice", 4, 0},
	{"fullcombo", 7, 0},
	{"fullchain", 10, 1},
	{"fullchain_rainbow", 10, 2},
	{"clear", 16, 2},
	{"hard", 16, 3},
	{"brave", 16, 4},
	{"absolute", 16, 5},
	{"catastrophy", 16, 7},
}

// logoVersion is the game version of an entry in the logo list. PARADISE and
// PARADISE LOST are one version with two logos; the second is used.
func logoVersion(entry int) (int, bool) {
	switch {
	case entry < 10:
		return entry, true
	case entry == 10:
		return 0, false
	}
	return entry - 1, true
}

// surfboard cuts pictures out of the interface textures of a game.
type surfboard struct {
	dir      string
	textures map[string]*image.NRGBA
}

// texture loads a texture once.
func (s *surfboard) texture(name string) (*image.NRGBA, error) {
	if img, ok := s.textures[name]; ok {
		return img, nil
	}
	b, err := os.ReadFile(filepath.Join(s.dir, "texture", filepath.Base(name)+".dds"))
	if err != nil {
		return nil, err
	}
	img, err := decodeImage(b)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	s.textures[name] = img
	return img, nil
}

func (s *surfboard) cut(p texturePart) (*image.NRGBA, error) {
	img, err := s.texture(p.texture)
	if err != nil {
		return nil, err
	}
	if p.area.Empty() || !p.area.In(img.Rect) {
		return nil, fmt.Errorf("%s has no area %v", p.texture, p.area)
	}
	dst := image.NewNRGBA(image.Rect(0, 0, p.area.Dx(), p.area.Dy()))
	draw.Draw(dst, dst.Rect, img, p.area.Min, draw.Src)
	return dst, nil
}

// Plates and badges have a soft shadow, which is left out; trimming everything
// below this alpha leaves the shape itself.
const shadowAlpha = 64

// cutTrimmed leaves out the border that is more transparent than minAlpha.
func (s *surfboard) cutTrimmed(p texturePart, minAlpha uint8) (*image.NRGBA, error) {
	img, err := s.cut(p)
	if err != nil {
		return nil, err
	}
	return trim(img, minAlpha)
}

// interfacePictures lists the pictures of the game whose data folders these
// are. A group the game does not have is logged and left out.
func (r *reader) interfacePictures(dataDirs []string) []interfacePicture {
	var out []interfacePicture
	for _, dir := range dataDirs {
		s := &surfboard{dir: filepath.Join(filepath.Dir(dir), "surfboard"), textures: map[string]*image.NRGBA{}}
		if !isDir(s.dir) {
			continue // option folders have none
		}
		for _, group := range []struct {
			kind string
			list func(*surfboard) ([]interfacePicture, error)
		}{
			{kindLogo, logoPictures},
			{kindPlate, platePictures},
			{kindBadge, badgePictures},
			{kindAvatar, func(s *surfboard) ([]interfacePicture, error) { return avatarPictures(s, dataDirs) }},
		} {
			pictures, err := group.list(s)
			if err != nil {
				r.log.Warnf("No %s pictures: %v", group.kind, err)
				continue
			}
			out = append(out, pictures...)
		}
		return out
	}
	return nil
}

// layerList opens a scene and gets one of its picture lists.
func (s *surfboard) layerList(path, layer string, n int) (*scene, []cropRef, error) {
	sc, err := readScene(filepath.Join(s.dir, filepath.FromSlash(path)))
	if err != nil {
		return nil, nil, err
	}
	list := sc.list(layer, n)
	if len(list) == 0 {
		return nil, nil, fmt.Errorf("%s has no pictures in %s", pathName(path), layer)
	}
	return sc, list, nil
}

func logoPictures(s *surfboard) ([]interfacePicture, error) {
	sc, list, err := s.layerList(logoScene, logoLayer, 0)
	if err != nil {
		return nil, err
	}
	var out []interfacePicture
	for i, c := range list {
		version, ok := logoVersion(i)
		if !ok {
			continue
		}
		if p, ok := sc.part(c); ok {
			out = append(out, interfacePicture{kindLogo, strconv.Itoa(version),
				func() (*image.NRGBA, error) { return s.cutTrimmed(p, 1) }})
		}
	}
	return out, nil
}

func platePictures(s *surfboard) ([]interfacePicture, error) {
	sc, list, err := s.layerList(plateScene, plateLayer, 0)
	if err != nil {
		return nil, err
	}
	var out []interfacePicture
	for rareType, c := range list {
		if p, ok := sc.part(c); ok {
			out = append(out, interfacePicture{kindPlate, strconv.Itoa(rareType),
				func() (*image.NRGBA, error) { return s.cutTrimmed(p, shadowAlpha) }})
		}
	}
	return out, nil
}

func badgePictures(s *surfboard) ([]interfacePicture, error) {
	sc, err := readScene(filepath.Join(s.dir, filepath.FromSlash(badgeScene)))
	if err != nil {
		return nil, err
	}
	var out []interfacePicture
	for _, b := range resultBadges {
		list := sc.list(badgeLayer, b.list)
		if b.entry >= len(list) {
			return nil, fmt.Errorf("%s has no badge %s", pathName(badgeScene), b.key)
		}
		p, ok := sc.part(list[b.entry])
		if !ok {
			return nil, fmt.Errorf("%s has no badge %s", pathName(badgeScene), b.key)
		}
		out = append(out, interfacePicture{kindBadge, b.key,
			func() (*image.NRGBA, error) { return s.cutTrimmed(p, shadowAlpha) }})
	}
	return out, nil
}

// avatarPictures is the penguin the avatar items are put on. The website shows
// it at half the size of the game's textures, like the items.
func avatarPictures(s *surfboard, dataDirs []string) ([]interfacePicture, error) {
	skin := ""
	for _, dir := range dataDirs {
		if p := filepath.Join(dir, filepath.FromSlash(skinTexture)); isFile(p) {
			skin = p
		}
	}
	if skin == "" {
		return nil, errors.New("avatarAccessory01400001 is missing")
	}
	bodyScene, err := readScene(filepath.Join(s.dir, filepath.FromSlash(avatarScene)))
	if err != nil {
		return nil, err
	}
	eyeScene, err := readScene(filepath.Join(s.dir, filepath.FromSlash(faceScene)))
	if err != nil {
		return nil, err
	}
	hand, ok1 := bodyScene.crop("CHU_UI_Common_Avatar_body_00", 0)
	beak, ok2 := bodyScene.crop("CHU_UI_Common_Avatar_body_00", 6)
	eyes, ok3 := eyeScene.crop("CHU_UI_Common_Avatar_face_00", 0)
	if !ok1 || !ok2 || !ok3 {
		return nil, errors.New("the scenes have no avatar parts")
	}

	rightHand := func() (*image.NRGBA, error) {
		img, err := s.cutTrimmed(hand, 1)
		if err != nil {
			return nil, err
		}
		return resizeBicubic(img, (img.Rect.Dx()+1)/2, (img.Rect.Dy()+1)/2)
	}
	return []interfacePicture{
		{kindAvatar, "skin", func() (*image.NRGBA, error) {
			b, err := os.ReadFile(skin)
			if err != nil {
				return nil, err
			}
			img, err := decodeImage(b)
			if err != nil {
				return nil, err
			}
			return resizeBicubic(img, img.Rect.Dx()/2, img.Rect.Dy()/2)
		}},
		{kindAvatar, "rightHand", rightHand},
		{kindAvatar, "leftHand", func() (*image.NRGBA, error) {
			img, err := rightHand()
			if err != nil {
				return nil, err
			}
			return mirror(img), nil
		}},
		{kindAvatar, "face", func() (*image.NRGBA, error) {
			// The eyes are drawn over the beak at the place they have on the
			// penguin; both textures have an empty border.
			face := image.NewNRGBA(image.Rect(0, 0, 116, 128))
			for _, part := range []struct {
				texturePart
				at image.Point
			}{{beak, image.Pt(7, 2)}, {eyes, image.Pt(-54, -2)}} {
				img, err := s.cut(part.texturePart)
				if err != nil {
					return nil, err
				}
				draw.Draw(face, img.Rect.Add(part.at), img, image.Point{}, draw.Over)
			}
			return resizeBicubic(face, 58, 64)
		}},
	}, nil
}

// readInterface converts the pictures and stores their names. The names have
// the version in them: a later version of the game can draw the same thing
// differently.
func (r *reader) readInterface(pictures []interfacePicture) {
	for _, p := range pictures {
		name := assetname.Hash(r.hmacKey, fmt.Sprintf("%s_%s_%d.webp", p.kind, p.key, r.version))
		if err := r.saveInterface(p, filepath.Join(assetDir, p.kind, name)); err != nil {
			r.log.Warnf("Failed to convert %s %s: %v", p.kind, p.key, err)
		} else if _, ok := r.data.Cozynet.PutInterface(r.ctx, r.version, p.kind, p.key, name); ok {
			r.log.Infof("Inserted %s %s", p.kind, p.key)
		} else {
			r.log.Warnf("Failed to insert %s %s", p.kind, p.key)
		}
		r.bar.Add(1)
	}
}

func (r *reader) saveInterface(p interfacePicture, file string) error {
	if exists(file) {
		return nil
	}
	img, err := p.make()
	if err != nil {
		return err
	}
	return saveWebP(img, file)
}

// trim cuts off the border that is more transparent than minAlpha.
func trim(img *image.NRGBA, minAlpha uint8) (*image.NRGBA, error) {
	var box image.Rectangle
	for y := range img.Rect.Dy() {
		for x := range img.Rect.Dx() {
			if img.Pix[y*img.Stride+x*4+3] >= minAlpha {
				box = box.Union(image.Rect(x, y, x+1, y+1))
			}
		}
	}
	if box.Empty() {
		return nil, errors.New("the picture is empty")
	}
	dst := image.NewNRGBA(image.Rect(0, 0, box.Dx(), box.Dy()))
	draw.Draw(dst, dst.Rect, img, box.Min, draw.Src)
	return dst, nil
}

func mirror(img *image.NRGBA) *image.NRGBA {
	w, h := img.Rect.Dx(), img.Rect.Dy()
	dst := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			copy(dst.Pix[y*dst.Stride+(w-1-x)*4:][:4], img.Pix[y*img.Stride+x*4:][:4])
		}
	}
	return dst
}
