package db

import (
	"context"
	"errors"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

func TestInTxCommitRollbackAndSkipCache(t *testing.T) {
	d := testDB(t)
	defer d.Close()
	const table, version = "cozynet_static_ongeki_nameplates", 9998
	bg := context.Background()
	clean := func() { d.Exec(bg, "DELETE FROM "+table+" WHERE version = $1", version) }
	clean()
	defer clean()

	put := func(ctx context.Context, id int, name string) {
		t.Helper()
		if _, err := d.UpsertSets(ctx, table, []string{"version", "nameplateId"},
			jsonx.O("version", version, "nameplateId", id, "name", name, "description", nil, "imagePath", nil),
			[]Set{{Col: "name", Val: name}}); err != nil {
			t.Fatalf("upsert %d: %v", id, err)
		}
	}

	ctx, skip := SkipUnchanged(bg)

	// 1. Committed transaction persists rows and updates Skip counts.
	err := d.InTx(ctx, func(ctx context.Context) error {
		put(ctx, 1, "committed")
		return nil
	})
	if err != nil {
		t.Fatalf("commit tx: %v", err)
	}
	if a, b, c := skip.Counts(); a != 1 || b != 0 || c != 0 {
		t.Fatalf("after commit counts = (%d,%d,%d), want (1,0,0)", a, b, c)
	}

	// 2. Rolled-back transaction discards DB writes AND restores Skip counts/cache.
	boom := errors.New("boom")
	err = d.InTx(ctx, func(ctx context.Context) error {
		put(ctx, 2, "rolled-back")
		return boom
	})
	if !errors.Is(err, boom) {
		t.Fatalf("rollback err = %v, want boom", err)
	}
	if got := d.One(bg, "SELECT * FROM "+table+` WHERE version = $1 AND "nameplateId" = 2`, version); got != nil {
		t.Fatalf("rolled-back row still exists: %s", jsonx.Dumps(got))
	}
	if a, b, c := skip.Counts(); a != 1 || b != 0 || c != 0 {
		t.Fatalf("after rollback counts = (%d,%d,%d), want (1,0,0)", a, b, c)
	}

	// Writing row 2 again in a new tx must actually insert it (not be skipped by stale cache).
	err = d.InTx(ctx, func(ctx context.Context) error {
		put(ctx, 2, "rolled-back")
		return nil
	})
	if err != nil {
		t.Fatalf("second tx: %v", err)
	}
	if got := d.One(bg, "SELECT * FROM "+table+` WHERE version = $1 AND "nameplateId" = 2`, version); got == nil {
		t.Fatal("row 2 was not inserted after rollback (skip cache leaked)")
	}

	// 3. Nested InTx uses a savepoint: inner error rolls back only the inner work.
	err = d.InTx(ctx, func(ctx context.Context) error {
		put(ctx, 3, "outer")
		_ = d.InTx(ctx, func(ctx context.Context) error {
			put(ctx, 4, "inner-rolled-back")
			return boom
		})
		return nil
	})
	if err != nil {
		t.Fatalf("nested tx: %v", err)
	}
	if got := d.One(bg, "SELECT * FROM "+table+` WHERE version = $1 AND "nameplateId" = 3`, version); got == nil {
		t.Fatal("outer row 3 missing")
	}
	if got := d.One(bg, "SELECT * FROM "+table+` WHERE version = $1 AND "nameplateId" = 4`, version); got != nil {
		t.Fatalf("inner rolled-back row 4 still exists: %s", jsonx.Dumps(got))
	}
}
