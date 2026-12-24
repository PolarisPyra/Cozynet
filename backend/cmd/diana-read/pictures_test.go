package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
)

func TestPictureGameFor(t *testing.T) {
	for game, want := range map[string]string{"SDHD": "chuni", "sddt": "ongeki", "SDEZ": "mai2", "SDGT": "idac"} {
		if g, ok := pictureGameFor(game); !ok || g.module != want {
			t.Errorf("%s: %q, want %q", game, g.module, want)
		}
	}
	if _, ok := pictureGameFor("SDED"); ok {
		t.Error("card maker has no images")
	}
}

func TestCheckAssetKey(t *testing.T) {
	dir := t.TempDir()
	core := func(cdn map[string]any) *config.Core {
		return config.NewCore(config.FromMap("core", map[string]any{"cdn": cdn}))
	}
	g, _ := pictureGameFor("SDHD")
	if err := g.checkAssetKey(core(nil), dir); err == nil || !strings.Contains(err.Error(), "openssl") {
		t.Errorf("no key: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "chuni.yaml"), []byte("read:\n  asset_hmac_key: \"hidden\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	err := g.checkAssetKey(core(nil), dir)
	if err == nil || !strings.Contains(err.Error(), "chuni.yaml") || strings.Contains(err.Error(), "hidden") {
		t.Errorf("key in the old place: %v", err)
	}
	if err := g.checkAssetKey(core(map[string]any{"asset_hmac_key": "x"}), dir); err != nil {
		t.Error(err)
	}
}

func TestCheckUpload(t *testing.T) {
	g, _ := pictureGameFor("SDGT")
	for _, c := range []struct{ host, module, want string }{
		{"", "idac", "cdn.host"},
		{"ftp.example", "chuni", "cdn.paths.idac"},
		{"ftp.example", "idac", ""},
	} {
		err := g.checkUpload(config.NewCore(config.FromMap("core", map[string]any{"cdn": map[string]any{
			"host": c.host, "paths": map[string]any{c.module: "/zone"},
		}})))
		if c.want == "" && err != nil || c.want != "" && (err == nil || !strings.Contains(err.Error(), c.want)) {
			t.Errorf("%+v: %v", c, err)
		}
	}
}

func TestTunnelBadHost(t *testing.T) {
	if _, err := openTunnel("nosuchhost.invalid", "127.0.0.1:5432", 0); err == nil {
		t.Skip("ssh resolved an .invalid host; nothing to check")
	}
	if _, err := openTunnel("example.invalid", "no-port", 0); err == nil {
		t.Fatal("expected an error for an address without a port")
	}
}
