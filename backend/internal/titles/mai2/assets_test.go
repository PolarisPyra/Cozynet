package mai2

import (
	"context"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

func TestAssetBundleImageName(t *testing.T) {
	for _, c := range []struct {
		name, typ, id string
		ok            bool
	}{
		{"UI_Jacket_000321", "jacket", "000321", true},
		{"ui_jacket_000321_s", "", "", false},
		{"ui_frame_000003", "frame", "000003", true},
		{"ui_frame_000003_s", "", "", false},
		{"ui_icon_000002_s", "icon", "000002", true},
		{"ui_plate_000004", "plate", "000004", true},
		{"ui_chara_000001", "chara", "000001", true},
		{"ui_chara_000009_s", "chara", "000009", true},
		{"ui_chara_000001_base", "", "", false},
		{"UI_Chara_000001_LFrame", "", "", false},
		{"ui_chara_000001_star_s", "", "", false},
		{"ui_chara_", "chara", "", true},
		{"ui_other_000005", "", "", false},
		{"jacket_000001", "", "", false},
	} {
		typ, id, ok := assetBundleImageName(c.name)
		if typ != c.typ || id != c.id || ok != c.ok {
			t.Errorf("%s: got %q %q %v, want %q %q %v", c.name, typ, id, ok, c.typ, c.id, c.ok)
		}
	}
}

func TestMai2ObfuscateFilename(t *testing.T) {
	r := &reader{cfg: NewConfig(nil)}
	if got := r.obfuscateFilename("UI_Jacket_000123"); got != "UI_Jacket_000123" {
		t.Errorf("no key: %s", got)
	}
	r.cfg = NewConfig(config.FromMap("mai2", map[string]any{"read": map[string]any{"asset_hmac_key": "secret"}}))
	// hmac.digest(b"secret", b"ui_jacket_000123", "sha256")[:16].hex()
	if got := r.obfuscateFilename("ui_jacket_000123"); got != "97e76f077f8c09983c9c43c9493663bf" {
		t.Errorf("hmac: %s", got)
	}
}

// TestExtractAssetBundleImagesFixtures runs extract_asset_bundle_images on
// the mai2/AssetBundleImages folder made by
// tools/unitydump/make_reader_fixtures.py (UNITY_READER_FIXTURES), with and
// without an asset_hmac_key. With UNITY_READER_OUT set, each run's output
// folder and a manifest.json of the saved files and database updates are
// kept there for comparing with the Python reader.
func TestExtractAssetBundleImagesFixtures(t *testing.T) {
	fixtures := os.Getenv("UNITY_READER_FIXTURES")
	if fixtures == "" {
		t.Skip("UNITY_READER_FIXTURES is not set")
	}
	sd, d := testEnv(t)
	ctx := context.Background()
	const songID = 321
	clean := func() { d.Exec(ctx, `DELETE FROM mai2_static_music WHERE "songId" = $1`, songID) }
	clean()
	t.Cleanup(clean)

	for _, key := range []string{"none", "test-key"} {
		t.Run(key, func(t *testing.T) {
			clean()
			if !d.Run(ctx, `INSERT INTO mai2_static_music (version, "songId", "chartId") VALUES (1, $1, 0)`, songID) {
				t.Fatal("insert music")
			}
			out := os.Getenv("UNITY_READER_OUT")
			if out == "" {
				out = t.TempDir()
			}
			out, _ = filepath.Abs(filepath.Join(out, "go-mai2-"+key))
			os.RemoveAll(out)
			for _, dir := range []string{"chara", "jacket", "plate", "frame", "icon"} {
				if err := os.MkdirAll(filepath.Join(out, "titles/mai2/img", dir), 0o755); err != nil {
					t.Fatal(err)
				}
			}
			t.Chdir(out)
			cfg := map[string]any{}
			if key != "none" {
				cfg["read"] = map[string]any{"asset_hmac_key": key}
			}
			r := &reader{data: NewData(sd), cfg: NewConfig(config.FromMap("mai2", cfg)), log: logging.New("", "", "mai2-assets-test", logging.Warn)}
			r.extractAssetBundleImages(ctx, filepath.Join(fixtures, "mai2", "AssetBundleImages"))

			var calls [][]any
			for _, row := range d.All(ctx, `SELECT "songId", "jacketPath" FROM mai2_static_music WHERE "songId" = $1 AND "jacketPath" IS NOT NULL`, songID) {
				calls = append(calls, []any{"static.update_game_music_jacket", row.Get("songId"), row.Get("jacketPath")})
			}
			if len(calls) != 1 {
				t.Errorf("jacket not recorded: %v", calls)
			}
			saves := writeManifest(t, calls)
			if len(saves) == 0 {
				t.Error("no images saved")
			}
		})
	}
}

// writeManifest lists the files under titles/ and writes manifest.json.
func writeManifest(t *testing.T, calls [][]any) []string {
	t.Helper()
	var saves []string
	filepath.WalkDir("titles", func(p string, e fs.DirEntry, err error) error {
		if err == nil && !e.IsDir() {
			saves = append(saves, filepath.ToSlash(p))
		}
		return err
	})
	sort.Strings(saves)
	b, err := json.MarshalIndent(map[string]any{"saves": saves, "calls": calls}, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile("manifest.json", b, 0o644); err != nil {
		t.Fatal(err)
	}
	return saves
}
