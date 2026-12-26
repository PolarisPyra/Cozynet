package idac

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// Ticket ids. 3 and 5 are the car and avatar dressup points, 34 the full tune
// ticket fragments.
const (
	ticketAvatar   = 5
	ticketFullTune = 25
	fullTuneLevel  = 16
)

// Season2 is IDACSeason2. Season6 embeds it with ver set to VerSeason6.
type Season2 struct {
	env  *title.Env
	cfg  *Config
	log  *logging.Logger
	data *Data
	ver  int

	stamps           []any
	timetrialEvent   *jsonx.Obj
	timetrialEventID int64 // 0 when no event is enabled
}

func newSeason2(env *title.Env, cfg *Config, log *logging.Logger, ver int) *Season2 {
	s := &Season2{
		env: env, cfg: cfg, log: log, ver: ver,
		data:   &Data{Data: env.Data, ver: ver},
		stamps: []any{}, timetrialEvent: jsonx.New(),
	}
	for _, name := range cfg.Stamps() {
		if o, err := eventFile("stamps", name); err != nil {
			log.Warnf("Stamp %s is enabled but cannot be loaded: %v", name, err)
		} else {
			s.stamps = append(s.stamps, o)
		}
	}
	if name := cfg.TimeTrial(); name != "" {
		if o, err := eventFile("timetrial", name); err != nil {
			log.Warnf("Timetrial %s is enabled but cannot be loaded: %v", name, err)
		} else {
			s.timetrialEvent, s.timetrialEventID = o, o.Int("timetrial_event_id")
		}
	}
	return s
}

func (s *Season2) modern() bool { return s.ver >= VerSeason3 }

// deviceVersion turns the device_version header 1.50.00 into 150.
func deviceVersion(headers *jsonx.Obj) int {
	d := strings.ReplaceAll(str(headers, "device_version"), ".", "")
	if len(d) > 2 {
		if n, err := strconv.Atoi(d[:len(d)-2]); err == nil {
			return n
		}
	}
	return 100
}

func headerInt(headers *jsonx.Obj, key string, def int64) int64 {
	if n, err := strconv.ParseInt(str(headers, key), 10, 32); err == nil {
		return n
	}
	return def
}

func now() int64 { return time.Now().Unix() }

func yesterday() int64 { return now() - 86400 }

// strip removes the row identity and turns times into timestamps.
func strip(row db.Row, drop ...string) *jsonx.Obj {
	out := jsonx.New()
	row.Range(func(k string, v any) bool {
		if t, ok := v.(time.Time); ok {
			v = t.Unix()
		}
		out.Set(k, v)
		return true
	})
	for _, k := range append(drop, "id", "user", "version") {
		out.Del(k)
	}
	return out
}

func stripAll(rows []db.Row, drop ...string) []any {
	out := make([]any, len(rows))
	for i, r := range rows {
		out[i] = strip(r, drop...)
	}
	return out
}

// pick copies the keys that are present.
func pick(o *jsonx.Obj, keys ...string) *jsonx.Obj {
	out := jsonx.New()
	for _, k := range keys {
		if o.Has(k) {
			out.Set(k, o.Get(k))
		}
	}
	return out
}

func (s *Season2) storeName(ctx context.Context, store int64) string {
	if store > 0 {
		if a := s.data.Arcade.GetArcade(ctx, store); a != nil && str(a, "name") != "" {
			return str(a, "name")
		}
	}
	return s.env.Core.Server.Name()
}

func (s *Season2) tickets(ctx context.Context, uid int64) []any {
	return stripAll(s.data.Rows(ctx, "idac_user_ticket", uid))
}

// saveStock is _save_stock_data: an empty list means "unchanged".
func (s *Season2) saveStock(ctx context.Context, uid int64, stock *jsonx.Obj) {
	vals := jsonx.New()
	stock.Range(func(k string, v any) bool {
		if v != nil && v != "" {
			vals.Set(k, v)
		}
		return true
	})
	if vals.Len() > 0 {
		s.data.Put(ctx, "idac_profile_stock", uid, vals)
	}
}

func (s *Season2) saveConfig(ctx context.Context, uid int64, c *jsonx.Obj) {
	if c.Len() == 0 {
		return
	}
	vals := c.Clone()
	vals.Set("config_id", c.Get("id"))
	s.data.Put(ctx, "idac_profile_config", uid, vals)
}

func (s *Season2) saveAvatar(ctx context.Context, uid int64, a *jsonx.Obj) {
	if a.Len() > 0 {
		s.data.Put(ctx, "idac_profile_avatar", uid, a)
	}
}

func (s *Season2) saveRank(ctx context.Context, uid int64, parts ...*jsonx.Obj) {
	vals := jsonx.New()
	for _, p := range parts {
		p.Range(func(k string, v any) bool { vals.Set(k, v); return true })
	}
	if vals.Len() > 0 {
		s.data.Put(ctx, "idac_profile_rank", uid, vals)
	}
}

