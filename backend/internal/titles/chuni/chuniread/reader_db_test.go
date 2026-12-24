package chuniread

import (
	"bytes"
	"context"
	"image"
	"image/png"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/assetname"
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

const testVersion = 18 // CHUNITHM X-VERSE: stages are read too

var readerTables = []string{
	"chuni_static_events", "chuni_static_music", "chuni_static_charge", "chuni_static_avatar",
	"chuni_static_login_bonus", "chuni_static_login_bonus_preset",
	"cozynet_static_chuni_nameplate", "cozynet_static_chuni_system_voice", "cozynet_static_chuni_map_icon",
	"cozynet_static_chuni_trophy", "cozynet_static_chuni_character", "cozynet_static_chuni_ticket",
	"cozynet_static_chuni_skill", "cozynet_static_chuni_stages", "cozynet_static_chuni_interface", "chuni_static_opts",
}

func clearReaderTables(ctx context.Context, d *db.DB) {
	for _, tb := range readerTables {
		d.Run(ctx, "DELETE FROM "+db.Q(tb)+" WHERE version = $1", testVersion)
	}
}

func mkfile(t *testing.T, p string, b []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, b, 0o644); err != nil {
		t.Fatal(err)
	}
}

func pngBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for i := range img.Pix {
		img.Pix[i] = uint8(i*13 + 1)
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func webpSize(t *testing.T, p string) (int, int) {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatalf("missing converted image: %v", err)
	}
	img, err := vp8lDecode(b)
	if err != nil {
		t.Fatalf("%s: %v", p, err)
	}
	return img.Rect.Dx(), img.Rect.Dy()
}

