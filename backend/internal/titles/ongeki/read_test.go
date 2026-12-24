package ongeki

import (
	"context"
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

func writeFile(t *testing.T, p, s string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		t.Fatal(err)
	}
}

const xsiNS = `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"`

// fakeDataFolder lays out bin/Z999 the way the game ships an option folder.
func fakeDataFolder(t *testing.T, root string, base int64, cardName string) string {
	t.Helper()
	bin := filepath.Join(root, "bin")
	a := filepath.Join(bin, "Z999")
	writeFile(t, filepath.Join(a, "DataConfig.xml"), `<?xml version="1.0" encoding="utf-8"?>
<DataConfig `+xsiNS+`><version><major>1</major><minor>45</minor><release>3</release></version>
<cardMakerVersion><major>1</major><minor>35</minor><release>4</release></cardMakerVersion></DataConfig>`)

	writeFile(t, filepath.Join(a, "event", "event001", "Event.xml"), fmt.Sprintf(`<?xml version="1.0" encoding="utf-8"?>
<EventData `+xsiNS+`><dataName>event%[1]d</dataName><Name><id>%[1]d</id><str>Mission Container</str></Name>
<EventType>MissionEvent</EventType>
<Event xsi:type="EventMissionEvent"><EventType>MissionEvent</EventType><MissionName><id>1</id><str>Real Mission Name</str></MissionName></Event>
</EventData>`, base+1))
	writeFile(t, filepath.Join(a, "event", "event002", "Event.xml"), fmt.Sprintf(`<EventData `+xsiNS+`>
<Name><id>%[1]d</id><str>Plain Announcement</str></Name><EventType>Announcement</EventType>
<Event xsi:type="EventAnnouncement"><MissionName><str>ignored</str></MissionName></Event></EventData>`, base+2))

	music := filepath.Join(a, "music", "music001")
	writeFile(t, filepath.Join(music, "Music.xml"), fmt.Sprintf(`<?xml version="1.0" encoding="utf-8"?>
<MusicData `+xsiNS+`><dataName>music%[1]d</dataName>
<Name><id>%[1]d</id><str>Test Song</str></Name><ArtistName><id>1</id><str>Test Artist</str></ArtistName>
<Genre><id>2</id><str>POPS&amp;ANIME</str></Genre>
<FumenData>
 <FumenData><FumenConstIntegerPart>3</FumenConstIntegerPart><FumenConstFractionalPart>50</FumenConstFractionalPart><FumenFile><path>0_0.ogkr</path></FumenFile></FumenData>
 <FumenData><FumenConstIntegerPart>7</FumenConstIntegerPart><FumenConstFractionalPart>0</FumenConstFractionalPart><FumenFile><path>missing.ogkr</path></FumenFile></FumenData>
 <FumenData><FumenConstIntegerPart>0</FumenConstIntegerPart><FumenConstFractionalPart>0</FumenConstFractionalPart><FumenFile><path></path></FumenFile></FumenData>
 <FumenData><FumenConstIntegerPart>13</FumenConstIntegerPart><FumenConstFractionalPart>70</FumenConstFractionalPart><FumenFile><path>0_3.ogkr</path></FumenFile></FumenData>
 <FumenData><FumenConstIntegerPart>14</FumenConstIntegerPart><FumenConstFractionalPart>5</FumenConstFractionalPart><FumenFile><path>0_4.ogkr</path></FumenFile></FumenData>
</FumenData><IsLunatic>true</IsLunatic></MusicData>`, base+3))
	writeFile(t, filepath.Join(music, "0_0.ogkr"), "[HEADER]\r\nVERSION\t1\t0\t0\r\nT_TOTAL\t123\r\nT_TOTAL\t999\r\n")
	writeFile(t, filepath.Join(music, "0_3.ogkr"), "T_TOTAL\t 1_024\r\n")
	writeFile(t, filepath.Join(music, "0_4.ogkr"), "[HEADER]\r\nVERSION\t1\r\n")

	writeFile(t, filepath.Join(a, "card", "card001", "Card.xml"), fmt.Sprintf(`<?xml version="1.0" encoding="utf-8"?>
<CardData `+xsiNS+`><dataName>card%[1]d</dataName><Name><id>%[1]d</id><str>%[2]s</str></Name>
<CharaID><id>1005</id><str>chara</str></CharaID><NickName>Nick</NickName><Attribute>Aqua</Attribute>
<School><id>1</id><str>School A</str></School><Gakunen><id>2</id><str>Year 2</str></Gakunen>
<Rarity>SSR</Rarity><LevelParam><int>1</int><int>2</int><int>3</int></LevelParam>
<SkillID><id>100020</id></SkillID><ChoKaikaSkillID><id>100021</id></ChoKaikaSkillID>
<VersionID><id>1045</id><str>v1.45</str></VersionID><CardNumberString>[TEST]001</CardNumberString></CardData>`, base+4, cardName))

	writeFile(t, filepath.Join(a, "reward", "reward001", "Reward.xml"), fmt.Sprintf(`<RewardData `+xsiNS+`>
<Name><id>%[1]d</id><str>Nameplate reward</str></Name><ItemType>NamePlate</ItemType>
<RewardItem><ItemType>NamePlate</ItemType><ItemName><id>%[2]d</id><str>plate</str></ItemName></RewardItem></RewardData>`, base+5, base+6))

	writeFile(t, filepath.Join(a, "nameplate", "nameplate001", "NamePlate.xml"), fmt.Sprintf(`<NamePlateData `+xsiNS+`>
<Name><id>%[1]d</id><str>Plate</str></Name><Description>Plate description</Description></NamePlateData>`, base+6))
	writeFile(t, filepath.Join(a, "nameplate", "nameplate002", "NamePlate.xml"), fmt.Sprintf(`<NamePlateData>
<Name><id>%[1]d</id><str>No description</str></Name></NamePlateData>`, base+7))

	// An asset bundle candidate that is not a Unity file: skipped.
	writeFile(t, filepath.Join(a, "assets", fmt.Sprintf("ui_jacket_%d", base+3)), "not a unity bundle")
	return bin
}

