package idac

import (
	"context"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// storyData is _generate_story_data.
func (s *Season2) storyData(ctx context.Context, uid int64) []any {
	difficulties := map[int64][]any{}
	for _, d := range s.data.Rows(ctx, "idac_user_story_episode_difficulty", uid) {
		ep := d.Int("episode")
		difficulties[ep] = append(difficulties[ep], strip(d, "episode"))
	}
	episodes := map[int64][]any{}
	for _, e := range s.data.Rows(ctx, "idac_user_story_episode", uid) {
		ch, ep := e.Int("chapter"), e.Int("episode")
		list := difficulties[ep]
		if list == nil {
			list = []any{}
		}
		episodes[ch] = append(episodes[ch], jsonx.O("episode", ep, "play_status", e.Int("play_status"), "difficulty_data", list))
	}
	out := []any{}
	for _, st := range s.data.Rows(ctx, "idac_user_story", uid) {
		list := episodes[st.Int("chapter")]
		if list == nil {
			list = []any{}
		}
		out = append(out, strip(st).Set("episode_data", list))
	}
	return out
}

// specialData is _generate_special_data.
func (s *Season2) specialData(ctx context.Context, uid int64) []any {
	return stripAll(s.data.Challenges(ctx, uid, 4), "play_count")
}

// challengeData is _generate_challenge_data (the Bunta challenge).
func (s *Season2) challengeData(ctx context.Context, uid int64) []any {
	return stripAll(s.data.Challenges(ctx, uid, 3))
}

// stampData resets the daily and weekly counters after 1 am and returns the
// play stamps.
func (s *Season2) stampData(ctx context.Context, uid int64) []any {
	out := []any{}
	for _, row := range s.data.Rows(ctx, "idac_user_stamp", uid) {
		daily, weekly := resets(time.Now(), row.Time("create_date_daily"), row.Time("create_date_weekly"))
		reset := jsonx.New()
		if daily {
			reset.Set("create_date_daily", time.Now()).Set("daily_bonus", 0)
		}
		if weekly {
			reset.Set("create_date_weekly", time.Now()).Set("weekly_bonus", 0)
		}
		if reset.Len() > 0 {
			reset.Set("m_stamp_event_id", row.Get("m_stamp_event_id"))
			s.data.Put(ctx, "idac_user_stamp", uid, reset)
			row.Update(reset)
		}
		out = append(out, strip(row, "create_date_daily", "create_date_weekly"))
	}
	return out
}

// resets tells whether a day (from 1 am) and a week (from Monday 1 am) have
// begun since the given times.
func resets(now, daily, weekly time.Time) (day, week bool) {
	y, m, d := now.Date()
	today := time.Date(y, m, d, 1, 0, 0, 0, now.Location())
	monday := time.Date(y, m, d-(int(now.Weekday())+6)%7, 1, 0, 0, 0, now.Location())
	return !now.Before(today) && !today.Before(daily), !now.Before(monday) && !monday.Before(weekly)
}

// vsInfo lists the battles. 2.x gets one entry per battle, as in ARTEMiS;
// 3.x one entry with the totals per battle mode (0 online, 1 in store).
func (s *Season2) vsInfo(ctx context.Context, uid int64) []any {
	rows := s.data.Rows(ctx, "idac_user_vs_info", uid)
	if s.modern() {
		out := []any{}
		for mode := range int64(2) {
			if o := vsTotals(rows, mode); o != nil {
				out = append(out, o)
			}
		}
		return out
	}
	out := []any{}
	for _, v := range rows {
		out = append(out, oneBattle(v, 1, 0))
	}
	return out
}

func oneBattle(v *jsonx.Obj, mode int, priority any) *jsonx.Obj {
	return jsonx.O(
		"battle_mode", mode,
		"vs_cnt", 1,
		"vs_win", v.Get("win_flg"),
		"invalid", 0,
		"str", 0,
		"str_now", 0,
		"lose_now", 0,
		"vs_history", v.Get("vs_history"),
		"course_select_priority", priority,
		"vsinfo_course_data", []any{jsonx.O("course_id", v.Get("course_id"), "vs_cnt", 1, "vs_win", v.Get("win_flg"))},
	)
}

func vsTotals(rows []db.Row, mode int64) *jsonx.Obj {
	var last db.Row
	var count, wins, best, streak, losses int64
	perCourse := map[int64]*jsonx.Obj{}
	courses := []any{}
	for _, v := range rows {
		if v.Int("battle_mode") != mode {
			continue
		}
		last = v
		win := int64(0)
		if v.Int("win_flg") == 1 {
			win = 1
			streak, losses = streak+1, 0
			best = max(best, streak)
		} else {
			streak, losses = 0, losses+1
		}
		count, wins = count+1, wins+win
		id := v.Int("course_id")
		c := perCourse[id]
		if c == nil {
			c = jsonx.O("course_id", id, "vs_cnt", 0, "vs_win", 0)
			perCourse[id] = c
			courses = append(courses, c)
		}
		c.Set("vs_cnt", c.Int("vs_cnt")+1).Set("vs_win", c.Int("vs_win")+win)
	}
	if last == nil {
		return nil
	}
	return jsonx.O(
		"battle_mode", mode,
		"vs_cnt", count,
		"vs_win", wins,
		"invalid", 0,
		"str", best,
		"str_now", streak,
		"lose_now", losses,
		"vs_history", last.Get("vs_history"),
		"course_select_priority", last.Get("course_select_priority"),
		"break_count", last.Get("break_count"),
		"break_penalty_flag", false,
		"packet_loss", last.Get("packet_loss"),
		"vsinfo_course_data", courses,
	)
}

// car prepares a car row; 3.x also reads its id.
func (s *Season2) car(row db.Row) *jsonx.Obj {
	o := strip(row)
	if o.Get("parts_list") == nil {
		o.Set("parts_list", []any{})
	}
	if s.modern() {
		o.Set("id", row.Int("id"))
	}
	return o
}

func (s *Season2) cars(rows []db.Row) []any {
	out := make([]any, len(rows))
	for i, r := range rows {
		out[i] = s.car(r)
	}
	return out
}

// HandleUserGetdataRequest sends the whole player.
func (s *Season2) HandleUserGetdataRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	uid := userID(headers)
	p := s.data.Profile(ctx, uid)
	if p == nil {
		s.log.Warnf("User %d has no profile", uid)
		return nil
	}
	have, tuned := s.data.CarCounts(ctx, uid)
	var oldRank, oldConfig, oldTheory []string
	if !s.modern() { // columns 2.x does not know
		oldRank = []string{"rankup_chance_num"}
		oldConfig = []string{"favorite_bgm_list", "break_flag", "visible_my_stats", "visible_rival_stats"}
		oldTheory = []string{"rating"}
	}
	user := strip(p).
		Set("id", uid).
		Set("store_name", s.storeName(ctx, p.Int("store"))).
		Set("mode_rank_data", strip(s.data.Row(ctx, "idac_profile_rank", uid), oldRank...)).
		Set("have_car_cnt", have)

	cfgRow := s.data.Row(ctx, "idac_profile_config", uid)
	cfg := strip(cfgRow, append(oldConfig, "config_id")...).Set("id", cfgRow.Get("config_id"))

	courses := []any{}
	for _, c := range s.data.Rows(ctx, "idac_user_course", uid) {
		courses = append(courses, jsonx.O("id", 0, "course_id", c.Get("course_id"),
			"run_counts", c.Get("run_counts"), "skill_level_exp", c.Get("skill_level_exp")))
	}
	event := jsonx.New()
	if s.timetrialEventID != 0 {
		if e := s.data.Row(ctx, "idac_user_timetrial_event", uid, "timetrial_event_id", s.timetrialEventID); e != nil {
			event = strip(e)
		}
	}

	return jsonx.O(
		"status_code", "0",
		"user_base_data", user,
		"avatar_data", strip(s.data.Row(ctx, "idac_profile_avatar", uid)),
		"pick_up_car_data", s.cars(s.data.PickupCars(ctx, uid)),
		"story_data", s.storyData(ctx, uid),
		"vsinfo_data", s.vsInfo(ctx, uid),
		"stock_data", strip(s.data.Row(ctx, "idac_profile_stock", uid)),
		"mission_data", jsonx.O("id", 0, "achieve_flag", 0, "received_flag", 0, "update_dt", yesterday()),
		"weekly_mission_data", []any{},
		"course_data", courses,
		"toppatu_event_data", jsonx.O("id", 0, "event_id", 0, "count1", 0, "count2", 0, "count3", 0, "accept_flag", 0),
		"event_data", jsonx.O(
			"id", 0,
			"active_event_id", 0,
			"dialog_show_date", yesterday(),
			"show_start_dialog_flag", 1,
			"show_progress_dialog_flag", 1,
			"show_end_dialog_flag", 1,
			"end_event_id", 0,
		),
		"rewards_data", jsonx.New(),
		"login_bonus_data", jsonx.O("gacha_id", 0, "gacha_item_id", 0, "category", 0, "type", 0),
		"frozen_data", jsonx.O("frozen_status", 2),
		"penalty_data", jsonx.O("penalty_flag", 0, "penalty_2_level", 0),
		"config_data", cfg,
		"battle_gift_data", []any{},
		"ticket_data", s.tickets(ctx, uid),
		"round_event", []any{},
		"last_round_event", []any{},
		"past_round_event", []any{},
		"total_round_point", 0,
		"stamp_event_data", s.stampData(ctx, uid),
		"avatar_gacha_lottery_data", jsonx.O("avatar_gacha_id", 0),
		"fulltune_count", tuned,
		"total_car_parts_count", 0,
		"car_layout_count", []any{},
		"car_style_count", []any{},
		"car_use_count", []any{},
		"maker_use_count", []any{},
		"story_course", []any{jsonx.O("course_id", 0, "count", 1)},
		"theory_data", strip(s.data.Row(ctx, "idac_profile_theory", uid), oldTheory...),
		"theory_course_data", stripAll(s.data.Rows(ctx, "idac_user_theory_course", uid)),
		"theory_partner_data", stripAll(s.data.Rows(ctx, "idac_user_theory_partner", uid)),
		"theory_running_pram_data", stripAll(s.data.Rows(ctx, "idac_user_theory_running", uid)),
		"special_mode_data", s.specialData(ctx, uid),
		"challenge_mode_data", s.challengeData(ctx, uid),
		"season_rewards_data", []any{},
		"timetrial_event_data", event,
		"special_mode_hint_data", jsonx.O("story_type", 0, "hint_display_flag", 0),
	)
}

