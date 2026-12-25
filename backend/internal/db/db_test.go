package db

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// Run with DIANA_TEST_PG="host=127.0.0.1 port=55432 user=postgres dbname=diana_go sslmode=disable"
// against a migrated database.
func testDB(t *testing.T) *DB {
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	d, err := OpenDSN(context.Background(), dsn, logging.New("", "", "Database", logging.Debug))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.MigrateUp(context.Background(), 0); err != nil {
		t.Fatal(err)
	}
	return d
}

func TestUpsertCoercionAndRoundTrip(t *testing.T) {
	d := testDB(t)
	defer d.Close()
	ctx := context.Background()
	d.Run(ctx, `DELETE FROM aime_user WHERE username = 'dbtest'`)
	uid, ok := d.Insert(ctx, "aime_user", jsonx.O("username", "dbtest", "permissions", json.Number("1")))
	if !ok || uid == 0 {
		t.Fatalf("insert user: %v %v", uid, ok)
	}
	defer d.Run(ctx, `DELETE FROM aime_user WHERE id = $1`, uid)

	// chuni_profile_data: string numbers, bool strings, unknown keys, times.
	when := time.Date(2024, 5, 6, 7, 8, 9, 0, time.Local)
	vals := jsonx.O("user", uid, "version", 15, "userName", "ＴＥＳＴ", "level", "12", "playerRating", json.Number("1534"),
		"isMaimai", "true", "lastPlayDate", "2024-05-06 07:08:09", "notAColumn", 5, "eventWatchedDate", when)
	id1, ok := d.Upsert(ctx, "chuni_profile_data", vals, nil)
	if !ok || id1 == 0 {
		t.Fatalf("upsert 1 failed")
	}
	vals.Set("level", 13)
	id2, ok := d.Upsert(ctx, "chuni_profile_data", vals, nil)
	if !ok || id2 != id1 {
		t.Fatalf("upsert 2 id %d != %d", id2, id1)
	}
	row := d.One(ctx, `SELECT * FROM chuni_profile_data WHERE "user" = $1 AND "version" = $2`, uid, 15)
	if row == nil {
		t.Fatal("no row")
	}
	if row.Int("level") != 13 || row.Int("playerRating") != 1534 || row.Str("userName") != "ＴＥＳＴ" {
		t.Fatalf("bad row %s", jsonx.Dumps(row))
	}
	if b, _ := row.Get("isMaimai").(bool); !b {
		t.Fatalf("isMaimai = %#v", row.Get("isMaimai"))
	}
	if row.Str("lastPlayDate") != "2024-05-06 07:08:09" {
		t.Fatalf("lastPlayDate = %#v", row.Get("lastPlayDate"))
	}
	// TIMESTAMP columns: naive wall clock in, local wall clock out.
	if _, ok := d.Insert(ctx, "aime_card", jsonx.O("user", uid, "access_code", "00009999888877776666",
		"created_date", when, "last_login_date", "2024-05-06 07:08:09", "is_locked", 0)); !ok {
		t.Fatal("card insert")
	}
	card := d.One(ctx, `SELECT * FROM aime_card WHERE "user" = $1`, uid)
	for _, k := range []string{"created_date", "last_login_date"} {
		got, isTime := card.Get(k).(time.Time)
		if !isTime || !got.Equal(when) || got.Location() != time.Local {
			t.Fatalf("%s = %#v want %v", k, card.Get(k), when)
		}
	}
	if card.Get("is_locked") != false || card.Get("is_banned") != false {
		t.Fatalf("bools: %s", jsonx.Dumps(card))
	}
	// JSON column keeps key order.
	ji := jsonx.O("z", 1, "a", jsonx.O("y", 2, "b", 3))
	if _, ok := d.Upsert(ctx, "mai2_profile_detail", jsonx.O("user", uid, "version", 20, "userName", "x", "charaSlot", []any{1, 2, 3}, "charaLockSlot", ji), nil); !ok {
		t.Fatal("mai2 upsert")
	}
	r2 := d.One(ctx, `SELECT "charaSlot", "charaLockSlot" FROM mai2_profile_detail WHERE "user" = $1`, uid)
	if s := jsonx.Dumps(r2); s != `{"charaSlot":[1,2,3],"charaLockSlot":{"z":1,"a":{"y":2,"b":3}}}` {
		t.Fatalf("json order: %s", s)
	}
	// Raw query with string arg for an int column.
	if r := d.One(ctx, `SELECT id FROM chuni_profile_data WHERE "user" = $1`, json.Number(jsonx.ToStr(uid))); r == nil {
		t.Fatal("json.Number arg lookup failed")
	}
	// Update with ? placeholders.
	if !d.Update(ctx, "chuni_profile_data", jsonx.O("level", "20"), `"user" = ? AND "version" = ?`, uid, 15) {
		t.Fatal("update")
	}
	if v := d.Scalar(ctx, `SELECT level FROM chuni_profile_data WHERE "user" = $1`, uid); jsonx.ToInt(v) != 20 {
		t.Fatalf("level after update = %v", v)
	}
	// Insert ignore on duplicate.
	if _, ok := d.InsertIgnore(ctx, "chuni_profile_data", jsonx.O("user", uid, "version", 15, "level", 1)); !ok {
		t.Fatal("insert ignore")
	}
}

func TestAllMigrationTablesRegistered(t *testing.T) {
	order, err := TableOrder()
	if err != nil {
		t.Fatalf("TableOrder: %v", err)
	}
	var missing []string
	for _, name := range order {
		if _, ok := Lookup(name); !ok {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		t.Fatalf("migration tables missing from Go db registry: %v", missing)
	}
}