func TestReader(t *testing.T) {
	data, d := testDB(t)
	ctx := context.Background()
	t.Chdir(t.TempDir()) // Read creates titles/ongeki/img relative to the cwd
	root := t.TempDir()
	base := int64(900000000 + rand.IntN(1000000)*10)
	version := int64(VerOngekiBrightMemory)

	cleanup := func() {
		for _, q := range []string{
			`DELETE FROM ongeki_static_events WHERE version = $1 AND "eventId" BETWEEN $2 AND $2 + 9`,
			`DELETE FROM ongeki_static_music WHERE version = $1 AND "songId" BETWEEN $2 AND $2 + 9`,
			`DELETE FROM ongeki_static_cards WHERE version = $1 AND "cardId" BETWEEN $2 AND $2 + 9`,
			`DELETE FROM ongeki_static_rewards WHERE version = $1 AND "rewardId" BETWEEN $2 AND $2 + 9`,
			`DELETE FROM cozynet_static_ongeki_nameplates WHERE version = $1 AND "nameplateId" BETWEEN $2 AND $2 + 9`,
		} {
			d.Exec(ctx, q, version, base)
		}
		d.Exec(ctx, `DELETE FROM ongeki_static_opt WHERE version = $1 AND name = 'Z999'`, version)
	}
	cleanup()
	t.Cleanup(cleanup)

	bin := fakeDataFolder(t, root, base, "First Name")
	log := logging.New("", "", "ongeki-read-test", logging.Warn)
	read := func() (created, changed, same int) {
		t.Helper()
		ctx, skip := db.SkipUnchanged(ctx)
		r, err := NewReader(ctx, data, "key", log, title.ReaderArgs{Version: int(version), BinDir: bin})
		if err != nil {
			t.Fatal(err)
		}
		if err := r.Read(); err != nil {
			t.Fatal(err)
		}
		return skip.Counts()
	}
	read()

	for _, sub := range []string{"card", "jacket", "userplate"} {
		if st, err := os.Stat(filepath.Join(ImgDir, sub)); err != nil || !st.IsDir() {
			t.Fatalf("img dir %s: %v", sub, err)
		}
	}

	opt := d.One(ctx, `SELECT id, sequence, "cmReleaseVer" FROM ongeki_static_opt WHERE version = $1 AND name = 'Z999'`, version)
	if opt == nil || jsonx.ToInt(opt.Get("sequence")) != 3 || jsonx.ToInt(opt.Get("cmReleaseVer")) != 4 {
		t.Fatalf("opt: %v", jsonx.Dumps(opt))
	}
	optID := jsonx.ToInt(opt.Get("id"))

	rows := func(q string) string {
		t.Helper()
		return jsonx.Dumps(d.All(ctx, q, version, base))
	}
	expect(t, "events", rows(`SELECT "eventId" - $2 AS e, type, name, enabled, opt IS NOT NULL AS has_opt FROM ongeki_static_events WHERE version = $1 AND "eventId" BETWEEN $2 AND $2 + 9 ORDER BY "eventId"`),
		fmt.Sprintf(`[{"e":1,"type":%d,"name":"Real Mission Name","enabled":false,"has_opt":true},{"e":2,"type":%d,"name":"Plain Announcement","enabled":false,"has_opt":true}]`,
			EvtTypes["MissionEvent"], EvtTypes["Announcement"]))

	expect(t, "music", rows(`SELECT "chartId", title, artist, genre, level, "noteCount", "jacketPath" FROM ongeki_static_music WHERE version = $1 AND "songId" = $2 + 3 ORDER BY "chartId"`),
		`[{"chartId":0,"title":"Test Song","artist":"Test Artist","genre":"POPS&ANIME","level":3.5,"noteCount":123,"jacketPath":null},{"chartId":3,"title":"Test Song","artist":"Test Artist","genre":"POPS&ANIME","level":13.7,"noteCount":1024,"jacketPath":null},{"chartId":10,"title":"Test Song","artist":"Test Artist","genre":"POPS&ANIME","level":14.05,"noteCount":null,"jacketPath":null}]`)

	cardRows := `SELECT "cardId" - $2 AS c, name, "charaId", "nickName", school, attribute, gakunen, rarity, "levelParam", "skillId", "choKaikaSkillId", "cardNumber", "imagePath", opt IS NOT NULL AS has_opt FROM ongeki_static_cards WHERE version = $1 AND "cardId" BETWEEN $2 AND $2 + 9`
	wantCard := fmt.Sprintf(`[{"c":4,"name":"First Name","charaId":1005,"nickName":"Nick","school":"School A","attribute":"Aqua","gakunen":"Year 2","rarity":%d,"levelParam":"1,2,3","skillId":100020,"choKaikaSkillId":100021,"cardNumber":"[TEST]001","imagePath":null,"has_opt":true}]`, RarityTypes["SSR"])
	expect(t, "card", rows(cardRows), wantCard)

	expect(t, "reward", rows(`SELECT "rewardId" - $2 AS r, rewardname, "itemKind", "itemId" - $2 AS i FROM ongeki_static_rewards WHERE version = $1 AND "rewardId" BETWEEN $2 AND $2 + 9`),
		fmt.Sprintf(`[{"r":5,"rewardname":"Nameplate reward","itemKind":%d,"i":6}]`, RewardTypes["NamePlate"]))

	expect(t, "nameplates", rows(`SELECT "nameplateId" - $2 AS n, name, description, "imagePath", opt FROM cozynet_static_ongeki_nameplates WHERE version = $1 AND "nameplateId" BETWEEN $2 AND $2 + 9 ORDER BY "nameplateId"`),
		fmt.Sprintf(`[{"n":6,"name":"Plate","description":"Plate description","imagePath":null,"opt":%[1]d},{"n":7,"name":"No description","description":null,"imagePath":null,"opt":%[1]d}]`, optID))

	// The same import again has nothing to write, and the picture of a
	// nameplate stays.
	d.Exec(ctx, `UPDATE cozynet_static_ongeki_nameplates SET "imagePath" = 'p.webp' WHERE version = $1 AND "nameplateId" = $2 + 6`, version, base)
	if created, changed, same := read(); created != 0 || changed != 0 || same == 0 {
		t.Errorf("second import: %d new, %d changed, %d the same", created, changed, same)
	}
	expect(t, "nameplate picture", rows(`SELECT "imagePath" FROM cozynet_static_ongeki_nameplates WHERE version = $1 AND "nameplateId" = $2 + 6`), `[{"imagePath":"p.webp"}]`)

	// A second import reuses the opt row and skips the existing card even
	// though its XML changed.
	fakeDataFolder(t, root, base, "Changed Name")
	read()
	expect(t, "card after re-read", rows(cardRows), wantCard)
	if n := d.One(ctx, `SELECT count(*) AS n FROM ongeki_static_opt WHERE version = $1 AND name = 'Z999'`, version); jsonx.ToInt(n.Get("n")) != 1 {
		t.Fatalf("opt rows: %v", jsonx.Dumps(n))
	}
}

func TestReaderErrors(t *testing.T) {
	log := logging.New("", "", "ongeki-read-test", logging.Warn)
	if _, err := NewReader(context.Background(), NewData(&store.Data{}), "key", log, title.ReaderArgs{Version: len(VersionNames)}); err == nil {
		t.Fatal("unknown version accepted")
	}
	// game_ver_to_string accepted negative indexes.
	if _, err := NewReader(context.Background(), NewData(&store.Data{}), "key", log, title.ReaderArgs{Version: -1}); err != nil {
		t.Fatal(err)
	}
}
