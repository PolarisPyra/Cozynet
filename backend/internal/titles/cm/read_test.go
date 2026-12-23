package cm

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// Run with DIANA_TEST_PG pointing at a migrated database.
func testEnv(t *testing.T) (*title.Env, *db.DB) {
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	d, err := db.OpenDSN(context.Background(), dsn, logging.New("", "", "Database", logging.Debug))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.MigrateUp(context.Background(), 0); err != nil {
		t.Fatal(err)
	}
	core := config.NewCore(config.FromMap("core", map[string]any{}))
	return &title.Env{Core: core, DB: d, Data: store.New(d, core)}, d
}

func put(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

const chuniCardXML = `<?xml version="1.0" encoding="utf-8"?>
<CardData>
  <name><id>990001</id><str>Test Card</str></name>
  <netOpenName><id>2100</id><str>v2_10 00_0</str></netOpenName>
  <chuniCharaName><id>990010</id><str>テスト</str></chuniCharaName>
  <chuniPresentName><id>1</id><str>Present</str></chuniPresentName>
  <rareType>3</rareType><labelType>1</labelType><difType>2</difType>
  <miss>5</miss><combo>4</combo><chain>3</chain>
  <skillName>Skill A</skillName>
</CardData>`

const chuniGachaXML = `<?xml version="1.0" encoding="utf-8"?>
<GachaData>
  <name><id>990100</id><str>g</str></name>
  <gachaName>Test Gacha</gachaName>
  <netOpenName><id>2050</id><str>v2_05 00_0</str></netOpenName>
  <ceilingNum>200</ceilingNum><gachaType>1</gachaType><ceilingType>1</ceilingType>
  <infos>
    <GachaCardDataInfo><cardName><id>990001</id></cardName><weight>7</weight><pickup>1</pickup></GachaCardDataInfo>
    <GachaCardDataInfo><cardName><id>990002</id></cardName><weight>3</weight><pickup>0</pickup></GachaCardDataInfo>
  </infos>
</GachaData>`

const mai2CardXML = `<?xml version="1.0" encoding="utf-8"?>
<CardData>
  <name><id>990200</id><str>Mai Card</str></name>
  <enableVersion><id>0</id><str>1.35</str></enableVersion>
  <disable>false</disable>
</CardData>`

const ongekiGachaXML = `<?xml version="1.0" encoding="utf-8"?>
<GachaData>
  <Name><id>1165</id><str>Select Gacha</str></Name>
  <Type>RecoverFiveShotFlag</Type>
</GachaData>`

func TestReader(t *testing.T) {
	env, d := testEnv(t)
	defer d.Close()
	ctx := context.Background()
	clean := func() {
		d.Run(ctx, `DELETE FROM chuni_static_cards WHERE "cardId" IN (990001)`)
		d.Run(ctx, `DELETE FROM chuni_static_gacha_cards WHERE "gachaId" = 990100`)
		d.Run(ctx, `DELETE FROM chuni_static_gachas WHERE "gachaId" = 990100`)
		d.Run(ctx, `DELETE FROM mai2_static_cards WHERE "cardId" = 990200`)
		d.Run(ctx, `DELETE FROM ongeki_static_gacha_cards WHERE "gachaId" IN (1165, 990300)`)
		d.Run(ctx, `DELETE FROM ongeki_static_gachas WHERE "gachaId" IN (1165, 990300)`)
	}
	clean()
	defer clean()

	bin := t.TempDir()
	cmDir := filepath.Join(bin, "pkg", "CardMaker")
	for _, sub := range []string{"MU3", "MAI", "CHU"} {
		if err := os.MkdirAll(filepath.Join(cmDir, sub), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	put(t, filepath.Join(cmDir, "CHU/Data/A000/card/card990001/Card.xml"), chuniCardXML)
	put(t, filepath.Join(cmDir, "CHU/Data/A000/gacha/gacha990100/Gacha.xml"), chuniGachaXML)
	put(t, filepath.Join(cmDir, "MAI/Data/A000/card/card990200/Card.xml"), mai2CardXML)
	put(t, filepath.Join(bin, "MU3/static_gachas.csv"),
		"\ufeff\"version\",\"gachaId\",\"gachaName\",\"type\",\"kind\",\"isCeiling\",\"maxSelectPoint\"\n6,990300,\"無料ガチャ\",0,3,1,33\n")
	put(t, filepath.Join(bin, "MU3/static_gacha_cards.csv"),
		"\"gachaId\",\"cardId\",\"rarity\",\"weight\",\"isPickup\",\"isSelect\"\n990300,100984,4,1,0,1\n")
	opt := t.TempDir()
	put(t, filepath.Join(opt, "A001/MU3/gacha/gacha1165/Gacha.xml"), ongekiGachaXML)

	log := logging.New("", "", "Reader", logging.Debug)
	if err := Read(ctx, env, log, title.ReaderArgs{Version: 1, BinDir: bin, OptDir: opt}); err != nil {
		t.Fatal(err)
	}

	check := func(sql, want string) {
		t.Helper()
		row := d.One(ctx, sql)
		if row == nil {
			t.Fatalf("no row for %s", sql)
		}
		if got := jsonx.Dumps(row); got != want {
			t.Errorf("%s\n got %s\nwant %s", sql, got, want)
		}
	}
	check(`SELECT "version","charaName","charaId","presentName","rarity","labelType","difType","miss","combo","chain","skillName" FROM chuni_static_cards WHERE "cardId"=990001`,
		`{"version":13,"charaName":"テスト","charaId":990010,"presentName":"Present","rarity":3,"labelType":1,"difType":2,"miss":5,"combo":4,"chain":3,"skillName":"Skill A"}`)
	check(`SELECT "version","gachaName","type","isCeiling","ceilingCnt" FROM chuni_static_gachas WHERE "gachaId"=990100`,
		`{"version":12,"gachaName":"Test Gacha","type":1,"isCeiling":true,"ceilingCnt":200}`)
	check(`SELECT count(*) AS n, sum("weight") AS w, bool_or("isPickup") AS p, min("rarity") AS r FROM chuni_static_gacha_cards WHERE "gachaId"=990100`,
		`{"n":2,"w":10,"p":true,"r":2}`)
	check(`SELECT "version","cardName","enabled" FROM mai2_static_cards WHERE "cardId"=990200`,
		`{"version":20,"cardName":"Mai Card","enabled":true}`)
	check(`SELECT "version","gachaName","kind","type","isCeiling","maxSelectPoint" FROM ongeki_static_gachas WHERE "gachaId"=990300`,
		`{"version":6,"gachaName":"無料ガチャ","kind":3,"type":0,"isCeiling":true,"maxSelectPoint":33}`)
	check(`SELECT "cardId","rarity","weight","isPickup","isSelect" FROM ongeki_static_gacha_cards WHERE "gachaId"=990300`,
		`{"cardId":100984,"rarity":4,"weight":1,"isPickup":false,"isSelect":true}`)
	check(`SELECT "version","gachaName","kind","isCeiling","maxSelectPoint" FROM ongeki_static_gachas WHERE "gachaId"=1165`,
		`{"version":7,"gachaName":"Select Gacha","kind":2,"isCeiling":true,"maxSelectPoint":33}`)

	// A second run skips the existing ongeki gacha and upserts the rest.
	if err := Read(ctx, env, log, title.ReaderArgs{Version: 1, BinDir: bin, OptDir: opt}); err != nil {
		t.Fatal(err)
	}
	check(`SELECT count(*) AS n FROM chuni_static_gacha_cards WHERE "gachaId"=990100`, `{"n":2}`)

	if err := Read(ctx, env, log, title.ReaderArgs{Version: 5}); err == nil {
		t.Error("version 5 should be rejected")
	}
}

// The shipped CSVs parse and every row converts.
func TestShippedCSVs(t *testing.T) {
	n := 0
	for _, f := range []string{"static_gachas.csv", "static_gacha_cards.csv"} {
		err := readCSV(filepath.Join("..", "..", "..", "data", "cm", "MU3", f), func(row map[string]string) error {
			n++
			_, err := atoi("gachaId", row["gachaId"])
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if n != 545 { // 45 + 500, as Python's csv.DictReader counts them
		t.Errorf("rows = %d, want 545", n)
	}
}
