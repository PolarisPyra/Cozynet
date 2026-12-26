package idac

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

func testServlet(t *testing.T, withDB bool) *Servlet {
	t.Helper()
	cfg := config.NewCore(config.FromMap("core", map[string]any{"server": map[string]any{"log_dir": t.TempDir()}}))
	env := &title.Env{Core: cfg, CfgDir: t.TempDir()}
	d := &db.DB{Log: logging.Nop()}
	if withDB {
		dsn := os.Getenv("DIANA_TEST_PG")
		if dsn == "" {
			t.Skip("DIANA_TEST_PG not set")
		}
		var err error
		if d, err = db.OpenDSN(context.Background(), dsn, logging.Nop()); err != nil {
			t.Fatal(err)
		}
		if _, err := d.MigrateUp(context.Background(), 0); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Close)
		env.DB = d
	}
	env.Data = store.New(d, cfg)
	s, err := New(env)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func accessCode() string { return fmt.Sprintf("%020d", time.Now().UnixNano()) }

type player struct {
	t    *testing.T
	s    *Servlet
	ver  int
	uid  int64
	code string
}

// call posts JSON through the servlet as the client does.
func (p *player) call(path, body string) *jsonx.Obj {
	p.t.Helper()
	category, endpoint, _ := strings.Cut(path, "/")
	r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	r.SetPathValue("version", fmt.Sprint(p.ver))
	r.SetPathValue("category", category)
	r.SetPathValue("endpoint", endpoint)
	r.Header.Set("application", fmt.Sprintf(`session="%d", device_version="%d.%02d.00", asset_version="77", a_store="1", a_country="JPN"`, p.uid, p.ver/100, p.ver%100))
	w := httptest.NewRecorder()
	p.s.render(w, r)
	o, err := jsonx.DecodeObj(w.Body.Bytes())
	if err != nil {
		p.t.Fatalf("%s: %v: %s", path, err, w.Body)
	}
	if o.Str("status_code") != "0" {
		p.t.Fatalf("%s: %s", path, w.Body)
	}
	return o
}

// newPlayer registers a card and creates the account through the protocol.
func newPlayer(t *testing.T, s *Servlet, ver int, name string) *player {
	t.Helper()
	ctx := context.Background()
	uid, ok := s.env.Data.User.CreateUser(ctx, nil, nil, nil, nil, 1)
	if !ok {
		t.Fatal("no user")
	}
	p := &player{t: t, s: s, ver: ver, uid: uid, code: accessCode()}
	if _, ok := s.env.Data.Card.CreateCard(ctx, uid, p.code); !ok {
		t.Fatal("no card")
	}
	login := fmt.Sprintf(`{"id":%d,"accesscode":"%s"}`, uid, p.code)
	if o := p.call("login/checklock", login); o.Int("lock_result") != 1 || o.Int("new_player") != 1 || o.Int("session") != uid {
		t.Fatalf("first login: %s", jsonx.Dumps(o))
	}
	p.call("user/createaccount", `{"username":"`+name+`","cash":1000,
		"car_obj":{"car_id":1,"style_car_id":10,"color":2,"bureau":1,"kana":2,"s_no":3,"l_no":4,"car_flag":0,"tune_point":0,"tune_level":1,
			"tune_parts":0,"infinity_tune":0,"online_vs_win":0,"pickup_seq":1,"purchase_seq":1,"color_stock_list":"","color_stock_new_list":"",
			"parts_stock_list":"","parts_stock_new_list":"","parts_set_equip_list":"","parts_list":[{"parts":5}],"equip_parts_count":1},
		"avatar_obj":{"sex":1,"face":2,"eye":3,"mouth":4,"hair":5,"glasses":0,"face_accessory":0,"body":6,"body_accessory":0,"behind":0,"bg":1,"effect":0,"special":0},
		"config_obj":{"id":0,"steering_intensity":3,"transmission_type":1},
		"mode_rank_data":{"grade":7,"story_rank":1},
		"takeover_stock_obj":{"mytitle_list":"1,2"},"takeover_ticket":[{"ticket_id":3,"ticket_cnt":2}],
		"stamp_key_assign_0":0,"stamp_key_assign_1":1,"stamp_key_assign_2":2,"stamp_key_assign_3":3}`)
	if o := p.call("login/checklock", login); o.Int("new_player") != 0 {
		t.Fatalf("second login: %s", jsonx.Dumps(o))
	}
	return p
}

