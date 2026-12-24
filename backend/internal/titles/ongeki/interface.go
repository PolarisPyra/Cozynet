package ongeki

import (
	"fmt"
	"path/filepath"
	"strconv"

	"github.com/PolarisPyra/Cozynet/backend/internal/assetname"
	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
	"github.com/PolarisPyra/Cozynet/backend/internal/unity"
)

// Pictures the website needs that belong to no item (not in ARTEMiS): the
// game's logo and the badges of a score. They are sprites of the game's own
// interface, in the assets files of mu3_Data. Kinds are the names of the
// image folders.
const (
	kindLogo  = "logos"  // key: the game version
	kindBadge = "badges" // key: the names in interfaceSprites
)

// interfaceFiles are the assets files the sprites are in. Their textures are
// in a .resS file next to each.
var interfaceFiles = []string{"resources.assets", "sharedassets5.assets"}

// interfaceSprites says which sprite of the game is which picture. The logo
// has no key here, it gets the version of the import.
var interfaceSprites = []struct {
	kind, key, sprite string
}{
	{kindLogo, "", "UI_ADT_TitleLogo_logo_01"},
	{kindBadge, "allbreakplus", "UI_SLC_MusicSelect_HornorBadge_ABPlus"},
	{kindBadge, "allbreak", "UI_SLC_MusicSelect_HornorBadge_AB"},
	{kindBadge, "fullbell", "UI_SLC_MusicSelect_HornorBadge_FB"},
	{kindBadge, "fullcombo", "UI_SLC_MusicSelect_HornorBadge_FC"},
	{kindBadge, "SSS+", "UI_SLC_MusicSelect_HornorBadge_SSSplus"},
	{kindBadge, "SSS", "UI_SLC_MusicSelect_HornorBadge_SSS"},
	{kindBadge, "SS", "UI_SLC_MusicSelect_HornorBadge_SS"},
	{kindBadge, "S", "UI_SLC_MusicSelect_HornorBadge_S"},
	{kindBadge, "AAA", "UI_SLC_MusicSelect_HornorBadge_AAA"},
	{kindBadge, "AA", "UI_SLC_MusicSelect_HornorBadge_AA"},
	{kindBadge, "A", "UI_SLC_MusicSelect_HornorBadge_A"},
	{kindBadge, "BBB", "UI_SLC_MusicSelect_HornorBadge_BBB"},
	{kindBadge, "BB", "UI_SLC_MusicSelect_HornorBadge_BB"},
	{kindBadge, "B", "UI_SLC_MusicSelect_HornorBadge_B"},
	{kindBadge, "C", "UI_SLC_MusicSelect_HornorBadge_C"},
	{kindBadge, "D", "UI_SLC_MusicSelect_HornorBadge_D"},
	{kindBadge, "platinumstar", "UI_CMN_Platinum_Star_1"}, // the row with one star
}

// ReadInterface cuts the pictures of the interface out of the game whose
// mu3_Data folder this is. A picture that is missing is logged and left out.
func (r *Reader) ReadInterface(dataDir string) {
	defer r.bar.Add(len(interfaceSprites))
	r.Log.Infof("Reading interface pictures from %s", dataDir)
	var files []string
	for _, f := range interfaceFiles {
		p := filepath.Join(dataDir, f)
		if !pyExists(p) {
			r.Log.Warnf("%s not found, interface pictures will not be read", p)
			return
		}
		files = append(files, p, p+".resS")
	}
	env, err := unity.LoadFiles(files...)
	if err != nil {
		r.Log.Warnf("Could not load the interface pictures: %v", err)
		return
	}
	sprites := map[string]*unity.Object{}
	for _, o := range env.Objects() {
		if o.ClassID != unity.ClassSprite {
			continue
		}
		if t, err := o.Read(); err == nil {
			if name, _ := t["m_Name"].(string); name != "" {
				sprites[name] = o
			}
		}
	}
	for _, p := range interfaceSprites {
		key := p.key
		if p.kind == kindLogo {
			key = strconv.FormatInt(r.Version, 10)
		}
		name := assetname.Hash(r.HmacKey, fmt.Sprintf("%s_%s_%d.webp", p.kind, key, r.Version))
		if err := saveSprite(sprites[p.sprite], ImgDir+"/"+p.kind+"/"+name); err != nil {
			r.Log.Warnf("Could not extract %s: %v", p.sprite, err)
			continue
		}
		r.Data.Cozynet.PutInterface(r.ctx, r.Version, p.kind, key, name)
	}
}

func saveSprite(o *unity.Object, file string) error {
	if o == nil {
		return fmt.Errorf("the game has no such picture")
	}
	if pyExists(file) {
		return nil
	}
	img, err := unity.SpriteImage(o)
	if err != nil {
		return err
	}
	if img, err = imgcodec.Trim(img, 1); err != nil {
		return err
	}
	b, err := imgcodec.EncodeWebP(img)
	if err != nil {
		return err
	}
	return imgcodec.Save(file, b)
}