// saveResult stores what every mode sends after a play: stock, tickets,
// ranks, the used car and the profile. mode names the play counter of 3.x.
func (s *Season2) saveResult(ctx context.Context, uid int64, data *jsonx.Obj, mode string, counters ...string) {
	s.saveStock(ctx, uid, data.Obj("stock_obj"))
	s.data.PutAll(ctx, "idac_user_ticket", uid, data.Objs("ticket_data"))
	s.saveRank(ctx, uid, data.Obj("mode_rank_obj"), data.Obj("reward_dist_obj"))
	s.data.CarUsed(ctx, uid, data.Int("style_car_id"), data.Get("car_mileage"), counters...)
	s.data.AddPlay(ctx, uid, pick(data, "mileage", "aura_id", "aura_color_id", "aura_line_id",
		"cash", "total_cash", "dressup_point", "avatar_point"))
	if s.modern() {
		s.saveModern(ctx, uid, data, mode)
	}
}

// resultReply completes the reply of a mode result.
func (s *Season2) resultReply(ctx context.Context, uid int64, resp *jsonx.Obj) any {
	resp.Set("car_use_count", []any{}).Set("maker_use_count", []any{})
	if s.modern() {
		s.addTeamResult(ctx, uid, resp)
	}
	return resp
}

// HandleAliveGetRequest: server_status 1 is success, 0 failed.
func (s *Season2) HandleAliveGetRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "server_status", 1, "force_reboot_time", yesterday())
}

// HandleBootGetconfigdataRequest sends the server config and event masters.
//
// Reward categories: 1 D Coin, 3 car dressup token, 5 avatar dressup token,
// 6 tachometer, 7 aura, 8 aura color, 9 face, 10 eye, 11 mouth, 12 hair,
// 13 glasses, 14 face accessories, 15 body, 18 background, 21 chat stamp,
// 22 keychain, 24 title, 25 full tune ticket, 26 paper cup, 27 BGM,
// 28 drifting text, 31 start menu background, 32 car color, 33 aura level,
// 34 full tune ticket fragment, 35 underneon lights, 36 team logo, 37 team token.
func (s *Season2) HandleBootGetconfigdataRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	host := s.env.Core.Server.TitleHostname()
	ver := deviceVersion(headers)
	keychip := keychipFromContext(ctx)
	api := apiBaseURL(s.env.Core, s.cfg, ver, keychip)
	matching := matchingBaseURL(s.env.Core, s.cfg, ver, keychip)

	vscount := []any{}
	// https://info-initialdac.sega.jp/1898/
	for _, r := range [][3]int{{10, 21, 483}, {40, 21, 484}, {80, 22, 516}, {120, 21, 461}, {180, 21, 462}} {
		vscount = append(vscount, jsonx.O("reward_upper_limit", r[0], "reward_lower_limit", r[0],
			"reward", []any{jsonx.O("reward_category", r[1], "reward_type", r[2])}))
	}
	courses := []any{}
	for id := 4; id <= 70; id += 2 {
		if id > 26 && id < 36 || id > 58 && id < 68 {
			continue
		}
		courses = append(courses, jsonx.O("course_id", id, "course_day", 0), jsonx.O("course_id", id, "course_day", 1))
	}
	start, end := date(2023, 1, 1), date(2029, 1, 1)

	resp := jsonx.O(
		"status_code", "0",
		"free_continue_enable", 1,
		"free_continue_new", 1,
		"free_continue_play", 1,
		"difference_time_to_jp", 0,
		"asset_version", "1", // has to match the game's to show theory of street
		"optional_version", "1",
		"disconnect_offset", 0,
		"boost_balance_version", "0",
		"time_release_number", "0",
		"play_stamp_enable", 1,
		"play_stamp_bonus_coin", 1,
		"gacha_chara_needs", 1,
		"both_win_system_control", 1,
		"subcard_system_congrol", 1,
		"server_maintenance_start_hour", 0,
		"server_maintenance_start_minutes", 0,
		"server_maintenance_end_hour", 0,
		"server_maintenance_end_minutes", 0,
		"domain_api_game", api,
		"domain_matching", matching,
		"domain_echo1", host+":"+strconv.Itoa(s.cfg.Echo1()),
		"domain_echo2", host+":"+strconv.Itoa(s.cfg.Echo2()),
		"domain_ping", host,
		"battle_gift_event_master", []any{},
		"round_event", []any{jsonx.O(
			"round_event_id", 30,
			"round_event_nm", s.env.Core.Server.Name()+" Event",
			"start_dt", start,
			"end_dt", end,
			"round_start_rank", 0,
			"save_filename", "0",
			"vscount", vscount,
			"rank", []any{},
			"point", []any{},
			"playable_course_list", courses,
		)},
		"last_round_event", []any{},
		"last_round_event_ranking", []any{},
		"round_event_exp", []any{},
		"stamp_info", s.stamps,
		"timerelease_no", 3, // 0 = the game's own data, else the version of gettimereleasedata
		"timerelease_avatar_gacha_no", 3, // the same for getgachadata
		"takeover_reward", []any{},
		"subcard_judge", []any{jsonx.O("condition_id", 1, "lower_rank", 0, "higher_rank", 10, "condition_start", 2, "condition_end", 3)},
		"special_promote", []any{jsonx.O("counter", 1, "online_rank_id", 1)},
		"matching_id", 1,
		"matching_group", []any{jsonx.O("group_id", 1, "group_percent", 1)},
		"timetrial_disp_date", date(2023, 10, 1),
		"buy_car_need_cash", 5000,
		"time_extension_limit", 1,
		"collabo_id", 0,
		"driver_debut_end_date", end,
	)
	for i := 1; i <= 8; i++ {
		resp.Set("online_battle_param"+strconv.Itoa(i), 1)
	}
	return resp.Set("theory_open_version", "1.30").
		Set("theory_close_version", "1.50").
		Set("special_mode_data", jsonx.O("start_dt", start, "end_dt", end, "story_type", 4)). // the Touhou event
		Set("timetrial_event_data", s.timetrialEvent)
}