func (p *player) want(what string, got, want any) {
	p.t.Helper()
	if fmt.Sprint(got) != fmt.Sprint(want) {
		p.t.Errorf("%s = %v, want %v", what, got, want)
	}
}

const common = `"mileage":10,"cash":2000,"total_cash":3000,"dressup_point":4,"avatar_point":5,"aura_id":1,"aura_color_id":1,"aura_line_id":1,
	"style_car_id":10,"car_mileage":99,"course_id":4,"course_day":0,"stock_obj":{"mytitle_list":"1,2,3"},"ticket_data":[{"ticket_id":3,"ticket_cnt":5}],
	"mode_rank_obj":{"grade":8},"reward_dist_obj":{"grade_reward_dist":1},
	"driver_debut_obj":{"play_count":2,"daily_play":1,"ticket_cnt":1},"support_mission":{"mission_no":4,"generic_num":1,"success_count":1,"get_status":0},
	"league_point":600,"team_mileage":7,"team_daily_bonus":1,"team_weekly_bonus":2,`

// play runs every mode once.
func (p *player) play() {
	p.t.Helper()
	p.call("user/updatetimetrialresult", "{"+common+`"goal_time":190000,"section_time_1":1,"section_time_2":2,"section_time_3":3,"section_time_4":4,"mission":1,"eval_id":2,"skill_level_exp":5,"event_point":9}`)
	p.call("user/updatetimetrialresult", "{"+common+`"goal_time":195000,"section_time_1":1,"section_time_2":2,"section_time_3":3,"section_time_4":4,"mission":1,"eval_id":2,"skill_level_exp":5,"event_point":9}`)
	p.call("user/updatestoryresult", "{"+common+`"story_type":1,"chapter":1,"episode":2,"difficulty":1,"play_status":2,"play_score":100,"chapter_clear":0,"chapter_loop_max":3,"tune_point":50,"tune_level":2}`)
	p.call("user/updatespecialmoderesult", "{"+common+`"story_type":4,"vs_type":1,"play_difficulty":2,"cleared_difficulty":2,"last_play_course_id":4,"eval_id":1,"hint_display_flag":1,"weak_difficulty":0}`)
	p.call("user/updatechallengemoderesult", "{"+common+`"story_type":3,"vs_type":2,"play_difficulty":2,"cleared_difficulty":2,"last_play_course_id":4,"eval_id":1}`)
	p.call("user/updatetheoryresult", "{"+common+`"advantage_1":5,"partner_id":1,"partner_progress":1,"partner_progress_score":1,"practice_start_rank":1,"general_flag":0,"vs_history":1,"rating":3,"max_victory_grade":1,"powerhouse_lv":2,"powerhouse_exp":3,"fellowship_lv":1,"fellowship_exp":1,"attack":100,"defense":101,"safety":102,"runaway":103,"trick_flag":0}`)
	p.call("user/updateonlinebattleresult", "{"+common+`"group_key":"a","win_flg":1,"vs_history":1,"course_select_priority":1}`)
	p.call("user/updatestorebattleresult", "{"+common+`"group_key":"b","win_flg":0,"vs_history":1}`)
}

