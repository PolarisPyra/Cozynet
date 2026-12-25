package main

import (
	"fmt"
	"os"

	"github.com/PolarisPyra/Cozynet/backend/internal/cdn"
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
)

func openCDN(cfg *config.Core, log *logging.Logger) (cdn.Storage, error) {
	opts := cdn.Options{
		Protocol: cfg.Cdn.Protocol(),
		Host:     cfg.Cdn.Host(),
		Port:     cfg.Cdn.Port(),
		User:     cfg.Cdn.Username(),
		Password: cfg.Cdn.Password(),
		TLS:      cfg.Cdn.TLS(),
	}
	proto, err := cdn.ResolveProtocol(opts)
	if err != nil {
		return nil, fmt.Errorf("CDN: %w", err)
	}
	if proto == "bunny" {
		log.Infof("CDN: connecting to %s (Bunny HTTP/2)", opts.Host)
	} else {
		mode := "FTP"
		if opts.TLS {
			mode = "FTPS"
		}
		log.Infof("CDN: connecting to %s:%d (%s)", opts.Host, opts.Port, mode)
	}
	s, _, err := cdn.Open(opts)
	if err != nil {
		return nil, fmt.Errorf("CDN: %w", err)
	}
	return s, nil
}

// uploadAssets sends the game's extracted images to the CDN configured
// in core.yaml, skipping files that already match remotely unless opts.Force is set.
func uploadAssets(cfg *config.Core, g pictureGame, opts cdn.SyncOptions, log *logging.Logger, bar *progress.Bar) error {
	if _, err := os.Stat(g.local); err != nil {
		log.Warnf("CDN: %s not found in the working directory, nothing to upload", g.local)
		return nil
	}
	remote := cfg.Cdn.Path(g.module)
	if !opts.DryRun {
		bar.Start("Uploading")
		defer bar.Stop()
	}
	s, err := openCDN(cfg, log)
	if err != nil {
		return err
	}
	defer s.Close()
	st, err := cdn.Sync(s, g.local, remote, opts, log, bar)
	if err != nil {
		bar.Stop()
	} else {
		bar.Finish()
	}
	verb := "uploaded"
	if opts.DryRun {
		verb = "would upload"
	}
	log.Infof("CDN: %s %d files (%.1f MB) to %s, %d already there, %d folders checked", verb, st.Uploaded, float64(st.Bytes)/1e6, remote, st.Skipped, st.Dirs)
	if err != nil {
		return fmt.Errorf("CDN: %w (run again to continue; uploaded files are skipped)", err)
	}
	return nil
}