// HandleBootBookkeepRequest ignores the cabinet's statistics.
func (s *Season2) HandleBootBookkeepRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any { return nil }

// HandleBootGetgachadataRequest sends the avatar gacha.
func (s *Season2) HandleBootGetgachadataRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	o, err := avatarGacha()
	if err != nil {
		s.log.Errorf("Avatar gacha: %v", err)
		return nil
	}
	return o
}

// HandleBootGettimereleasedataRequest sends the unlocked chapters. Chapter
// types: 1 story, 2 MF Ghost, 3 Bunta, 4 special event.
func (s *Season2) HandleBootGettimereleasedataRequest(_ context.Context, _, headers *jsonx.Obj) any {
	o, err := timeRelease(deviceVersion(headers))
	if err != nil {
		s.log.Errorf("Time release data: %v", err)
		return nil
	}
	return rewriteAnnounceURLs(o, announceBaseURL(s.env.Core, s.cfg), s.log)
}

// setTimes adds the car and times of a time trial row.
func setTimes(o *jsonx.Obj, r db.Row) *jsonx.Obj {
	return o.Set("style_car_id", r.Int("style_car_id")).
		Set("play_dt", r.Time("play_dt").Unix()).
		Set("section_time_1", r.Get("section_time_1")).
		Set("section_time_2", r.Get("section_time_2")).
		Set("section_time_3", r.Get("section_time_3")).
		Set("section_time_4", r.Get("section_time_4")).
		Set("mission", r.Get("mission"))
}

// HandleAdvertiseGetrankingdataRequest sends the attract mode rankings.
func (s *Season2) HandleAdvertiseGetrankingdataRequest(ctx context.Context, data, _ *jsonx.Obj) any {
	best := []any{}
	for _, u := range data.Objs("last_update_date") {
		course := u.Int("course_id")
		ranking := []any{}
		for i, r := range s.data.Ranking(ctx, course) {
			p := s.data.Profile(ctx, r.Int("user"))
			if p == nil {
				continue
			}
			ranking = append(ranking, setTimes(jsonx.O(
				"course_id", course,
				"rank", i+1,
				"username", str(p, "username"),
				"value", r.Int("goal_time"),
				"store", s.storeName(ctx, p.Int("store")),
				"country", p.Int("country"), // 9 is JPN
			), r))
		}
		best = append(best, jsonx.O("course_id", course, "ranking_data", ranking))
	}
	return jsonx.O("status_code", "0", "national_best_data", best, "shop_best_data", best, "rank_management_flag", 0)
}

// HandleLoginChecklockRequest logs the player in; the session it returns is
// the user id. lock_result: 0 already in use, 1 good, 2 too new.
func (s *Season2) HandleLoginChecklockRequest(ctx context.Context, data, _ *jsonx.Obj) any {
	uid := data.Int("id")
	lock, newPlayer, session := 0, 0, ""
	if owner, ok := s.data.Card.GetUserIdFromCard(ctx, str(data, "accesscode")); ok && uid > 0 && owner == uid {
		lock, session = 1, strconv.FormatInt(uid, 10)
		if s.data.Profile(ctx, uid) == nil {
			newPlayer = 1
		}
	}
	var procseq any = "a"
	if s.modern() {
		procseq = 1
	}
	return jsonx.O(
		"status_code", "0",
		"lock_result", lock,
		"lock_date", now(),
		"daily_play", 1,
		"session", session,
		"shared_security_key", "a",
		"session_procseq", procseq,
		"new_player", newPlayer,
		"server_status", 1,
	)
}

// HandleLoginUnlockRequest logs the player out.
func (s *Season2) HandleLoginUnlockRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "lock_result", 1)
}

// HandleLoginRelockRequest keeps the player logged in.
func (s *Season2) HandleLoginRelockRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "lock_result", 1, "lock_date", now())
}

// HandleLoginGuestplayRequest needs no data.
func (s *Season2) HandleLoginGuestplayRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return nil
}

// HandleLogSaveplaylogRequest is not stored.
func (s *Season2) HandleLogSaveplaylogRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return nil
}

// HandleLogSaveendlogRequest is not stored.
func (s *Season2) HandleLogSaveendlogRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return nil
}