func TestSeason2(t *testing.T) {
	s := testServlet(t, true)
	p := newPlayer(t, s, 150, "Ｔａｋｕｍｉ")
	p.want("domain_api_game", strings.HasSuffix(p.call("boot/getconfigdata", "{}").Str("domain_api_game"), "/150/"), true)
	if p.call("boot/gettimereleasedata", "{}").Len() < 2 || p.call("boot/getgachadata", "{}").Len() < 2 {
		t.Error("no boot data")
	}
	p.play()
	o := p.call("user/getdata", "{}")
	p.want("username", o.Obj("user_base_data").Str("username"), "Ｔａｋｕｍｉ")
	p.want("cash", o.Obj("user_base_data").Int("cash"), 2000)
	p.want("grade", o.Obj("user_base_data").Obj("mode_rank_data").Int("grade"), 8)
	p.want("pick up cars", len(o.Objs("pick_up_car_data")), 1)
	p.want("team_info", o.Has("team_info"), false)
	p.want("tickets", o.Objs("ticket_data")[0].Int("ticket_cnt"), 5)
	ta := p.call("user/gettadata", "{}").Objs("timetrial_data")
	p.want("time trials", len(ta), 1)
	p.want("best time", ta[0].Int("goal_time"), 190000)
	for _, e := range []string{"timetrial/getbestrecordpreta", "timetrial/getbestrecordprebattle", "timetrial/getbestrecordprerace", "advertise/getrankingdata"} {
		if p.call(e, `{"course_id":4,"last_update_date":[{"course_id":4}]}`).Len() < 2 {
			t.Errorf("%s: no data", e)
		}
	}
	r := p.call("theory/matching", `{"course_id":4,"grade":1,"powerhouse_lv":2}`).Obj("rival_data")
	p.want("rivals", []int{len(r.Objs("auto_match")), len(r.Objs("power_match"))}, []int{9, 3})
	p.call("factory/buycarresult", `{"use_ticket":0,"cash":1,"total_cash":3000,"car_id":2,"style_car_id":20,"color":1,"parts_list":[],"pickup_on_car_ids":[{"style_car_id":20,"pickup_seq":2}],"pickup_off_car_ids":[]}`)
	p.want("garage", len(p.call("factory/getcardata", "{}").Objs("car_data")), 2)
	p.call("factory/renameresult", `{"username":"ＡＥ８６"}`)
	p.want("renamed", p.call("user/getdata", "{}").Obj("user_base_data").Str("username"), "ＡＥ８６")
}

func TestSeason6(t *testing.T) {
	s := testServlet(t, true)
	p := newPlayer(t, s, 341, "Ｋｅｉｓｕｋｅ")
	cfg := p.call("boot/getconfigdata", "{}")
	p.want("asset_version", cfg.Str("asset_version"), "77")
	p.want("round courses", len(cfg.Objs("round_event")[0].Objs("playable_course_arr")[0].Objs("playable_course_list")) > 10, true)
	p.want("api", strings.HasSuffix(cfg.Str("domain_api_game"), "/341/"), true)

	p.play()
	p.call("user/updatemoderesult", `{"mileage":1,"tips_list":"1,2","mode_id":1,"config_obj":{"id":0,"break_flag":1}}`)
	p.call("user/updatelogin", `{"mytitle_id":9,"cash":2500,"total_cash":3000,"stock_obj":{"mytitle_list":"1,2,3,4"},"avatar_obj":{"face":8},"ticket_data":[],"rewards_id_arr":[]}`)
	o := p.call("user/getdata", "{}")
	// The client reads every field of the layout.
	for _, f := range schemaV341["@user_getdata"] {
		if f.kind != '*' && !o.Has(f.name) {
			t.Errorf("user/getdata without %s", f.name)
		}
	}
	base, tips := o.Obj("user_base_data"), o.Obj("tips_info")
	p.want("title, cash", []int64{base.Int("mytitle_id"), base.Int("cash")}, []int64{9, 2500})
	p.want("last_play_dt", base.Int("last_play_dt") > 0, true)
	p.want("face", o.Obj("avatar_data").Int("face"), 8)
	p.want("tips", tips.Str("tips_list"), "1,2")
	for k, n := range map[string]int{"timetrial": 2, "story": 1, "special": 1, "challenge": 1, "theory": 1, "online_battle": 1, "store_battle": 1} {
		p.want(k+" plays", tips.Int(k+"_play_count"), n)
	}
	p.want("hint", o.Obj("special_mode_hint_data").Int("hint_display_flag"), 1)
	p.want("driver debut", o.Obj("driver_debut").Int("play_count"), 2)
	p.want("support mission", o.Objs("support_mission_data")[0].Int("mission_no"), 4)
	p.want("vs modes", len(o.Objs("vsinfo_data")), 2)
	p.want("tune point", o.Objs("pick_up_car_data")[0].Int("tune_point"), 50)
	p.want("no team", o.Obj("team_info").Int("team_id"), 0)

	p.want("debut ticket", p.call("user/updatedriverdebutticketstatus", `{"use_dt":123,"ticket_cnt":0}`).Int("update_status"), 1)
	best := p.call("user/getcoursepickupcarmybest", `{"course_id":4,"car_ids":[{"car_id":1,"style_car_id":10}]}`)
	p.want("car best", best.Objs("course_pickup_car_best_data")[0].Objs("car_list")[0].Int("value"), 190000)
	p.want("ng words", p.call("user/checkngwords", `{"check_string":"a"}`).Int("ng_flag"), 0)
	p.want("guest", p.call("login/guestplay", "{}").Str("shared_security_key"), "a")

	x := p.call("user/updateexpansionmoderesult", "{"+common+`"content_id":1,"map_id":2,"position_id":3,"next_position_id_list":[{"next_position_id":4,"flag":1},{"next_position_id":5,"flag":0}],"general_flag":6,"param_1":7,"advantage_0":10,"advantage_1":30,"win_flag":1}`)
	p.want("advantage", x.Obj("expansion_mode_data").Int("advantage"), 30)
	p.call("user/updateexpansionmoderesult", "{"+common+`"content_id":1,"map_id":2,"position_id":3,"next_position_id_list":[],"advantage_0":10,"win_flag":0}`)
	o = p.call("user/getdata", "{}")
	m := o.Objs("expansion_mode_data")
	p.want("positions", len(m), 2)
	p.want("position", []int64{m[0].Int("clear_flag"), m[0].Int("play_count"), m[0].Int("clear_count")}, []int64{1, 2, 1})

	p.call("factory/numberlotteryresult", `{"style_car_id":10,"m_number_lottery_schedule_no":1,"l_no":77,"win_number":77,"lottery_count":1,"cash":1,"total_cash":3000,"dressup_point":0,"avatar_point":0,"ticket_data":[]}`)
	l := p.call("factory/numberlotterybefore", "{}").Obj("lottery_info")
	p.want("lottery", []int64{l.Int("lottery_count"), l.Objs("win_list")[0].Int("win_number")}, []int64{1, 77})
	p.want("plate", p.call("factory/getcardata", "{}").Objs("car_data")[0].Int("l_no"), 77)
	r := p.call("theory/matching", `{"course_id":4,"grade":1,"powerhouse_lv":2}`).Obj("rival_data")
	p.want("rivals", len(r.Objs("auto_match")), 9)
}

