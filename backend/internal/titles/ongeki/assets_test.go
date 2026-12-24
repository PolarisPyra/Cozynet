package ongeki

import (
	"context"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"testing"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// TestExtractAssetsFixtures runs extract_assets on the ongeki/assets folder
// made by tools/unitydump/make_reader_fixtures.py (UNITY_READER_FIXTURES),
// with an asset_hmac_key. With UNITY_READER_OUT set, the output folder and a
// manifest.json of the saved files and database updates are kept there for
// comparing with the Python reader.
func TestExtractAssetsFixtures(t *testing.T) {
	fixtures := os.Getenv("UNITY_READER_FIXTURES")
	if fixtures == "" {
		t.Skip("UNITY_READER_FIXTURES is not set")
	}
	data, d := testDB(t)
	ctx := context.Background()
	const version = 7
	songs, cards, plates := []int64{123, 125, 128}, []int64{456, 458, 1}, []int64{789}
	clean := func() {
		d.Exec(ctx, `DELETE FROM ongeki_static_music WHERE version = $1 AND "songId" = ANY($2)`, version, songs)
		d.Exec(ctx, `DELETE FROM ongeki_static_cards WHERE "cardId" = ANY($1)`, cards)
		d.Exec(ctx, `DELETE FROM cozynet_static_ongeki_nameplates WHERE "nameplateId" = ANY($1)`, plates)
	}
	clean()
	t.Cleanup(clean)

	for _, key := range []string{"test-key"} {
		t.Run(key, func(t *testing.T) {
			clean()
			for _, id := range songs {
				d.Run(ctx, `INSERT INTO ongeki_static_music (version, "songId", "chartId") VALUES ($1, $2, 0)`, version, id)
			}
			for _, id := range cards {
				d.Run(ctx, `INSERT INTO ongeki_static_cards (version, "cardId", name, "charaId", school, attribute, gakunen, rarity, "levelParam", "skillId", "choKaikaSkillId")
					VALUES ($1, $2, 'c', 1, 's', 'Aqua', 'g', 1, '1,2', 1, 1)`, version, id)
			}
			for _, id := range plates {
				d.Run(ctx, `INSERT INTO cozynet_static_ongeki_nameplates (version, "nameplateId") VALUES ($1, $2)`, version, id)
			}
			out := os.Getenv("UNITY_READER_OUT")
			if out == "" {
				out = t.TempDir()
			}
			out, _ = filepath.Abs(filepath.Join(out, "go-ongeki-"+key))
			os.RemoveAll(out)
			for _, dir := range []string{"jacket", "card", "userplate"} {
				if err := os.MkdirAll(filepath.Join(out, ImgDir, dir), 0o755); err != nil {
					t.Fatal(err)
				}
			}
			t.Chdir(out)
			r := &Reader{Data: data, HmacKey: key, Log: logging.New("", "", "ongeki-assets-test", logging.Warn), Version: version, ctx: ctx}
			extract := func() {
				t.Helper()
				if err := r.ExtractAssets(filepath.Join(fixtures, "ongeki", "assets")); err != nil {
					t.Fatal(err)
				}
				if err := r.savePaths(); err != nil {
					t.Fatal(err)
				}
			}
			extract()

			var calls [][]any
			for _, row := range d.All(ctx, `SELECT version, "songId", "jacketPath" FROM ongeki_static_music WHERE version = $1 AND "songId" = ANY($2) AND "jacketPath" IS NOT NULL`, version, songs) {
				calls = append(calls, []any{"static.set_chart_jacket_path", row.Get("version"), row.Get("songId"), row.Get("jacketPath")})
			}
			for _, row := range d.All(ctx, `SELECT "cardId", "imagePath" FROM ongeki_static_cards WHERE "cardId" = ANY($1) AND "imagePath" IS NOT NULL`, cards) {
				calls = append(calls, []any{"static.set_card_image_path", row.Get("cardId"), row.Get("imagePath")})
			}
			for _, row := range d.All(ctx, `SELECT "nameplateId", "imagePath" FROM cozynet_static_ongeki_nameplates WHERE "nameplateId" = ANY($1) AND "imagePath" IS NOT NULL`, plates) {
				calls = append(calls, []any{"cozynet.set_nameplate_image_path", row.Get("nameplateId"), row.Get("imagePath")})
			}
			if len(calls) != 5 {
				t.Errorf("want 5 recorded paths, got %v", calls)
			}
			var saves []string
			filepath.WalkDir("titles", func(p string, e fs.DirEntry, err error) error {
				if err == nil && !e.IsDir() {
					saves = append(saves, filepath.ToSlash(p))
				}
				return err
			})
			sort.Strings(saves)
			if len(saves) != 5 {
				t.Errorf("want 5 images, got %v", saves)
			}
			b, _ := json.MarshalIndent(map[string]any{"saves": saves, "calls": calls}, "", " ")
			if err := os.WriteFile("manifest.json", b, 0o644); err != nil {
				t.Fatal(err)
			}

			// a second run keeps the files and records them again
			old := time.Now().Add(-time.Hour)
			for _, p := range saves {
				if err := os.Chtimes(p, old, old); err != nil {
					t.Fatal(err)
				}
			}
			r.paths = nil
			d.Exec(ctx, `UPDATE ongeki_static_cards SET "imagePath" = NULL WHERE "cardId" = ANY($1)`, cards)
			extract()
			for _, p := range saves {
				if st, err := os.Stat(p); err != nil || st.ModTime().After(old.Add(time.Minute)) {
					t.Errorf("%s was written again (%v)", p, err)
				}
			}
			if n := len(d.All(ctx, `SELECT id FROM ongeki_static_cards WHERE "cardId" = ANY($1) AND "imagePath" IS NOT NULL`, cards)); n != 2 {
				t.Errorf("want 2 recorded cards, got %d", n)
			}
		})
	}
}
