package mai2

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"testing"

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

// Deluxe and utage songs have the jacket of their last four digits.
func TestSetJackets(t *testing.T) {
	sd, d := testEnv(t)
	ctx := context.Background()
	songs := []int64{9321, 19321, 109321, 9322, 19322}
	clean := func() { d.Exec(ctx, `DELETE FROM mai2_static_music WHERE "songId" = ANY($1)`, songs) }
	clean()
	t.Cleanup(clean)
	for _, id := range songs {
		if !d.Run(ctx, `INSERT INTO mai2_static_music (version, "songId", "chartId") VALUES (1, $1, 0)`, id) {
			t.Fatal("insert music")
		}
	}
	if err := NewData(sd).Static.SetJackets(ctx, map[int64]string{9321: "a.webp", 109322: "other.webp"}); err != nil {
		t.Fatal(err)
	}
	var got []any
	for _, row := range d.All(ctx, `SELECT "songId" FROM mai2_static_music WHERE "jacketPath" = 'a.webp' ORDER BY "songId"`) {
		got = append(got, row.Get("songId"))
	}
	if fmt.Sprint(got) != "[9321 19321 109321]" {
		t.Errorf("songs with the jacket: %v", got)
	}
	// A song's own jacket wins.
	if err := NewData(sd).Static.SetJackets(ctx, map[int64]string{9321: "a.webp", 19321: "dx.webp"}); err != nil {
		t.Fatal(err)
	}
	if r := d.One(ctx, `SELECT "jacketPath" FROM mai2_static_music WHERE "songId" = 19321`); r.Str("jacketPath") != "dx.webp" {
		t.Errorf("jacket of 19321: %v", r.Get("jacketPath"))
	}
}

// TestExtractAssetBundleImagesFixtures runs extract_asset_bundle_images on
// the mai2/AssetBundleImages folder made by
// tools/unitydump/make_reader_fixtures.py (UNITY_READER_FIXTURES), with
// an asset_hmac_key. With UNITY_READER_OUT set, the output folder and a manifest.json of the saved files and database updates are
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

	for _, key := range []string{"test-key"} {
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
			r := &reader{data: NewData(sd), hmacKey: key, log: logging.New("", "", "mai2-assets-test", logging.Warn), jackets: map[int64]string{}}
			r.extractAssetBundleImages(filepath.Join(fixtures, "mai2", "AssetBundleImages"))
			if err := r.data.Static.SetJackets(ctx, r.jackets); err != nil {
				t.Fatal(err)
			}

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
