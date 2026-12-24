package main

import (
	"errors"
	"fmt"
	"path/filepath"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/idac"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/mai2"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/ongeki"
)

// pictureGame is a game whose reader extracts images.
type pictureGame struct {
	module string // the name of its yaml, and of its path in cdn.paths
	local  string // where the reader writes, relative to the working directory
}

// pictureGameFor returns ok = false for games without images.
func pictureGameFor(game string) (g pictureGame, ok bool) {
	switch strings.ToUpper(game) {
	case chuniconst.GameCode, chuniconst.GameCodeNew, chuniconst.GameCodeInt, chuniconst.GameCodeCn:
		return pictureGame{"chuni", "titles/chuni/assets/img"}, true
	case ongeki.GameCode:
		return pictureGame{"ongeki", "titles/ongeki/img"}, true
	case mai2.GameCodeDX, mai2.GameCodeDXInt, mai2.GameCodeDXCN:
		return pictureGame{"mai2", "titles/mai2/img"}, true
	case idac.GameCode:
		return pictureGame{"idac", "titles/idac/img"}, true
	}
	return pictureGame{}, false
}

// checkAssetKey fails without the key that hashes the image names. The key
// was in each game's yaml before, so it says when one is still there.
func (g pictureGame) checkAssetKey(cfg *config.Core, cfgDir string) error {
	if cfg.Cdn.AssetHmacKey() != "" {
		return nil
	}
	file := filepath.Join(cfgDir, g.module+".yaml")
	old, err := config.Load(g.module, file)
	if err != nil {
		return err
	}
	if old.Str("", "read", "asset_hmac_key") != "" {
		return fmt.Errorf("cdn.asset_hmac_key is not set in core.yaml: move read.asset_hmac_key there from %s, all games share it now", file)
	}
	return errors.New("cdn.asset_hmac_key is not set in core.yaml: it hashes the names of the images. Make one with: openssl rand -hex 32")
}

// checkUpload fails when core.yaml does not say where to upload to.
func (g pictureGame) checkUpload(cfg *config.Core) error {
	switch {
	case cfg.Cdn.Host() == "":
		return errors.New("CDN: cdn.host is not set in core.yaml")
	case cfg.Cdn.Path(g.module) == "":
		return fmt.Errorf("CDN: cdn.paths.%s is not set in core.yaml (--no-cdn imports without uploading)", g.module)
	}
	return nil
}
