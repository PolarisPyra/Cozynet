package idac

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/errgroup"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// AnnounceSubdir is the folder under titles/idac/img (and cdn.paths.idac) that
// holds mirrored time-release announcement images (.djg / .dpg).
const AnnounceSubdir = "pictures"

// maxAnnounceBytes bounds a single downloaded announcement file (largest
// observed retail asset is ~2.4 MB).
const maxAnnounceBytes = 64 << 20

// AnnounceFilename extracts the validated asset filename from an announcement
// image URL (e.g. "http://sdgt-dist.am-all.net/pictures/adv-....djg" ->
// "adv-....djg"). Non-HTTP URLs, empty strings, and unsafe paths return false.
func AnnounceFilename(rawURL string) (string, bool) {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return "", false
	}
	u, err := url.Parse(rawURL)
	if err != nil || u.Host == "" {
		return "", false
	}
	if !strings.EqualFold(u.Scheme, "http") && !strings.EqualFold(u.Scheme, "https") {
		return "", false
	}
	name := path.Base(u.Path)
	if name == "" || name == "." || name == ".." || name == "/" || strings.HasPrefix(name, ".") {
		return "", false
	}
	for _, r := range name {
		if r == '/' || r == '\\' || r < 0x20 || r == 0x7f {
			return "", false
		}
	}
	return name, true
}

// collectAnnounceURLs adds every valid remote annaunce_image URL in data to
// dst keyed by its filename.
func collectAnnounceURLs(dst map[string]string, data *jsonx.Obj) {
	if data == nil {
		return
	}
	for _, item := range data.Objs("annaunce_image") {
		raw := strings.TrimSpace(str(item, "url"))
		if name, ok := AnnounceFilename(raw); ok {
			if _, exists := dst[name]; !exists {
				dst[name] = raw
			}
		}
	}
}

// announceBaseURL returns the public base URL used to serve mirrored
// announcement pictures to cabinets (without trailing slash), or "" if neither
// idac.yaml server.announce_url nor core.yaml cdn.public_url is configured.
func announceBaseURL(core *config.Core, cfg *Config) string {
	if cfg != nil {
		if u := strings.TrimRight(strings.TrimSpace(cfg.AnnounceURL()), "/"); u != "" {
			return u
		}
	}
	if core != nil {
		if u := strings.TrimRight(strings.TrimSpace(core.Cdn.PublicURL()), "/"); u != "" {
			return u + "/idac/assets/" + AnnounceSubdir
		}
	}
	return ""
}

// rewriteAnnounceURLs returns a copy of data whose annaunce_image[].url entries
// point at baseURL/<filename>. When baseURL is empty, external URLs are cleared
// so cabinets never fetch assets from Sega's servers.
func rewriteAnnounceURLs(data *jsonx.Obj, baseURL string, log *logging.Logger) *jsonx.Obj {
	if data == nil {
		return nil
	}
	items := data.Objs("annaunce_image")
	if len(items) == 0 {
		return data
	}
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	out := data.Clone()
	rewritten := make([]any, len(items))
	stripped := 0
	for i, item := range items {
		c := item.Clone()
		if name, ok := AnnounceFilename(str(item, "url")); ok {
			if baseURL != "" {
				c.Set("url", baseURL+"/"+name)
			} else {
				c.Set("url", "")
				stripped++
			}
		}
		rewritten[i] = c
	}
	out.Set("annaunce_image", rewritten)
	if stripped > 0 && log != nil {
		log.Warnf("Cleared %d Sega announcement image URLs: set cdn.public_url in core.yaml (or server.announce_url in idac.yaml) to serve them from your CDN", stripped)
	}
	return out
}

// downloadAnnouncePictures mirrors any missing announcement files into dir.
// Existing non-empty local files are skipped. Individual HTTP failures (such as
// expired assets from old TimeReleaseData files) are logged as warnings so an
// import can still finish with all available assets.
func downloadAnnouncePictures(ctx context.Context, client *http.Client, dir string, urls map[string]string, log *logging.Logger) error {
	if len(urls) == 0 {
		return nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	var todo []string
	for name := range urls {
		if info, err := os.Stat(filepath.Join(dir, name)); err == nil && !info.IsDir() && info.Size() > 0 {
			continue
		}
		todo = append(todo, name)
	}
	existing := len(urls) - len(todo)
	if len(todo) == 0 {
		if log != nil {
			log.Infof("Announcement pictures: %d already in %s", existing, dir)
		}
		return nil
	}
	slices.Sort(todo)
	if client == nil {
		client = &http.Client{Timeout: 60 * time.Second}
	}

	var (
		mu         sync.Mutex
		downloaded int
		failed     int
		totalBytes int64
	)
	g, gctx := errgroup.WithContext(ctx)
	g.SetLimit(8)
	for _, name := range todo {
		rawURL := urls[name]
		g.Go(func() error {
			if gctx.Err() != nil {
				return gctx.Err()
			}
			n, err := fetchAnnounceFile(gctx, client, rawURL, filepath.Join(dir, name))
			if err != nil {
				if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
					return err
				}
				mu.Lock()
				failed++
				mu.Unlock()
				if log != nil {
					log.Warnf("Announcement picture %s: %v", name, err)
				}
				return nil
			}
			mu.Lock()
			downloaded++
			totalBytes += n
			mu.Unlock()
			return nil
		})
	}
	if err := g.Wait(); err != nil {
		return err
	}
	if log != nil {
		if failed > 0 {
			log.Warnf("Announcement pictures: %d downloaded (%.1f MB), %d already in %s, %d failed",
				downloaded, float64(totalBytes)/1e6, existing, dir, failed)
		} else {
			log.Infof("Announcement pictures: %d downloaded (%.1f MB), %d already in %s",
				downloaded, float64(totalBytes)/1e6, existing, dir)
		}
	}
	return nil
}

func fetchAnnounceFile(ctx context.Context, client *http.Client, rawURL, dst string) (int64, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return 0, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0, fmt.Errorf("HTTP %d from %s", resp.StatusCode, rawURL)
	}
	tmp := filepath.Join(filepath.Dir(dst), "."+filepath.Base(dst)+".tmp")
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return 0, err
	}
	n, err := io.Copy(f, io.LimitReader(resp.Body, maxAnnounceBytes+1))
	cerr := f.Close()
	if err != nil {
		os.Remove(tmp)
		return 0, err
	}
	if cerr != nil {
		os.Remove(tmp)
		return 0, cerr
	}
	if n == 0 {
		os.Remove(tmp)
		return 0, errors.New("empty response body")
	}
	if n > maxAnnounceBytes {
		os.Remove(tmp)
		return 0, fmt.Errorf("file exceeds %d bytes", maxAnnounceBytes)
	}
	if err := os.Rename(tmp, dst); err != nil {
		os.Remove(tmp)
		return 0, err
	}
	return n, nil
}
