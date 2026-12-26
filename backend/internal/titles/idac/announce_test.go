package idac

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

func TestAnnounceFilename(t *testing.T) {
	cases := []struct {
		raw  string
		want string
		ok   bool
	}{
		{"http://sdgt-dist.am-all.net/pictures/adv-ABC123.djg", "adv-ABC123.djg", true},
		{"https://cdn.example.com/client/idac/assets/pictures/bann-123.dpg?v=1", "bann-123.dpg", true},
		{"", "", false},
		{".", "", false},
		{"ftp://sdgt-dist.am-all.net/pictures/adv-1.djg", "", false},
		{"http://sdgt-dist.am-all.net/pictures/.hidden.djg", "", false},
		{"http://sdgt-dist.am-all.net/", "", false},
		{"/pictures/adv-1.djg", "", false},
	}
	for _, tc := range cases {
		got, ok := AnnounceFilename(tc.raw)
		if ok != tc.ok || got != tc.want {
			t.Errorf("AnnounceFilename(%q) = (%q, %v), want (%q, %v)", tc.raw, got, ok, tc.want, tc.ok)
		}
	}
}

func TestAnnounceBaseURL(t *testing.T) {
	core := config.NewCore(config.FromMap("core", map[string]any{
		"cdn": map[string]any{"public_url": "https://cdn.example.com/client/"},
	}))
	emptyCfg := &Config{T: config.FromMap("idac", map[string]any{})}
	overrideCfg := &Config{T: config.FromMap("idac", map[string]any{
		"server": map[string]any{"announce_url": "http://alt.example.com/idac/pictures/"},
	})}

	if got := announceBaseURL(core, emptyCfg); got != "https://cdn.example.com/client/idac/assets/pictures" {
		t.Errorf("from core.yaml = %q", got)
	}
	if got := announceBaseURL(core, overrideCfg); got != "http://alt.example.com/idac/pictures" {
		t.Errorf("from idac.yaml override = %q", got)
	}
	if got := announceBaseURL(config.NewCore(config.FromMap("core", map[string]any{})), emptyCfg); got != "" {
		t.Errorf("unconfigured = %q, want empty", got)
	}
}

func TestRewriteAnnounceURLs(t *testing.T) {
	orig := jsonx.O("status_code", "0", "annaunce_image", []any{
		jsonx.O("save_filename", "a", "url", "http://sdgt-dist.am-all.net/pictures/adv-AAA.djg"),
		jsonx.O("save_filename", "b", "url", "http://sdgt-dist.am-all.net/pictures/bann-BBB.dpg"),
		jsonx.O("save_filename", "movie", "url", ""),
		jsonx.O("save_filename", "dot", "url", "."),
	})

	rewritten := rewriteAnnounceURLs(orig, "https://cdn.example.com/client/idac/assets/pictures/", logging.Nop())
	imgs := rewritten.Objs("annaunce_image")
	if got := imgs[0].Str("url"); got != "https://cdn.example.com/client/idac/assets/pictures/adv-AAA.djg" {
		t.Errorf("imgs[0].url = %q", got)
	}
	if got := imgs[1].Str("url"); got != "https://cdn.example.com/client/idac/assets/pictures/bann-BBB.dpg" {
		t.Errorf("imgs[1].url = %q", got)
	}
	if got := imgs[2].Str("url"); got != "" {
		t.Errorf("imgs[2].url = %q, want empty", got)
	}
	if got := imgs[3].Str("url"); got != "." {
		t.Errorf("imgs[3].url = %q, want dot", got)
	}
	// Original object must not be mutated.
	if got := orig.Objs("annaunce_image")[0].Str("url"); got != "http://sdgt-dist.am-all.net/pictures/adv-AAA.djg" {
		t.Errorf("original mutated to %q", got)
	}

	// Without a configured CDN base URL, Sega URLs must be cleared so cabinets never phone home to Sega.
	stripped := rewriteAnnounceURLs(orig, "", logging.Nop())
	sImgs := stripped.Objs("annaunce_image")
	if sImgs[0].Str("url") != "" || sImgs[1].Str("url") != "" {
		t.Errorf("expected Sega URLs cleared when baseURL is empty, got %q and %q", sImgs[0].Str("url"), sImgs[1].Str("url"))
	}
	if sImgs[3].Str("url") != "." {
		t.Errorf("non-URL sentinel changed to %q", sImgs[3].Str("url"))
	}
}

func TestDownloadAnnouncePictures(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		switch r.URL.Path {
		case "/pictures/adv-1.djg":
			_, _ = w.Write([]byte("DJG-DATA-1"))
		case "/pictures/adv-2.dpg":
			_, _ = w.Write([]byte("DPG-DATA-2"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dir := t.TempDir()
	// Pre-populate adv-2.dpg so it is skipped without hitting the server.
	if err := os.WriteFile(filepath.Join(dir, "adv-2.dpg"), []byte("EXISTING"), 0o644); err != nil {
		t.Fatal(err)
	}
	urls := map[string]string{
		"adv-1.djg":   srv.URL + "/pictures/adv-1.djg",
		"adv-2.dpg":   srv.URL + "/pictures/adv-2.dpg",
		"missing.djg": srv.URL + "/pictures/missing.djg",
	}

	if err := downloadAnnouncePictures(context.Background(), srv.Client(), dir, urls, logging.Nop()); err != nil {
		t.Fatalf("downloadAnnouncePictures: %v", err)
	}
	if got := hits.Load(); got != 2 {
		t.Errorf("server hits = %d, want 2 (existing file skipped)", got)
	}
	b1, err := os.ReadFile(filepath.Join(dir, "adv-1.djg"))
	if err != nil || string(b1) != "DJG-DATA-1" {
		t.Errorf("adv-1.djg = %q, err=%v", string(b1), err)
	}
	b2, err := os.ReadFile(filepath.Join(dir, "adv-2.dpg"))
	if err != nil || string(b2) != "EXISTING" {
		t.Errorf("adv-2.dpg was overwritten: %q, err=%v", string(b2), err)
	}
	if _, err := os.Stat(filepath.Join(dir, "missing.djg")); !os.IsNotExist(err) {
		t.Errorf("missing.djg should not exist, err=%v", err)
	}
}