func TestTeams(t *testing.T) {
	s := testServlet(t, true)
	a, b, c := newPlayer(t, s, 341, "Ａ"), newPlayer(t, s, 341, "Ｂ"), newPlayer(t, s, 341, "Ｃ")
	o := a.call("team/createteam", `{"team_name":"ＲｅｄＳｕｎｓ","auto_invite_flag":1}`)
	id := o.Obj("team_info").Int("team_id")
	a.want("created", []any{id > 0, o.Obj("team_info").Int("role"), o.Int("auto_invite_flag")}, []any{true, 1, 1})
	a.want("one team only", a.call("team/createteam", `{"team_name":"Ｘ"}`).Obj("team_info").Int("team_id"), id)
	password := a.call("team/getteammanagedata", "{}").Str("password")
	a.want("password length", len(password), 8)

	b.want("unknown password", b.call("team/prejointeam", `{"password":"x"}`).Int("join_status"), joinNotFound)
	b.want("found", b.call("team/prejointeam", `{"password":"`+password+`"}`).Obj("team_info").Int("team_id"), id)
	join := fmt.Sprintf(`{"id":%d}`, id)
	o = b.call("team/jointeam", join)
	b.want("joined", []int{int(o.Int("join_status")), len(o.Objs("team_member_cars"))}, []int{joinOK, 2})
	b.want("joined twice", b.call("team/jointeam", join).Int("join_status"), joinError)
	c.want("no such team", c.call("team/jointeam", `{"id":999999999}`).Int("join_status"), joinNotFound)
	c.want("third", c.call("team/jointeam", join).Int("join_status"), joinOK)

	// Only the leader manages.
	b.want("member sees password", str(b.call("team/getteammanagedata", "{}"), "password"), "")
	kick := func(u *player) string { return fmt.Sprintf(`{"id":%d}`, u.uid) }
	b.want("member kicks", b.call("team/kickmember", kick(c)).Int("control_result"), controlError)
	b.want("member closes", b.call("team/updateteamoption", `{"auto_invite_flag":0}`).Int("control_result"), controlError)
	b.want("member password", str(b.call("team/changepassword", "{}"), "password"), "")
	a.want("leader kicks", a.call("team/kickmember", kick(c)).Int("control_result"), controlOK)
	a.want("kicked twice", a.call("team/kickmember", kick(c)).Int("control_result"), controlError)

	b.play() // 8 plays of 600 points
	home := b.call("user/getdata", "{}")
	b.want("team points", []int64{home.Obj("league_info").Int("team_point"), home.Obj("league_info").Int("point"), home.Obj("team_info").Int("token")}, []int64{4800, 4800, 4800})
	b.want("bonus", []int64{home.Obj("team_info").Int("daily_bonus"), home.Obj("team_info").Int("weekly_bonus")}, []int64{1, 2})
	b.want("top member", home.Obj("league_info").Objs("top_list")[0].Int("id"), b.uid)
	b.want("activity", home.Obj("team_info").Objs("team_info_list")[0].Int("action_id"), actionFirstWin)
	members := a.call("team/getteaminfodata", "{}").Objs("member_data")
	a.want("members", []any{len(members), members[0].Str("username"), members[0].Obj("avatar").Int("face")}, []any{2, "Ｂ", 2})

	buy := `{"buy_item_list":[{"item_category_id":36,"item_id":12}],"equip_item_list":[{"item_category_id":36,"item_id":12}],"cost_token":%d}`
	a.want("too expensive", a.call("team/customizeteamitem", fmt.Sprintf(buy, 9999)).Int("control_result"), controlError)
	a.want("negative price", a.call("team/customizeteamitem", fmt.Sprintf(buy, -5)).Int("token"), 4800)
	a.want("no stickers", a.call("team/getstickerstock", "{}").Str("sticker_stock"), "")
	a.want("bought", a.call("team/customizeteamitem", fmt.Sprintf(buy, 800)).Int("token"), 4000)
	a.want("stickers", a.call("team/getstickerstock", "{}").Str("sticker_stock"), "12")
	a.want("new password", a.call("team/changepassword", "{}").Str("password") != password, true)
	a.want("sticker", a.call("team/updatestickerdata", `{"sticker_id":3}`).Int("sticker_id"), 3)
	a.call("team/getteamhomedata", "{}")
	a.want("recommended", c.call("team/getrecommendteam", "{}").Int("join_status"), 0)

	a.want("new leader", a.call("team/changeleader", kick(b)).Int("control_result"), controlOK)
	a.want("old leader", a.call("team/changeleader", kick(a)).Int("control_result"), controlError)
	b.want("leader leaves", b.call("team/leftteam", "{}").Int("left_status"), 0)
	a.want("promoted", a.call("user/getdata", "{}").Obj("team_info").Int("role"), roleLeader)
	a.want("last leaves", a.call("team/leftteam", "{}").Int("left_status"), 0)
	a.want("not in a team", a.call("team/leftteam", "{}").Int("left_status"), 1)
	a.want("deleted", c.call("team/jointeam", join).Int("join_status"), joinNotFound)
}

