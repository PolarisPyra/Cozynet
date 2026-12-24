package db

import (
	"context"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

func TestSkipUnchanged(t *testing.T) {
	d := testDB(t)
	defer d.Close()
	const table, version = "cozynet_static_ongeki_nameplates", 9999
	bg := context.Background()
	clean := func() { d.Exec(bg, "DELETE FROM "+table+" WHERE version = $1", version) }
	clean()
	defer clean()

	put := func(ctx context.Context, id int, name string, desc, path any) int64 {
		t.Helper()
		n, err := d.UpsertSets(ctx, table, []string{"version", "nameplateId"},
			jsonx.O("version", version, "nameplateId", id, "name", name, "description", desc, "imagePath", path),
			[]Set{{Col: "name", Val: name}, {Col: "description", Val: desc, How: KeepStored}, {Col: "imagePath", Val: path, How: KeepWhenNil}})
		if err != nil || n == 0 {
			t.Fatalf("%d: id %d, %v", id, n, err)
		}
		return n
	}
	counts := func(s *Skip, created, changed, same int) {
		t.Helper()
		if a, b, c := s.Counts(); a != created || b != changed || c != same {
			t.Errorf("%d new, %d changed, %d same; want %d, %d, %d", a, b, c, created, changed, same)
		}
	}

	ctx, s := SkipUnchanged(bg)
	id := put(ctx, 1, "one", nil, "a.webp")
	put(ctx, 1, "one", nil, nil) // written in this run
	counts(s, 1, 0, 1)

	ctx, s = SkipUnchanged(bg)
	if got := put(ctx, 1, "one", nil, nil); got != id {
		t.Errorf("skipped row has id %d, want %d", got, id)
	}
	put(ctx, 1, "one", "first", nil)
	put(ctx, 1, "one", "second", nil) // the stored one is kept
	put(ctx, 1, "two", "second", nil)
	put(ctx, 1, "two", "second", "b.webp")
	put(ctx, 2, "other", nil, nil)
	counts(s, 1, 3, 2)

	r := d.One(bg, "SELECT * FROM "+table+` WHERE version = $1 AND "nameplateId" = 1`, version)
	if r.Str("name") != "two" || r.Str("description") != "first" || r.Str("imagePath") != "b.webp" {
		t.Errorf("row: %s", jsonx.Dumps(r))
	}

	// The same through Upsert, and without a skipping context.
	row := jsonx.O("version", version, "nameplateId", 2, "name", "other", "description", nil, "imagePath", nil)
	ctx, s = SkipUnchanged(bg)
	if _, ok := d.Upsert(ctx, table, row, nil); !ok {
		t.Error("upsert")
	}
	counts(s, 0, 0, 1)
	put(bg, 2, "changed", nil, nil)
	counts(s, 0, 0, 1)

	// JSON is compared too.
	cleanJSON := func() { d.Exec(bg, "DELETE FROM idac_static_data WHERE kind = 'skiptest'") }
	cleanJSON()
	defer cleanJSON()
	data := func(n int) *jsonx.Obj {
		list := []any{1.5, "頭文字 <D> \u2028", nil, true}
		return jsonx.O("kind", "skiptest", "version", 1, "number", 1, "data", jsonx.O("z", n, "a", list))
	}
	for _, c := range []struct{ n, created, changed, same int }{{1, 1, 0, 1}, {1, 0, 0, 2}, {2, 0, 1, 1}} {
		ctx, s = SkipUnchanged(bg)
		for range 2 {
			if _, ok := d.Upsert(ctx, "idac_static_data", data(c.n), nil); !ok {
				t.Fatal("upsert")
			}
		}
		counts(s, c.created, c.changed, c.same)
	}
}
