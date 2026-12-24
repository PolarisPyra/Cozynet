package main

import (
	"os"
	"path/filepath"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/idac"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/mai2"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/ongeki"
)

// hashedAssetConfig maps the game codes whose readers name image files
// with read.asset_hmac_key to the yaml that holds the key.
func hashedAssetConfig(game string) (module, file string, ok bool) {
	switch game {
	case chuniconst.GameCode, chuniconst.GameCodeNew, chuniconst.GameCodeInt, chuniconst.GameCodeCn:
		return "chuni", chuniconst.ConfigName, true
	case ongeki.GameCode:
		return "ongeki", ongeki.ConfigName, true
	case mai2.GameCodeDX, mai2.GameCodeDXInt, mai2.GameCodeDXCN:
		return "mai2", mai2.ConfigName, true
	case idac.GameCode:
		return "idac", idac.ConfigName, true
	}
	return "", "", false
}

// assetDirs are the folders (relative to the working directory) the
// readers extract each title's images to.
var assetDirs = map[string]string{
	"chuni":  "titles/chuni/assets/img",
	"ongeki": "titles/ongeki/img",
	"mai2":   "titles/mai2/img",
	"idac":   "titles/idac/img",
}

// missingAssetKey reports the yaml path when the game's config is absent
// from cfgDir and no CFG_<module>_read_asset_hmac_key override is set.
// Without it the reader keeps the original image names, which do not
// match rows imported with a key.
func missingAssetKey(game, cfgDir string) (string, bool) {
	module, file, ok := hashedAssetConfig(strings.ToUpper(game))
	if !ok || module == "idac" { // whose key and idac.yaml are optional
		return "", false
	}
	if _, set := os.LookupEnv("CFG_" + module + "_read_asset_hmac_key"); set {
		return "", false
	}
	p := filepath.Join(cfgDir, file)
	if _, err := os.Stat(p); err == nil {
		return "", false
	}
	return p, true
}