// Joins at the same time must not overfill a team.
func TestTeamLimit(t *testing.T) {
	s := testServlet(t, true)
	d := &Data{Data: s.env.Data, ver: VerSeason6}
	a := newPlayer(t, s, 341, "Ａ")
	id := a.call("team/createteam", `{"team_name":"Ｔ"}`).Obj("team_info").Int("team_id")
	errs := make(chan error)
	for range 4 {
		p := newPlayer(t, s, 341, "Ｐ")
		go func() { errs <- d.JoinTeam(context.Background(), p.uid, id, 3) }()
	}
	full := 0
	for range 4 {
		if <-errs == errTeamFull {
			full++
		}
	}
	a.want("full", full, 2)
	a.want("members", d.memberCount(context.Background(), id), 3)
}

func TestRequestsWithoutSession(t *testing.T) {
	s := testServlet(t, false)
	p := &player{t: t, s: s, ver: 341}
	p.want("fields", p.call("user/getdata", "{}").Len(), 1)
	p.want("fields", p.call("team/createteam", "{}").Len(), 1)
	p.want("fields", p.call("nothing/here", "{}").Len(), 1)
	p.ver = 120 // season 1 has no handlers
	p.want("fields", p.call("boot/getconfigdata", "{}").Len(), 1)
}

