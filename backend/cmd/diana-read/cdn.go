package main

import (
	"fmt"
	"os"

	"github.com/PolarisPyra/Cozynet/backend/internal/cdn"
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
)

// uploadAssets sends the game's extracted images to the CDN configured
// in core.yaml, skipping files the server already has.
func uploadAssets(cfg *config.Core, g pictureGame, dryRun bool, log *logging.Logger, bar *progress.Bar) error {
	if _, err := os.Stat(g.local); err != nil {
		log.Warnf("CDN: %s not found in the working directory, nothing to upload", g.local)
		return nil
	}
	remote := cfg.Cdn.Path(g.module)
	mode := "FTP"
	if cfg.Cdn.TLS() {
		mode = "FTPS"
	}
	if !dryRun {
		bar.Start("Uploading")
		defer bar.Stop()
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
	st, err := cdn.Sync(c, g.local, remote, dryRun, log, bar)
	if err != nil {
		bar.Stop()
	} else {
		bar.Finish()
	}
	verb := "uploaded"
	if dryRun {
		verb = "would upload"
	}
	log.Infof("CDN: %s %d files (%.1f MB) to %s, %d already there, %d folders checked", verb, st.Uploaded, float64(st.Bytes)/1e6, remote, st.Skipped, st.Dirs)
	if err != nil {
		return fmt.Errorf("CDN: %w (run again to continue; uploaded files are skipped)", err)
	}
	return nil
}