// HandleUserCreateaccountRequest makes the profile, with the first car.
func (s *Season2) HandleUserCreateaccountRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	profile := data.Clone().
		Set("store", headerInt(headers, "a_store", 0)).
		Set("country", headerInt(headers, "a_country", 0)).
		Set("asset_version", headerInt(headers, "asset_version", 1))
	s.data.Put(ctx, "idac_profile", uid, profile)
	s.data.Put(ctx, "idac_profile_rank", uid, data.Obj("mode_rank_data"))
	s.data.Put(ctx, "idac_profile_stock", uid, jsonx.New()) // GetData needs a row
	s.saveStock(ctx, uid, data.Obj("takeover_stock_obj"))
	s.data.PutAll(ctx, "idac_user_ticket", uid, data.Objs("takeover_ticket"))
	s.saveConfig(ctx, uid, data.Obj("config_obj"))
	s.saveAvatar(ctx, uid, data.Obj("avatar_obj"))
	if car := data.Obj("car_obj"); car.Len() > 0 {
		s.data.Put(ctx, "idac_user_car", uid, car)
	}
	return okReply()
}

// HandleUserUpdateloginRequest is not used by 2.x data.
func (s *Season2) HandleUserUpdateloginRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return nil
}

// HandleUserUpdatestampinfoRequest saves the play stamps.
func (s *Season2) HandleUserUpdatestampinfoRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	s.data.PutAll(ctx, "idac_user_stamp", userID(headers), data.Objs("stamp_event_data"))
	return okReply()
}