func timeReleaseFile(number uint32, body string) []byte {
	b := []byte{0x10, 0x11, 0x20, 0x20}
	b = binary.LittleEndian.AppendUint32(b, number)
	b = binary.LittleEndian.AppendUint32(b, uint32(len(body)+1))
	return append(append(b, body...), 0)
}

func TestParseTimeRelease(t *testing.T) {
	n, o, err := parseTimeRelease(timeReleaseFile(561, `{"a":1}`))
	if err != nil || n != 561 || o.Int("a") != 1 {
		t.Errorf("got %d %v %v", n, o, err)
	}
	good := timeReleaseFile(1, `{"a":1}`)
	for _, bad := range [][]byte{nil, good[:14], bytes.Repeat([]byte{1}, 20), timeReleaseFile(1, "{")} {
		if _, _, err := parseTimeRelease(bad); err == nil {
			t.Errorf("% x was accepted", bad)
		}
	}
}

func TestReleasedData(t *testing.T) {
	if ver, number, ok := releasedName("20261224_timeRelease_v0341.json"); !ok || ver != 341 || number != 20261224 {
		t.Errorf("got %d, %d, %v", ver, number, ok)
	}
	for _, name := range []string{"timeRelease_v0341.json", "20261224_timeRelease_v0341.json.gz", "20261224_timeRelease_v341.json"} {
		if _, _, ok := releasedName(name); ok {
			t.Errorf("%s was accepted", name)
		}
	}
	if _, err := parseReleased([]byte(`{"car_list":[]}`)); err == nil {
		t.Error("a file without cars was accepted")
	}
}

