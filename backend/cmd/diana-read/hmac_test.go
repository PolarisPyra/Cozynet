package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestMissingAssetKey(t *testing.T) {
	dir := t.TempDir()
	if p, missing := missingAssetKey("SDHD", dir); !missing || p != filepath.Join(dir, "chuni.yaml") {
		t.Fatalf("SDHD without chuni.yaml: got %q %v", p, missing)
	}
	if _, missing := missingAssetKey("SDGT", dir); missing { // plain names are fine
		t.Error("SDGT does not need idac.yaml")
	}
	if _, missing := missingAssetKey("SDED", dir); missing {
		t.Fatal("card maker does not hash image names")
	}
	if err := os.WriteFile(filepath.Join(dir, "chuni.yaml"), []byte("read:\n  asset_hmac_key: \"x\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, missing := missingAssetKey("SDHD", dir); missing {
		t.Fatal("chuni.yaml present but reported missing")
	}
	t.Setenv("CFG_mai2_read_asset_hmac_key", "x")
	if _, missing := missingAssetKey("SDEZ", dir); missing {
		t.Fatal("env override should count as a key")
	}
	if _, missing := missingAssetKey("SDDT", dir); !missing {
		t.Fatal("SDDT without ongeki.yaml should be reported")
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