// Run with
// DIANA_TEST_PG="host=127.0.0.1 port=55432 user=postgres dbname=diana_t_chunidb sslmode=disable"
// against a migrated scratch database. Rows of version 18 in the static
// tables are deleted before and after the test.
func TestReader(t *testing.T) {
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	ctx := context.Background()
	d, err := db.OpenDSN(ctx, dsn, logging.New("", "", "chuniread", logging.Warn))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.MigrateUp(ctx, 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	clearReaderTables(ctx, d)
	t.Cleanup(func() { clearReaderTables(ctx, d) })

	tmp := t.TempDir()
	t.Chdir(tmp)
	ob := func(name string) string { return assetname.Hash("secret", name) }
	webpName := func(name string) string {
		base, _ := assetname.SplitExt(ob(name))
		return base + ".webp"
	}

	a := filepath.Join(tmp, "bin", "data", "A000")
	x := func(rel, s string) { mkfile(t, filepath.Join(a, rel), []byte(s)) }
	x("data.conf", "[Version]\nVerMajor = 2\nVerMinor = 30\nVerRelease = 5\n")
	x("event/event00000001/Event.xml", "<EventData><name><id>1</id><str>Event One</str></name><substances><type>3</type></substances></EventData>")
	x("event/event00000002/Event.xml", "<EventData><name><id/><str>no id</str></name></EventData>")
	x("event/event00000003/Event.xml", "") // ParserError: skipped

	fumen := func(typ, level, dec int, enable string) string {
		return "<MusicFumenData><type><id>" + strconv.Itoa(typ) + "</id></type><enable>" + enable + "</enable><file><path/></file><level>" +
			strconv.Itoa(level) + "</level><levelDecimal>" + strconv.Itoa(dec) + "</levelDecimal><notesDesigner/><defaultBpm>120</defaultBpm></MusicFumenData>"
	}
	x("music/music0100/Music.xml", "<MusicData><dataName>m</dataName><releaseTagName/><netOpenName/><exType>0</exType>"+
		"<name><id>100</id><str>Song</str></name><sortName>S</sortName><artistName><str>Artist</str></artistName>"+
		"<genreNames><list><StringID><str>POPS</str></StringID><StringID><str>OTHER</str></StringID></list></genreNames>"+
		"<jaketFile><path>CHU_UI_Jacket_0100.dds</path></jaketFile><firstLock>false</firstLock><priority>0</priority>"+
		"<cueFileName/><stageName/><fumens>"+fumen(0, 3, 0, "true")+fumen(3, 13, 7, "true")+fumen(4, 14, 0, "false")+
		fumen(5, 0, 0, "true")+"</fumens><worldsEndTagName><str>狂</str></worldsEndTagName><starDifType>7</starDifType></MusicData>")
	jacket := append(ddsHeader(8, 4, 0x4, "DXT1", 0, [4]uint32{}), make([]byte, 16)...)
	mkfile(t, filepath.Join(a, "music/music0100/CHU_UI_Jacket_0100.dds"), jacket)
	// A Music.xml with a primitive that has children is skipped (XmlContextError is caught here).
	x("music/music0101/Music.xml", "<MusicData><dataName><x/></dataName></MusicData>")

	x("chargeItem/chargeItem00001/ChargeItem.xml", "<ChargeItemData><name><id>1</id><str>Ticket</str></name><type>0</type>"+
		"<expirationDays>30</expirationDays><consumeType>1</consumeType><forceUse>false</forceUse>"+
		"<sellingAppeal>true</sellingAppeal><substances><type>1</type></substances></ChargeItemData>")
	x("avatarAccessory/avatarAccessory00001/AvatarAccessory.xml", "<AvatarAccessoryData><name><id>1</id><str>Hat</str></name>"+
		"<category>2</category><image><path>icon.png</path></image><texture><path>tex.png</path></texture></AvatarAccessoryData>")
	mkfile(t, filepath.Join(a, "avatarAccessory/avatarAccessory00001/icon.png"), pngBytes(t, 8, 6))
	mkfile(t, filepath.Join(a, "avatarAccessory/avatarAccessory00001/tex.png"), pngBytes(t, 11, 10))

	x("loginBonusPreset/loginBonusPreset00001/LoginBonusPreset.xml", "<LoginBonusPresetData><name><id>1</id><str>Preset</str></name>"+
		"<disableFlag>true</disableFlag><infos><LoginBonusDataInfo><loginBonusName><id>11</id><str>Day 1</str></loginBonusName></LoginBonusDataInfo>"+
		"<LoginBonusDataInfo><loginBonusName><id>12</id><str>Day 2</str></loginBonusName></LoginBonusDataInfo></infos></LoginBonusPresetData>")
	x("loginBonus/loginBonus11/LoginBonus.xml", "<LoginBonusData><name/><present><id>500</id><str>Gift</str></present><itemNum>3</itemNum>"+
		"<needLoginDayCount>1</needLoginDayCount><loginBonusCategoryType>2</loginBonusCategoryType></LoginBonusData>")

	plate := func(cls, extra string) string {
		return "<" + cls + "><dataName>d</dataName><netOpenName/><name><id>7</id><str>" + cls + "</str></name><sortName>SORT</sortName>" +
			extra + "<image><path>img.png</path></image><defaultHave>false</defaultHave><explainText>explain</explainText><priority>0</priority></" + cls + ">"
	}
	x("namePlate/namePlate00007/NamePlate.xml", plate("NamePlateData", ""))
	mkfile(t, filepath.Join(a, "namePlate/namePlate00007/img.png"), pngBytes(t, 5, 3))
	x("systemVoice/systemVoice0007/SystemVoice.xml", plate("SystemVoiceData", "<cue/>"))
	mkfile(t, filepath.Join(a, "systemVoice/systemVoice0007/img.png"), pngBytes(t, 5, 3))
	x("mapIcon/mapIcon0007/MapIcon.xml", plate("MapIconData", ""))
	mkfile(t, filepath.Join(a, "mapIcon/mapIcon0007/img.png"), pngBytes(t, 5, 3))
	// Missing required fields: skipped with a warning.
	x("mapIcon/mapIcon0008/MapIcon.xml", "<MapIconData><dataName>d</dataName></MapIconData>")

	x("trophy/trophy0001/Trophy.xml", "<TrophyData><dataName>d</dataName><netOpenName/><name><id>1</id><str>Trophy</str></name>"+
		"<explainText>e</explainText><defaultHave>false</defaultHave><rareType>4</rareType><priority>0</priority>"+
		"<image><path>trophy.png</path></image></TrophyData>")
	mkfile(t, filepath.Join(a, "trophy/trophy0001/trophy.png"), pngBytes(t, 608, 100))
	x("trophy/trophy0002/Trophy.xml", "<TrophyData><dataName>d</dataName><netOpenName/><name><id>2</id><str>Plain</str></name>"+
		"<explainText>e</explainText><defaultHave>false</defaultHave><rareType>0</rareType><priority>0</priority></TrophyData>")

	x("ddsImage/ddsImage000010/DDSImage.xml", "<DDSImageData><dataName>d</dataName><name/><ddsFile0><path>a.dds</path></ddsFile0>"+
		"<ddsFile1><path>CHU_UI_Character_0010_00_01.dds</path></ddsFile1><ddsFile2><path>c.dds</path></ddsFile2></DDSImageData>")
	mkfile(t, filepath.Join(a, "ddsImage/ddsImage000010/CHU_UI_Character_0010_00_01.dds"),
		append(ddsHeader(2, 2, 0x41, "", 32, [4]uint32{0xff0000, 0xff00, 0xff, 0xff000000}), make([]byte, 16)...))
	x("chara/chara00010/Chara.xml", "<CharaData><name><id>10</id><str>Chara</str></name><sortName>CHARA</sortName>"+
		"<works><str>Works</str></works><illustratorName><str>Ill</str></illustratorName><rareType>1</rareType>"+
		"<defaultImages><id>10</id></defaultImages></CharaData>")
	x("chara/chara00020/Chara.xml", "<CharaData><name><id>20</id><str>No image</str></name><defaultImages><id>99</id></defaultImages></CharaData>")

	x("ticket/ticket00000001/Ticket.xml", "<TicketData><name><id>1</id><str>Ticket</str></name><type>2</type><target>3</target>"+
		"<explainText>t</explainText><stockMaxNum>9</stockMaxNum></TicketData>")
	tw, err := encodeWebP(image.NewNRGBA(image.Rect(0, 0, 3, 2)))
	if err != nil {
		t.Fatal(err)
	}
	mkfile(t, filepath.Join(a, "ticket/ticket00000001/ticket00000001.webp"), tw)

	x("skill/skill00001/Skill.xml", "<SkillData><dataName>d</dataName><netOpenName/><name><id>1</id><str>Skill</str></name>"+
		"<defaultHave>false</defaultHave><category><id>5</id><str>Cat</str></category><infoTxtFile><path>i.txt</path></infoTxtFile>"+
		"<skillVersion>2</skillVersion></SkillData>")
	x("stage/stage00001/Stage.xml", "<StageData><dataName>d</dataName><netOpenName/><releaseTagName/><name><id>1</id><str>Stage</str></name>"+
		"<notesFieldLine/><notesFieldFile><path>n</path></notesFieldFile><baseFile><path>b</path></baseFile><objectFile><path/></objectFile>"+
		"<defaultHave>false</defaultHave><image><path>stage.png</path></image><enablePlate>false</enablePlate><sortName/><priority>0</priority></StageData>")
	mkfile(t, filepath.Join(a, "stage/stage00001/stage.png"), pngBytes(t, 4, 4))

	// The interface textures are next to A000. This game has only the logos.
	board := filepath.Join(tmp, "bin", "data", "surfboard")
	mkfile(t, filepath.Join(board, filepath.FromSlash(logoScene)), join(
		sceneChunk("TEX ", sceneName(0x61, "logo_tex")),
		sceneChunk("CROP", sceneCrops(image.Rect(0, 0, 4, 3), image.Rect(4, 0, 9, 7))),
		sceneChunk("LAYR", sceneName(3, logoLayer)), sceneChunk("CREF", sceneList(cropRef{0, 1}))))
	mkfile(t, filepath.Join(board, "texture", "logo_tex.dds"), pngBytes(t, 9, 7))

	core := config.NewCore(config.FromMap("core", map[string]any{"cdn": map[string]any{"asset_hmac_key": "secret"}}))
	env := &title.Env{Core: core, CfgDir: tmp, DB: d, Data: store.New(d, core)}
	log := logging.New("", "", "chuniread", logging.Warn)
	args := title.ReaderArgs{Version: testVersion, BinDir: filepath.Join(tmp, "bin")}
	if err := Read(ctx, env, log, title.ReaderArgs{Version: 99, BinDir: args.BinDir}); err == nil {
		t.Fatal("invalid version should fail")
	}
	if err := Read(ctx, env, log, args); err != nil {
		t.Fatal(err)
	}

	one := func(table string) db.Row {
		t.Helper()
		rows := d.All(ctx, "SELECT * FROM "+db.Q(table)+" WHERE version = $1", testVersion)
		if len(rows) != 1 {
			t.Fatalf("%s: %d rows", table, len(rows))
		}
		return rows[0]
	}
	opt := one("chuni_static_opts")
	optID := opt.Int("id")
	if opt.Str("name") != "A000" || opt.Int("sequence") != 5 {
		t.Errorf("opt: %v", opt)
	}
	if r := one("chuni_static_events"); r.Int("eventId") != 1 || r.Int("type") != 3 || r.Str("name") != "Event One" || r.Int("opt") != optID {
		t.Errorf("event: %v", r)
	}

	jacketName := webpName("CHU_UI_Jacket_0100.dds")
	music := d.All(ctx, "SELECT * FROM chuni_static_music WHERE version = $1 ORDER BY \"chartId\"", testVersion)
	if len(music) != 3 {
		t.Fatalf("music rows: %d", len(music))
	}
	wantMusic := []struct {
		chart int64
		level float64
		we    string
	}{{0, 3.0, ""}, {3, 13.7, ""}, {5, 7, "狂"}}
	for i, w := range wantMusic {
		r := music[i]
		if r.Int("songId") != 100 || r.Int("chartId") != w.chart || r.Float("level") != w.level || r.Str("title") != "Song" ||
			r.Str("artist") != "Artist" || r.Str("genre") != "POPS" || r.Str("jacketPath") != jacketName || (w.we == "" && r.Get("worldsEndTag") != nil) || (w.we != "" && r.Str("worldsEndTag") != w.we) {
			t.Errorf("music %d: %v", i, r)
		}
	}
	if w, h := webpSize(t, filepath.Join(assetDir, "jacket", jacketName)); w != 8 || h != 4 {
		t.Errorf("jacket size %dx%d", w, h)
	}

	if r := one("chuni_static_charge"); r.Int("chargeId") != 1 || r.Int("expirationDays") != 30 || r.Get("sellingAppeal") != true {
		t.Errorf("charge: %v", r)
	}
	av := one("chuni_static_avatar")
	if av.Int("avatarAccessoryId") != 1 || av.Int("category") != 2 || av.Str("iconPath") != webpName("icon.png") ||
		av.Str("texturePath") != webpName("tex.png") {
		t.Errorf("avatar: %v", av)
	}
	if w, h := webpSize(t, filepath.Join(assetDir, "avatar", av.Str("iconPath"))); w != 4 || h != 3 {
		t.Errorf("avatar icon %dx%d", w, h)
	}
	if w, h := webpSize(t, filepath.Join(assetDir, "avatar", av.Str("texturePath"))); w != 5 || h != 5 {
		t.Errorf("avatar texture %dx%d", w, h)
	}

	if r := one("chuni_static_login_bonus_preset"); r.Int("presetId") != 1 || r.Str("presetName") != "Preset" || r.Get("isEnabled") != false {
		t.Errorf("preset: %v", r)
	}
	if r := one("chuni_static_login_bonus"); r.Int("loginBonusId") != 11 || r.Str("loginBonusName") != "Day 1" || r.Int("presentId") != 500 ||
		r.Int("itemNum") != 3 || r.Int("loginBonusCategoryType") != 2 {
		t.Errorf("login bonus: %v", r)
	}

	imgName := webpName("img.png")
	for _, p := range []struct{ table, idCol, dir string }{
		{"cozynet_static_chuni_nameplate", "nameplateId", "nameplate"},
		{"cozynet_static_chuni_system_voice", "systemVoiceId", "system_voice_thumbnails"},
		{"cozynet_static_chuni_map_icon", "mapIconId", "map_icon"},
	} {
		r := one(p.table)
		if r.Int(p.idCol) != 7 || r.Str("imagePath") != imgName || r.Str("explainText") != "explain" || r.Int("opt") != optID {
			t.Errorf("%s: %v", p.table, r)
		}
		if w, h := webpSize(t, filepath.Join(assetDir, p.dir, imgName)); w != 5 || h != 3 {
			t.Errorf("%s image %dx%d", p.table, w, h)
		}
	}

	trophies := d.All(ctx, "SELECT * FROM cozynet_static_chuni_trophy WHERE version = $1 ORDER BY \"trophyId\"", testVersion)
	if len(trophies) != 2 || trophies[0].Int("rareType") != 4 || trophies[0].Str("imagePath") != webpName("trophy.png") ||
		trophies[1].Get("imagePath") != nil {
		t.Fatalf("trophies: %v", trophies)
	}
	if w, h := webpSize(t, filepath.Join(assetDir, "honorBackgrounds", trophies[0].Str("imagePath"))); w != 608 || h != 72 {
		t.Errorf("trophy image %dx%d", w, h)
	}

	ch := one("cozynet_static_chuni_character")
	if ch.Int("characterId") != 10 || ch.Str("works") != "Works" || ch.Str("illustratorName") != "Ill" || ch.Int("rareType") != 1 ||
		ch.Str("imagePath") != webpName("CHU_UI_Character_0010_00_01.dds") {
		t.Errorf("character: %v", ch)
	}
	if w, h := webpSize(t, filepath.Join(assetDir, "characters", ch.Str("imagePath"))); w != 2 || h != 2 {
		t.Errorf("character image %dx%d", w, h)
	}

	tk := one("cozynet_static_chuni_ticket")
	if tk.Int("ticketId") != 1 || tk.Int("type") != 2 || tk.Int("target") != 3 || tk.Int("stockMaxNum") != 9 ||
		tk.Str("imagePath") != ob("ticket00000001.webp") {
		t.Errorf("ticket: %v", tk)
	}
	if b, _ := os.ReadFile(filepath.Join(assetDir, "ticket", tk.Str("imagePath"))); !bytes.Equal(b, tw) {
		t.Error("ticket WebP should be copied as is")
	}

	if r := one("cozynet_static_chuni_skill"); r.Int("skillId") != 1 || r.Int("skillVersion") != 2 || r.Int("categoryId") != 5 || r.Str("categoryName") != "Cat" {
		t.Errorf("skill: %v", r)
	}
	st := one("cozynet_static_chuni_stages")
	if st.Int("stageId") != 1 || st.Str("imagePath") != webpName("stage.png") {
		t.Errorf("stage: %v", st)
	}
	if w, h := webpSize(t, filepath.Join(assetDir, "stage", st.Str("imagePath"))); w != 4 || h != 4 {
		t.Errorf("stage image %dx%d", w, h)
	}

	logo := one("cozynet_static_chuni_interface")
	if logo.Str("kind") != "logos" || logo.Str("key") != "0" ||
		logo.Str("imagePath") != ob("logos_0_"+strconv.Itoa(testVersion)+".webp") {
		t.Errorf("logo: %v", logo)
	}
	if w, h := webpSize(t, filepath.Join(assetDir, "logos", logo.Str("imagePath"))); w != 5 || h != 7 {
		t.Errorf("logo image %dx%d", w, h)
	}

	// A second run reuses the option row, and writes no other row and no
	// picture.
	old := time.Now().Add(-time.Hour)
	pictures := func(fn func(p string) error) {
		t.Helper()
		if err := filepath.WalkDir(assetDir, func(p string, e fs.DirEntry, err error) error {
			if err != nil || e.IsDir() {
				return err
			}
			return fn(p)
		}); err != nil {
			t.Fatal(err)
		}
	}
	pictures(func(p string) error { return os.Chtimes(p, old, old) })
	again, skip := db.SkipUnchanged(ctx)
	if err := Read(again, env, log, args); err != nil {
		t.Fatal(err)
	}
	if created, changed, same := skip.Counts(); created != 0 || changed != 0 || same < 15 {
		t.Errorf("second import: %d new, %d changed, %d the same", created, changed, same)
	}
	pictures(func(p string) error {
		st, err := os.Stat(p)
		if err == nil && st.ModTime().After(old.Add(time.Minute)) {
			t.Errorf("%s was written again", p)
		}
		return err
	})
	if r := one("chuni_static_opts"); r.Int("id") != optID {
		t.Errorf("opt row changed: %v", r)
	}

	// Where Python crashed the import stops with an error: a ChargeItem.xml
	// read with from_string that misses required fields.
	x("chargeItem/chargeItem00002/ChargeItem.xml", "<ChargeItemData><name><id>2</id></name></ChargeItemData>")
	if err := Read(ctx, env, log, args); err == nil {
		t.Error("broken ChargeItem.xml should abort the import")
	}
}