// HandleUserUpdatecartuneRequest saves a car's tuning.
func (s *Season2) HandleUserUpdatecartuneRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	if data.Bool("use_ticket") {
		s.data.UseTicket(ctx, uid, ticketFullTune, 1)
		data.Set("tune_level", fullTuneLevel)
	}
	s.data.Put(ctx, "idac_user_car", uid, data)
	return jsonx.O("status_code", "0", "story_data", s.storyData(ctx, uid), "car_use_count", []any{}, "maker_use_count", []any{})
}

// HandleUserUpdatemoderesultRequest saves the end of a session.
func (s *Season2) HandleUserUpdatemoderesultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveStock(ctx, uid, data.Obj("stock_obj"))
	s.data.PutAll(ctx, "idac_user_ticket", uid, data.Objs("ticket_data"))
	s.saveRank(ctx, uid, data.Obj("reward_dist_obj"))
	s.data.UpdateProfile(ctx, uid, data)
	s.saveConfig(ctx, uid, data.Obj("config_obj"))
	return jsonx.O("status_code", "0", "server_status", 1)
}

// timeTrialData is _generate_time_trial_data for a version.
func (s *Season2) timeTrialData(ctx context.Context, ver int, uid int64) []any {
	best := map[int64]db.Row{}
	for _, t := range s.data.BestCourses(ctx, ver, uid) {
		best[t.Int("course_id")] = t
	}
	out := []any{}
	for _, c := range s.data.Rows(ctx, "idac_user_course", uid) {
		id := c.Int("course_id")
		t := best[id]
		if t == nil {
			continue
		}
		out = append(out, jsonx.O(
			"style_car_id", t.Int("style_car_id"),
			"course_id", id,
			"skill_level_exp", c.Int("skill_level_exp"),
			"goal_time", t.Int("goal_time"),
			"rank", s.data.Rank(ctx, ver, id, 0, t.Int("goal_time")),
			"rank_dt", t.Time("play_dt").Unix(),
		))
	}
	return out
}

// HandleUserGetpastseasontadataRequest: season 1 is version 0.
func (s *Season2) HandleUserGetpastseasontadataRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	season := data.Int("season_id")
	return jsonx.O("status_code", "0", "season_id", season,
		"past_season_timetrial_data", s.timeTrialData(ctx, int(season)-1, userID(headers)))
}

// HandleUserGettadataRequest sends this season's time trials.
func (s *Season2) HandleUserGettadataRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "timetrial_data", s.timeTrialData(ctx, s.ver, userID(headers)))
}
