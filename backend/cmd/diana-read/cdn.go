package main

import (
	"fmt"
	"os"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/cdn"
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// uploadAssets sends the game's extracted images to the CDN configured
// in core.yaml, skipping files the server already has.
func uploadAssets(cfg *config.Core, game string, dryRun bool, log *logging.Logger) error {
	module, _, ok := hashedAssetConfig(strings.ToUpper(game))
	if !ok {
		log.Infof("CDN: %s has no images to upload", game)
		return nil
	}
	remote := cfg.Cdn.Path(module)
	if remote == "" {
		log.Warnf("CDN: cdn.paths.%s is not set in core.yaml, not uploading", module)
		return nil
	}
	local := assetDirs[module]
	if _, err := os.Stat(local); err != nil {
		log.Warnf("CDN: %s not found in the working directory, nothing to upload", local)
		return nil
	}
	if cfg.Cdn.Host() == "" {
		return fmt.Errorf("CDN: cdn.host is not set in core.yaml")
	}
	mode := "FTP"
	if cfg.Cdn.TLS() {
		mode = "FTPS"
	}
	log.Infof("CDN: connecting to %s:%d (%s)", cfg.Cdn.Host(), cfg.Cdn.Port(), mode)
	c, err := cdn.Dial(cdn.Options{
		Host: cfg.Cdn.Host(), Port: cfg.Cdn.Port(),
		User: cfg.Cdn.Username(), Password: cfg.Cdn.Password(), TLS: cfg.Cdn.TLS(),
	})
	if err != nil {
		return fmt.Errorf("CDN: %w", err)
	}
	defer c.Close()
	st, err := cdn.Sync(c, local, remote, dryRun, log)
	verb := "uploaded"
	if dryRun {
		verb = "would upload"
	}
	log.Infof("CDN: %s %d files (%.1f MB), %d already there, %d folders checked", verb, st.Uploaded, float64(st.Bytes)/1e6, st.Skipped, st.Dirs)
	if err != nil {
		return fmt.Errorf("CDN: %w (run again to continue; uploaded files are skipped)", err)
	}
	return nil
}
