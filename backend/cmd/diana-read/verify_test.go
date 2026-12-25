package main

import (
	"context"
	"io"
	"os"
	"path"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/cdn"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

type memStorage struct {
	files map[string][]byte // full remote path -> bytes
}

func (m *memStorage) ListEntries(dir string) (map[string]cdn.Entry, error) {
	prefix := path.Clean("/"+dir) + "/"
	out := map[string]cdn.Entry{}
	for p, b := range m.files {
		clean := path.Clean("/" + p)
		if !strings.HasPrefix(clean, prefix) {
			continue
		}
		rest := strings.TrimPrefix(clean, prefix)
		if strings.Contains(rest, "/") {
			continue
		}
		out[rest] = cdn.Entry{Size: int64(len(b))}
	}
	return out, nil
}

func (m *memStorage) MkdirAll(string) error { return nil }
func (m *memStorage) Store(remote string, r io.Reader) error {
	b, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	m.files[path.Clean("/"+remote)] = b
	return nil
}
func (m *memStorage) Delete(remote string) error {
	delete(m.files, path.Clean("/"+remote))
	return nil
}
func (m *memStorage) Close() error { return nil }

func TestRunFlagValidation(t *testing.T) {
	if code := run([]string{"--game", "BOGUS", "--version", "1"}); code != 2 {
		t.Fatalf("unknown game exited %d, want 2", code)
	}
	if code := run([]string{"--game", "SDHD", "--prune"}); code != 2 {
		t.Fatalf("--prune without --verify exited %d, want 2", code)
	}
	if code := run([]string{"--game", "SDHD", "--cdn-only", "--verify"}); code != 2 {
		t.Fatalf("--cdn-only --verify exited %d, want 2", code)
	}
	// Lowercase --game is accepted by game validation (fails later on missing config, exit 1, not exit 2).
	if code := run([]string{"--game", "sdhd", "--verify", "--config", t.TempDir()}); code != 1 {
		t.Fatalf("lowercase --game exited %d, want 1 (missing core.yaml)", code)
	}
}

func openVerifyTestDB(t *testing.T) *db.DB {
	t.Helper()
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	d, err := db.OpenDSN(context.Background(), dsn, logging.Nop())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.MigrateUp(context.Background(), 0); err != nil {
		d.Close()
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	return d
}

func TestVerifyCDNMissingOrphansAndPrune(t *testing.T) {
	d := openVerifyTestDB(t)
	ctx := context.Background()
	log := logging.Nop()

	// Use high version numbers so we don't collide with other tests.
	const v1, v2 = 9901, 9902
	clean := func() {
		_, _ = d.Exec(ctx, "DELETE FROM mai2_static_music WHERE version IN ($1, $2)", v1, v2)
	}
	clean()
	t.Cleanup(clean)

	// Guard: empty DB refuses to prune.
	mem := &memStorage{files: map[string][]byte{
		"/zone/maimai/jacket/old.webp": []byte("x"),
	}}
	// Only test the empty-DB guard if mai2_static_music happens to be empty.
	if rows, err := d.Query(ctx, "SELECT 1 FROM mai2_static_music LIMIT 1"); err == nil && len(rows) == 0 {
		if _, err := verifyCDN(ctx, d, mem, "mai2", "/zone/maimai", verifyOptions{Prune: true}, log); err == nil {
			t.Fatal("expected prune to fail when DB has zero references")
		}
	}

	// Insert two versions of maimai jackets.
	for _, row := range []struct {
		ver    int
		songID int
		jacket string
	}{
		{v1, 1001, "v1_present.webp"},
		{v1, 1002, "v1_missing.webp"},
		{v2, 2001, "v2_only.webp"},
	} {
		if _, err := d.UpsertE(ctx, "mai2_static_music", jsonx.O(
			"version", row.ver, "songId", row.songID, "chartId", 0,
			"title", "t", "artist", "a", "genre", "g", "bpm", 120,
			"addedVersion", "1", "difficulty", 1.0, "noteDesigner", "n",
			"jacketPath", row.jacket,
		), nil); err != nil {
			t.Fatal(err)
		}
	}

	mem = &memStorage{files: map[string][]byte{
		"/zone/maimai/jacket/v1_present.webp": []byte("ok"),
		"/zone/maimai/jacket/v2_only.webp":    []byte("v2"),
		"/zone/maimai/jacket/orphan.webp":     []byte("stale"),
		// Untracked folder: must never be touched by verify or prune.
		"/zone/maimai/chara/untracked.webp": []byte("keep-me"),
	}}

	// Verify version v1 only: v1_missing is missing; v2_only is NOT an orphan; orphan.webp IS an orphan.
	ver1 := v1
	st, err := verifyCDN(ctx, d, mem, "mai2", "/zone/maimai", verifyOptions{Version: &ver1}, log)
	if err != nil {
		t.Fatalf("verify: %v", err)
	}
	if st.Checked != 2 || st.Missing != 1 || st.Orphans != 1 || st.Pruned != 0 {
		t.Fatalf("verify v1 stats = %+v, want checked=2 missing=1 orphans=1 pruned=0", st)
	}

	// Prune dry-run reports 1 would-prune without deleting anything.
	st, err = verifyCDN(ctx, d, mem, "mai2", "/zone/maimai", verifyOptions{Version: &ver1, Prune: true, DryRun: true}, log)
	if err != nil || st.Pruned != 1 {
		t.Fatalf("prune dry-run = %+v %v", st, err)
	}
	if _, ok := mem.files["/zone/maimai/jacket/orphan.webp"]; !ok {
		t.Fatal("dry-run deleted orphan")
	}

	// Real prune deletes orphan.webp, preserves v1_present, v2_only, and untracked chara/.
	st, err = verifyCDN(ctx, d, mem, "mai2", "/zone/maimai", verifyOptions{Version: &ver1, Prune: true}, log)
	if err != nil || st.Pruned != 1 {
		t.Fatalf("prune = %+v %v", st, err)
	}
	if _, ok := mem.files["/zone/maimai/jacket/orphan.webp"]; ok {
		t.Fatal("orphan.webp was not deleted")
	}
	for _, keep := range []string{
		"/zone/maimai/jacket/v1_present.webp",
		"/zone/maimai/jacket/v2_only.webp",
		"/zone/maimai/chara/untracked.webp",
	} {
		if _, ok := mem.files[keep]; !ok {
			t.Fatalf("file %s should have been kept", keep)
		}
	}
}
