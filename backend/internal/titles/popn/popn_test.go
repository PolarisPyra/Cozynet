package popn

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/text/encoding/japanese"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse"
	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse/eaapi"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

func testEnv(t *testing.T, withDB bool) *title.Env {
	m := map[string]any{"server": map[string]any{"log_dir": t.TempDir()}}
	cfg := config.NewCore(config.FromMap("core", m))
	env := &title.Env{Core: cfg, CfgDir: t.TempDir()}
	if !withDB {
		env.Data = store.New(&db.DB{Log: logging.Nop()}, cfg)
		return env
	}
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	d, err := db.OpenDSN(context.Background(), dsn, logging.Nop())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.MigrateUp(context.Background(), 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	env.DB = d
	env.Data = store.New(d, cfg)
	return env
}

func testDispatcher(t *testing.T, env *title.Env) *Dispatcher {
	d, err := New(env)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

// dispatch runs one request and checks that the reply encodes.
func dispatch(t *testing.T, d *Dispatcher, datecode int64, method string, attrs []string, children ...*eaapi.Node) *eaapi.Node {
	t.Helper()
	mod, meth, _ := strings.Cut(method, ".")
	var node *eaapi.Node
	if len(children) == 1 && children[0].Name == mod {
		// The test built the method node itself.
		node = children[0]
		node.Set("method", meth)
		for i := 0; i+1 < len(attrs); i += 2 {
			node.Set(attrs[i], attrs[i+1])
		}
	} else {
		node = eaapi.V(mod, append([]string{"method", meth}, attrs...)...).Append(children...)
	}
	root := eaapi.V("call").Append(node)
	p := &eamuse.Protocol{Model: eaapi.Model{GameCode: GameCode, Ext: datecode}, Method: method, PCBID: "PCBPOPNTEST", Req: root}
	n, err := d.Dispatch(context.Background(), p, d.GameVersion(p))
	if err != nil {
		t.Fatalf("%s: %v", method, err)
	}
	if n != nil {
		if _, err := eaapi.Encode(eaapi.V("response").Append(n), eaapi.EncShiftJIS); err != nil {
			t.Fatalf("%s: encode: %v", method, err)
		}
	}
	return n
}

func TestGameVersion(t *testing.T) {
	d := testDispatcher(t, testEnv(t, false))
	for dc, want := range map[int64]int{
		2016121300: -1, 2016121400: VerUsaneko, 2018082100: VerUsaneko, 2018082200: VerPeace,
		2020092800: VerPeace, 2022090500: VerKaimei, 2022090600: VerUnilab, 2023123100: VerUnilab,
		2024010100: VerJamFizz, 2025010100: VerHiCheers, 2026010100: VerHiCheers,
	} {
		if got := d.GameVersion(&eamuse.Protocol{Model: eaapi.Model{Ext: dc}}); got != want {
			t.Errorf("%d: %d, want %d", dc, got, want)
		}
	}
}

func TestHooks(t *testing.T) {
	d := testDispatcher(t, testEnv(t, false))
	h := d.Handler(&eamuse.Protocol{}, VerHiCheers).(*HiCheers)
	if h.Self != h {
		t.Error("Self is not the HiCheers handler")
	}
	pv := h.PreviousVersions()
	if len(pv) != VerHiCheers || pv[0].Version != VerHiCheers-1 || pv[len(pv)-1].Version != 0 {
		t.Errorf("previous versions: %v", pv)
	}
	var names []string
	for _, s := range h.ExtraServices {
		names = append(names, s.Name)
	}
	if strings.Join(names, ",") != "local2,lobby2,local,lobby,local3" {
		t.Errorf("extra services %v", names)
	}
	for ev, want := range map[string]string{
		"M39.light":                "Pop'n Light Start",
		"M39.tutorial.skip":        "Pop'n Tutorial Skip",
		"pp.M39A.p.premiumplay":    "Pop'n (A) Participation Paseli Premium Play",
		"pt.M39.play.extra":        "Pop'n PT Credit Play",
		"M39.first.free.something": "Pop'n First Play Free",
	} {
		if got := h.DecodePcbevent(ev, 0); got != want {
			t.Errorf("%s: %q", ev, got)
		}
	}
	if got := h.DecodePcbevent("M39.first", 0); got == "Pop'n First Play Free" {
		t.Error("short event decoded")
	}
	for ev, want := range map[string]string{
		"": "Unknown", "/eacoin/pbstart": "Beast Start", "eacoin/normal_start_c": "3-Stage Continue",
	} {
		if got := h.DecodePaseliItem(ev); got != want {
			t.Errorf("%q: %q", ev, got)
		}
	}
	if d.Handler(&eamuse.Protocol{}, -1) != nil {
		t.Error("handler for version -1")
	}
}

func TestUsaneko(t *testing.T) {
	d := testDispatcher(t, testEnv(t, false))
	const dc = 2017010100
	if n := dispatch(t, d, dc, "pcb24.boot", nil); n.Name != "pcb24" {
		t.Errorf("boot: %s", n)
	}
	n := dispatch(t, d, dc, "player24.start", nil)
	if len(n.All("phase")) != 6 || n.Child("play_id").Int() != 1 {
		t.Errorf("start: %s", n)
	}
	n = dispatch(t, d, dc, "player24.read", nil)
	var names []string
	for _, c := range n.Children {
		names = append(names, c.Name)
	}
	if strings.Join(names, ",") != "result,account,config,option,custom_cate,customize,eaappli,info,netvs,stamp,event2021,event_p27" {
		t.Errorf("read children %v", names)
	}
	if got := n.Path("account/nice").IntList(); len(got) != 30 {
		t.Errorf("nice %v", got)
	}
	lobby := eaapi.V("lobby24")
	for _, f := range []string{"time", "ip", "local_ip"} {
		lobby.Add(f, eaapi.U32, 7)
	}
	lobby.Add("port", eaapi.U16, 5700)
	lobby.Add("music", eaapi.S16, 1000)
	lobby.Add("sheet", eaapi.U8, 2)
	lobby.Add("is_ojama", eaapi.U8, 0)
	n = dispatch(t, d, dc, "lobby24.entry", nil, lobby)
	if n.Child("no").Int() != 1 || n.Child("port").Int() != 5700 || n.Child("music").Int() != 1000 {
		t.Errorf("entry: %s", n)
	}
	// Methods the version lacks get the empty response.
	if n := dispatch(t, d, dc, "player.read", nil); n != nil {
		t.Errorf("unknown method: %s", n)
	}
}

func randHex(n int) string {
	b := make([]byte, n/2)
	rand.Read(b)
	return strings.ToUpper(hex.EncodeToString(b))
}

func playerReq(refid string, children ...*eaapi.Node) *eaapi.Node {
	p := eaapi.V("player")
	p.Add("ref_id", eaapi.Str, refid)
	return p.Append(children...)
}

// TestHiCheers runs a play session against a database (DIANA_TEST_PG).
func TestHiCheers(t *testing.T) {
	env := testEnv(t, true)
	d := testDispatcher(t, env)
	ctx := context.Background()
	const dc = 2025060100

	uid, ok := env.Data.User.CreateUser(ctx, nil, nil, nil, nil, 1)
	if !ok {
		t.Fatal("create user")
	}
	t.Cleanup(func() { env.DB.Run(ctx, `DELETE FROM aime_user WHERE id = $1`, uid) })
	refid, ok := env.Data.User.CreateRefid(ctx, uid, GameCode, VerHiCheers, nil)
	if !ok {
		t.Fatal("create refid")
	}
	data := NewData(env.Data)
	songID := int64(60000 + uid%1000)
	t.Cleanup(func() { env.DB.Run(ctx, `DELETE FROM popn_static_music WHERE "songId" = $1`, songID) })
	for chart := range int64(2) {
		if _, ok := data.PutMusic(ctx, VerHiCheers, songID, chart, "T", "A", "G", "1", 10+chart, chart == 1); !ok {
			t.Fatal("put music")
		}
	}

	// player.new creates the profile and sends the fresh overrides.
	name := eaapi.New("name", eaapi.Str, "ＴＥＳＴ")
	n := dispatch(t, d, dc, "player.new", nil, playerReq(refid, name))
	if n.Attr("status") != "0" || n.Path("account/name").Text() != "ＴＥＳＴ" ||
		n.Path("account/total_play_cnt").Int() != 1 || n.Path("config/ms_banner_disp").Int() != -1 {
		t.Fatalf("new: %s", n)
	}
	prof := data.GetProfile(ctx, uid)
	if prof == nil || len(prof.Str("g_pm_id")) != 12 {
		t.Fatalf("profile %v", prof)
	}
	if n.Path("account/g_pm_id").Text() != prof.Str("g_pm_id") {
		t.Error("g_pm_id differs")
	}
	foundSong := false
	decos := 0
	for _, it := range n.All("item") {
		switch it.Child("type").Int() {
		case 0:
			foundSong = foundSong || it.Child("id").Int() == songID
		case 7:
			decos++
		}
	}
	if !foundSong || decos != 169 {
		t.Errorf("items: song %v, deco %d", foundSong, decos)
	}
	if len(n.All("chara_param_old")) != 56 || len(n.Path("navi_data").All("navi_param")) != 13 || n.Child("event_p29") == nil {
		t.Errorf("sections: %s", n)
	}

	// player.read on an existing profile with few plays applies the migration.
	n = dispatch(t, d, dc, "player.read", nil, playerReq(refid))
	if n.Path("account/total_play_cnt").Int() != 2 || n.Path("account/tutorial").Int() != 0 {
		t.Errorf("read: %s", n.Child("account"))
	}
	if p := data.GetProfile(ctx, uid); p.Int("sc_news_no") != 2951 {
		t.Errorf("sc_news_no %d", p.Int("sc_news_no"))
	}

	n = dispatch(t, d, dc, "player.start", nil, playerReq(refid))
	if n.Name != "player24" || n.Children[0].Name != "play_id" || len(n.All("phase")) != 8 || len(n.All("goods")) != 169 {
		t.Errorf("start: %s", n)
	}
	if got := n.Child("license_music").IntList(); len(got) != 1 || got[0] != songID {
		t.Errorf("license_music %v", got)
	}
	if n.Child("license_music_new") == nil {
		t.Error("no license_music_new")
	}
	if p := data.GetProfile(ctx, uid); p.Int("total_play_cnt") != 3 || p.Int("today_play_cnt") != 1 {
		t.Errorf("counts %d %d", p.Int("total_play_cnt"), p.Int("today_play_cnt"))
	}

	// player.write saves the sections and every stage.
	acct := eaapi.V("account")
	acct.Add("latest_music", eaapi.S16, []int64{songID, -1, -1})
	acct.Add("popn_class", eaapi.S8, 4)
	cfg := eaapi.V("config")
	cfg.Add("chara", eaapi.S16, 1500)
	cfg.Add("hiscore_disp", eaapi.Bool, true)
	opt := eaapi.V("option")
	opt.Add("hispeed", eaapi.S16, 35)
	opt.Add("hidden", eaapi.Bool, true)
	cust := eaapi.V("customize")
	cust.Add("seal_2", eaapi.U16, 9)
	stage := func(music, sheet, score int64) *eaapi.Node {
		s := eaapi.V("stage")
		s.Add("no", eaapi.S16, music)
		s.Add("sheet", eaapi.U8, sheet)
		s.Add("score", eaapi.S32, score)
		s.Add("clear_type", eaapi.U8, 3)
		s.Add("is_image_store", eaapi.Bool, false)
		return s
	}
	info := eaapi.V("info")
	info.Add("ep", eaapi.U16, 12)
	dispatch(t, d, dc, "player.write", nil, playerReq(refid, acct, cfg, opt, info, cust,
		stage(songID, 1, 90000), stage(songID, 1, 95000), stage(songID, 2, 80000)))
	p := data.GetProfile(ctx, uid)
	if p.Int("chara") != 1500 || p.Int("hispeed") != 35 || !p.Bool("hidden") || p.Int("hiscore_disp") != 1 ||
		p.Int("popn_class") != 4 || p.Int("ep") != 12 {
		t.Errorf("profile after write: %v", p)
	}
	n = dispatch(t, d, dc, "player.read", nil, playerReq(refid))
	if got := n.Path("customize/seal_2").Int(); got != 9 {
		t.Errorf("seal_2 %d", got)
	}
	if got := n.Path("account/latest_music").IntList(); len(got) != 10 || got[0] != songID {
		t.Errorf("latest_music %v", got)
	}

	// player.write_music saves one more play and the option.
	wm := playerReq(refid)
	wm.Add("music_num", eaapi.S16, songID)
	wm.Add("sheet_num", eaapi.U8, 2)
	wm.Add("score", eaapi.S32, 85000)
	wm.Add("is_option_save", eaapi.Bool, true)
	wm.Add("hispeed", eaapi.S16, 40)
	dispatch(t, d, dc, "player.write_music", nil, wm)
	if p := data.GetProfile(ctx, uid); p.Int("hispeed") != 40 {
		t.Errorf("hispeed %d", p.Int("hispeed"))
	}

	n = dispatch(t, d, dc, "player.read_score", nil, playerReq(refid))
	musics := n.All("music")
	if n.Attr("status") != "0" || len(musics) != 2 {
		t.Fatalf("read_score: %s", n)
	}
	if musics[0].Child("score").Int() != 95000 || musics[0].Child("cnt").Int() != 2 ||
		musics[1].Child("score").Int() != 85000 || musics[1].Child("cnt").Int() != 2 {
		t.Errorf("scores: %s", n)
	}
	if row := env.DB.One(ctx, `SELECT chara_num, stage, name FROM popn_playlog WHERE user_id = $1 ORDER BY id LIMIT 1`, uid); row.Int("chara_num") != 1500 || row.Int("stage") != 1 || row.Str("name") != "ＴＥＳＴ" {
		t.Errorf("first playlog %v", row)
	}

	// The cabinet's owner (here: the player) can turn the unlocks off.
	env.DB.Run(ctx, `INSERT INTO cozynet_user_option ("user", key, value) VALUES ($1, 'popn_force_unlock_songs', '0'), ($1, 'popn_force_unlock_deco', '0'), ($1, 'popn_music_phase', '3')`, uid)
	n = dispatch(t, d, dc, "player.read", nil, playerReq(refid))
	if items := n.All("item"); len(items) != len(staticItemIDs) {
		t.Errorf("static items: %d", len(items))
	}
	n = dispatch(t, d, dc, "player.start", nil, playerReq(refid))
	if n.Child("license_music_new") != nil || n.Child("license_music") == nil || n.All("phase")[0].Child("phase").Int() != 3 {
		t.Errorf("start with options: %s", n)
	}

	// An unknown card still gets a profile response.
	if n := dispatch(t, d, dc, "player.read", nil, playerReq("NOSUCHREFID")); n.Path("account/name").Text() != "なし" {
		t.Errorf("unknown card: %s", n.Child("account"))
	}
	if !d.Handler(&eamuse.Protocol{}, VerHiCheers).(*HiCheers).CheckProfile(ctx, refid) {
		t.Error("CheckProfile false")
	}
}

func sjis(t *testing.T, s string) []byte {
	b, err := japanese.ShiftJIS.NewEncoder().Bytes([]byte(s))
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// writeMDB builds an MDB dump: the first record holds the marker the reader
// looks for (so mask 0x07080000, folder 1, difficulties 3/14/19/38), the
// second is a "-" placeholder, then a byte that ends the table.
func writeMDB(t *testing.T) string {
	const step = 312
	data := make([]byte, 3*step)
	copy(data[0x38:], mdbMarker)
	strs := map[int]string{}
	var tail []byte
	add := func(s string) uint64 {
		off := uint64(len(data) + len(tail))
		tail = append(tail, append(sjis(t, s), 0)...)
		return off
	}
	recs := [][7]string{
		{"ジャンル", "Song圈", "アーティスト", "LONG", "コメント", "", "Artist EN"},
		{"-", "-", "-", "", "-", "", ""},
	}
	for i, r := range recs {
		for j, s := range r {
			if s == "" {
				continue
			}
			binary.LittleEndian.PutUint64(data[i*step+j*8:], add(s))
		}
	}
	_ = strs
	data[3*step-8] = 1
	data = append(data, tail...)
	p := filepath.Join(t.TempDir(), "popn.mdb")
	if err := os.WriteFile(p, data, 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestScrapeMDB(t *testing.T) {
	songs, err := scrape(writeMDB(t))
	if err != nil {
		t.Fatal(err)
	}
	if len(songs) != 1 {
		t.Fatalf("songs %+v", songs)
	}
	s := songs[0]
	if s.id != 0 || s.title != "Songé" || s.genre != "ジャンル" || s.artistEn != "Artist EN" || s.folder != 1 ||
		s.isLicense || s.difficulty != [4]int64{3, 14, 19, 38} {
		t.Errorf("song %+v", s)
	}
	if fixText("[/c][c:FF6d6d]暠[/c]") != "Ⓤ" {
		t.Error("accent LUT order")
	}
}

func TestRead(t *testing.T) {
	env := testEnv(t, true)
	ctx := context.Background()
	const ver = VerBase
	env.DB.Run(ctx, `DELETE FROM popn_static_music WHERE version = $1`, ver)
	t.Cleanup(func() { env.DB.Run(ctx, `DELETE FROM popn_static_music WHERE version = $1`, ver) })
	if err := Read(ctx, env, logging.Nop(), title.ReaderArgs{Version: ver, BinDir: writeMDB(t)}); err != nil {
		t.Fatal(err)
	}
	rows := env.DB.All(ctx, `SELECT * FROM popn_static_music WHERE version = $1 ORDER BY "chartId"`, ver)
	if len(rows) != 4 || rows[0].Str("title") != "Songé" || rows[0].Str("artist") != "Artist EN" ||
		rows[3].Int("difficulty") != 38 || rows[0].Str("category") != "1" {
		t.Errorf("rows %v", rows)
	}
	if err := Read(ctx, env, logging.Nop(), title.ReaderArgs{Version: 99}); err == nil {
		t.Error("bad version accepted")
	}
}