func TestReader(t *testing.T) {
	s := testServlet(t, true)
	ctx, dir := context.Background(), t.TempDir()
	write := func(name string, b []byte) {
		if err := os.WriteFile(filepath.Join(dir, name), b, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("TimeReleaseData.bin", timeReleaseFile(561, `{"status_code":"0","chapter_list":[1]}`))
	write("TimeReleaseData_v0230.bin", timeReleaseFile(230, `{"status_code":"none","chapter_list":[2]}`))
	code := accessCode()
	write("idac_profile.json", []byte(`{"idac_profile":[{"id":5,"user":1,"version":1,"username":"Ｉｍｐｏｒｔ","cash":42}],
		"idac_user_car":[{"style_car_id":30,"car_id":3},{"style_car_id":31,"car_id":3}],"idac_team":[{"name":"x"}],"other":[]}`))
	if err := Read(ctx, s.env, logging.Nop(), title.ReaderArgs{Version: VerSeason6, BinDir: dir}); err != nil {
		t.Fatal(err)
	}
	p := &player{t: t, s: s, ver: 341}
	release := func(what string, number int64, chapters int) {
		t.Helper()
		p.want(what+" number", p.call("boot/getconfigdata", "{}").Int("timerelease_no"), number)
		p.want(what+" chapters", len(jsonx.AsList(p.call("boot/gettimereleasedata", "{}").Get("chapter_list"))), chapters)
	}
	release("the game's", 561, 1)
	p.ver = 240
	release("older game", 230, 1)
	p.ver = 341

	released := t.TempDir()
	path := filepath.Join(released, "20270101_timeRelease_v0341.json")
	if err := os.WriteFile(path, []byte(`{"car_list":[{"scid":0}],"course_list":[{"course_id":0}],"chapter_list":[{},{}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(t.TempDir(), "game")
	if err := os.Symlink(dir, link); err != nil {
		t.Fatal(err)
	}
	for _, from := range []string{path, dir, link} { // the game's older files do not replace it
		if err := Read(ctx, s.env, logging.Nop(), title.ReaderArgs{Version: VerSeason6, BinDir: from}); err != nil {
			t.Fatal(err)
		}
		release("imported", 20270101, 2)
	}
	if Read(ctx, s.env, logging.Nop(), title.ReaderArgs{Version: VerSeason6, BinDir: t.TempDir()}) == nil {
		t.Error("an empty folder was accepted")
	}
	s.env.Data.DB.Run(ctx, `DELETE FROM idac_static_data`)

	for range 2 { // importing again updates
		if err := Read(ctx, s.env, logging.Nop(), title.ReaderArgs{Version: VerSeason2, OptDir: dir, Extra: "/work/" + code}); err != nil {
			t.Fatal(err)
		}
	}
	uid, ok := s.env.Data.Card.GetUserIdFromCard(ctx, code)
	if !ok {
		t.Fatal("no card")
	}
	d := &Data{Data: s.env.Data, ver: VerSeason2}
	p.want("cash", d.Profile(ctx, uid).Int("cash"), 42)
	p.want("cars", len(d.Rows(ctx, "idac_user_car", uid)), 2)
	if Read(ctx, s.env, logging.Nop(), title.ReaderArgs{Version: VerSeason2, OptDir: dir}) == nil {
		t.Error("a profile without an access code was accepted")
	}
}

func TestResets(t *testing.T) {
	at := func(d, h int) time.Time { return time.Date(2026, 6, d, h, 0, 0, 0, time.Local) } // June 1st is a Monday
	for _, c := range []struct {
		now, last time.Time
		day, week bool
	}{
		{at(3, 12), at(3, 11), false, false},
		{at(3, 12), at(2, 11), true, false},
		{at(8, 12), at(7, 23), true, true},
		{at(8, 0), at(7, 23), false, false},
	} {
		if day, week := resets(c.now, c.last, c.last); day != c.day || week != c.week {
			t.Errorf("%v after %v: %v %v", c.now, c.last, day, week)
		}
	}
}

func TestHeaders(t *testing.T) {
	h := decodeHeader(`session="12", device_version="3.41.00", a_store="1"`)
	if userID(h) != 12 || deviceVersion(h) != 341 || InternalVersion(341) != VerSeason6 || InternalVersion(150) != VerSeason2 {
		t.Errorf("got %s", jsonx.Dumps(h))
	}
	if InternalVersion(139) != VerSeason1 ||
		InternalVersion(140) != VerSeason2 || InternalVersion(170) != VerSeason2 || InternalVersion(199) != VerSeason2 ||
		InternalVersion(200) != VerSeason3 || InternalVersion(231) != VerSeason3 ||
		InternalVersion(240) != VerSeason4 || InternalVersion(280) != VerSeason4 ||
		InternalVersion(300) != VerSeason5 || InternalVersion(321) != VerSeason5 || InternalVersion(329) != VerSeason5 ||
		InternalVersion(330) != VerSeason6 || InternalVersion(340) != VerSeason6 || InternalVersion(341) != VerSeason6 {
		t.Errorf("unexpected InternalVersion boundary mapping")
	}
	if n := earnedAction(900, 5200); n != 5 {
		t.Errorf("earnedAction = %d", n)
	}
}

func TestVersionAllowed(t *testing.T) {
	perm := &store.PermissionData{}
	perm.SetPolicyForTest(store.GameVersionPolicy{
		Game:                     "idac",
		PublicMaxInternalVersion: VerSeason5,
		PublicMaxROMVersion:      329,
		EnforceWebGate:           true,
		EnforceCabinetGate:       true,
	})
	ctx := context.Background()
	cases := []struct {
		name      string
		ver       int
		data      *jsonx.Obj
		wantAllow bool
		wantValid bool
	}{
		{"default allows Season 5 3.21", 321, nil, true, true},
		{"default allows Season 5 cap 329", 329, nil, true, true},
		{"default blocks Season 6 3.30", 330, nil, false, true},
		{"default blocks Season 6 3.40", 340, nil, false, true},
		{"default blocks Season 6 3.41", 341, nil, false, true},
		{"unmapped future 350 fails closed", 350, nil, false, true},
		{"override allows 341", 341, jsonx.O("max_idac_version", 341), true, true},
		{"override blocks 342", 342, jsonx.O("max_idac_version", 341), false, true},
		{"null disables cap", 999, jsonx.O("max_idac_version", nil), true, true},
		{"lower override blocks 321", 321, jsonx.O("max_idac_version", 170), false, true},
		{"invalid override rejected", 170, jsonx.O("max_idac_version", "341"), false, false},
	}
	for _, tc := range cases {
		machine := jsonx.O("arcade", int64(1), "data", tc.data)
		allowed, _, valid := perm.HasCabinetVersionAccess(ctx, machine, "idac", GameCode, InternalVersion(tc.ver), tc.ver, "max_idac_version")
		if allowed != tc.wantAllow || valid != tc.wantValid {
			t.Errorf("%s: got allowed=%v valid=%v, want allowed=%v valid=%v", tc.name, allowed, valid, tc.wantAllow, tc.wantValid)
		}
	}
}

func TestHTTPSAndDomains(t *testing.T) {
	newConfiguredServlet := func(t *testing.T, coreMap map[string]any, idacYAML string) *Servlet {
		t.Helper()
		dir := t.TempDir()
		if idacYAML != "" {
			if err := os.WriteFile(filepath.Join(dir, ConfigName), []byte(idacYAML), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		if coreMap["log_dir"] == nil {
			coreMap["log_dir"] = dir
		}
		cfg := config.NewCore(config.FromMap("core", map[string]any{"server": coreMap}))
		d := &db.DB{Log: logging.Nop()}
		env := &title.Env{Core: cfg, CfgDir: dir, Data: store.New(d, cfg)}
		s, err := New(env)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}

	t.Run("proxied 443 with separate matching_domain and keychip preserved", func(t *testing.T) {
		s := newConfiguredServlet(t, map[string]any{
			"hostname":       "allnet.example.com",
			"title_hostname": "title.example.com",
			"port":           80,
			"is_using_proxy": true,
			"proxy_port_ssl": 443,
		}, "server:\n  use_https: true\n  matching_domain: matching.example.com\n")

		uri, host := s.AllnetInfo(GameCode, 341, "A69E01A8888")
		if uri != "" || host != "https://title.example.com/341/A69E01A8888/" {
			t.Fatalf("AllnetInfo = (%q, %q)", uri, host)
		}

		r := httptest.NewRequest(http.MethodPost, "/150/A69E01A8888/initiald/boot/getconfigdata", strings.NewReader("{}"))
		r.SetPathValue("version", "150")
		r.SetPathValue("keychip", "A69E01A8888")
		r.SetPathValue("category", "boot")
		r.SetPathValue("endpoint", "getconfigdata")
		r.Header.Set("application", `session="0", device_version="1.50.00", asset_version="1", a_store="1", a_country="JPN"`)
		w := httptest.NewRecorder()
		s.render(w, r)

		o, err := jsonx.DecodeObj(w.Body.Bytes())
		if err != nil {
			t.Fatalf("decode: %v: %s", err, w.Body)
		}
		if got := o.Str("domain_api_game"); got != "https://title.example.com/150/A69E01A8888/" {
			t.Errorf("domain_api_game = %q", got)
		}
		if got := o.Str("domain_matching"); got != "https://matching.example.com/150/A69E01A8888/initiald-matching/" {
			t.Errorf("domain_matching = %q", got)
		}
		for k, want := range map[string]string{
			"domain_echo1": "title.example.com:20001",
			"domain_echo2": "title.example.com:20002",
			"domain_ping":  "title.example.com",
		} {
			if got := o.Str(k); got != want {
				t.Errorf("%s = %q, want %q", k, got, want)
			}
		}
	})

	t.Run("global core.yaml use_https with custom native ssl_port", func(t *testing.T) {
		s := newConfiguredServlet(t, map[string]any{
			"hostname":  "title.example.com",
			"port":      8080,
			"use_https": true,
			"ssl_port":  8443,
		}, "")
		_, host := s.AllnetInfo(GameCode, 341, "A69E01A8888")
		if host != "https://title.example.com:8443/341/A69E01A8888/" {
			t.Fatalf("AllnetInfo host = %q", host)
		}
		if got := matchingBaseURL(s.env.Core, s.cfg, 341, "A69E01A8888"); got != "https://title.example.com:8443/341/A69E01A8888/initiald-matching/" {
			t.Fatalf("matchingBaseURL = %q", got)
		}
	})

	t.Run("explicit full URL in matching_domain", func(t *testing.T) {
		s := newConfiguredServlet(t, map[string]any{
			"hostname":  "title.example.com",
			"use_https": true,
		}, "server:\n  matching_domain: https://match.example.com/custom/initiald-matching/\n")
		if got := matchingBaseURL(s.env.Core, s.cfg, 341, "A69E01A8888"); got != "https://match.example.com/custom/initiald-matching/" {
			t.Fatalf("matchingBaseURL = %q", got)
		}
	})
}
