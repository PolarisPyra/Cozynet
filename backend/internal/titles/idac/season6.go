package idac

import (
	"context"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// Season6 serves 1.71 and later in the format of 3.41. It is not in ARTEMiS:
// the layouts come from the client (data/schema_v341.txt), and every reply is
// brought into them by schema.shape, so handlers leave out what is zero.
type Season6 struct{ *Season2 }

// HandleBootGetconfigdataRequest changes the 2.x config where 3.x differs.
func (s *Season6) HandleBootGetconfigdataRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	resp := jsonx.AsObj(s.Season2.HandleBootGetconfigdataRequest(ctx, data, headers))
	for _, e := range resp.Objs("round_event") {
		e.Set("playable_course_arr", []any{jsonx.O("start_rank", 0, "end_rank", 99, "playable_course_list", e.Get("playable_course_list"))})
	}
	if v := str(headers, "asset_version"); v != "" {
		resp.Set("asset_version", v)
	}
	event := s.timetrialEvent.Clone()
	if event.Len() > 0 {
		rewards := []any{}
		for _, r := range event.Objs("reward") {
			rewards = append(rewards, jsonx.O("rank", 0, "ranking_type", 0, "comment", "", "style_car_id", []any{}).Update(r))
		}
		event.Set("reward", rewards)
	}
	return resp.
		Set("theory_close_version", "9.99").
		Set("timerelease_no", s.release(ctx, deviceVersion(headers), "number").number).
		Set("timetrial_event_data", event).
		Set("cabinet_id", 1)
}

// release picks the time release data for a device version: the newest of what
// diana-read imported and what Diana ships with. Number 0 means there is none.
func (s *Season6) release(ctx context.Context, ver int, col string) release {
	var best release
	if row := s.data.TimeRelease(ctx, ver, `"version", "number", `+col); row != nil {
		best = release{int(row.Int("version")), row.Int("number"), row.Obj("data")}
	}
	shipped, err := releases()
	if err != nil {
		s.log.Errorf("Time release data: %v", err)
	}
	for _, r := range shipped {
		if r.ver <= ver && r.newer(best) {
			best = r
		}
	}
	return best
}

// HandleBootGettimereleasedataRequest sends what is out: cars, courses, story
// chapters, parts, music, menus, the announcement pictures (the client loads
// them from their url) and the battle balance. The client asks when
// timerelease_no is not the number it has; at 0 it uses the game's own data.
func (s *Season6) HandleBootGettimereleasedataRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	r := s.release(ctx, deviceVersion(headers), "data")
	if r.data == nil {
		s.log.Warnf("No time release data for %d, import it with diana-read --binfolder", deviceVersion(headers))
		return nil
	}
	s.log.Infof("Time release data %d of version %d", r.number, r.ver)
	// Some of the game's files have "none" as their status.
	return jsonx.New().Update(r.data).Set("status_code", "0")
}

// HandleLoginGuestplayRequest starts a play without a card.
func (s *Season6) HandleLoginGuestplayRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "session", "", "shared_security_key", "a", "session_procseq", 1)
}

// HandleLogSaveplaystatuslogRequest is not stored.
func (s *Season6) HandleLogSaveplaystatuslogRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return nil
}

// HandleLogSaveerrorlogRequest is not stored.
func (s *Season6) HandleLogSaveerrorlogRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return nil
}

// HandleUserGetdataRequest adds the 3.x parts to the player.
func (s *Season6) HandleUserGetdataRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	resp := jsonx.AsObj(s.Season2.HandleUserGetdataRequest(ctx, data, headers))
	if resp == nil {
		return nil
	}
	uid := userID(headers)
	user := resp.Obj("user_base_data")
	user.Set("last_play_dt", user.Get("last_play_date"))
	tips := s.data.Row(ctx, "idac_profile_tips", uid)
	resp.Set("frozen_data", jsonx.O("frozen_status", 0)).
		Set("driver_debut", s.data.Row(ctx, "idac_user_driver_debut", uid)).
		Set("special_mode_hint_data", jsonx.O("story_type", tips.Int("hint_story_type"), "hint_display_flag", tips.Int("hint_display_flag"))).
		Set("tips_info", tips).
		Set("expansion_mode_data", jsonx.List(s.data.Rows(ctx, "idac_user_expansion_map", uid))).
		Set("expansion_mode_content_data", jsonx.List(s.data.Rows(ctx, "idac_user_expansion_content", uid))).
		Set("support_mission_data", jsonx.List(s.data.Rows(ctx, "idac_user_support_mission", uid)))
	if t := s.data.TeamOf(ctx, uid); t != nil {
		resp.Set("team_info", s.teamInfo(ctx, t)).Set("league_info", s.leagueInfo(ctx, t))
	}
	return resp
}

// saveModern stores the parts of a mode result that only 3.x sends.
func (s *Season2) saveModern(ctx context.Context, uid int64, data *jsonx.Obj, mode string) {
	s.data.CountMode(ctx, uid, mode)
	if o := data.Obj("driver_debut_obj"); o.Len() > 0 {
		s.data.Put(ctx, "idac_user_driver_debut", uid, o)
	}
	if o := data.Obj("support_mission"); o.Int("mission_no") > 0 {
		s.data.Put(ctx, "idac_user_support_mission", uid, o)
	}
	if mode == "special" {
		s.data.Put(ctx, "idac_profile_tips", uid, jsonx.O("hint_story_type", data.Int("story_type"), "hint_display_flag", data.Int("hint_display_flag")))
	}
	s.saveTeamResult(ctx, uid, data)
}

// saveTune saves the tuning a story episode gave to the car.
func (s *Season2) saveTune(ctx context.Context, uid int64, data *jsonx.Obj) {
	set := jsonx.New()
	for _, k := range []string{"tune_point", "tune_level"} {
		if v := data.Int(k); v > 0 {
			set.Set(k, v)
		}
	}
	if set.Len() > 0 {
		s.data.DB.Update(ctx, "idac_user_car", set, `"user" = ? AND "version" = ? AND style_car_id = ?`, uid, s.ver, data.Int("style_car_id"))
	}
}

// CountMode adds a play to a counter of tips_info.
func (d *Data) CountMode(ctx context.Context, uid int64, mode string) {
	col := mode + "_play_count"
	d.DB.Run(ctx, `INSERT INTO idac_profile_tips ("user", "version", `+col+`) VALUES ($1, $2, 1)
		ON CONFLICT ("user", "version") DO UPDATE SET `+col+` = COALESCE(idac_profile_tips.`+col+`, 0) + 1`, uid, d.ver)
}

// HandleUserUpdateloginRequest saves the rewards shown at login.
func (s *Season6) HandleUserUpdateloginRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.data.UpdateProfile(ctx, uid, data)
	s.saveStock(ctx, uid, data.Obj("stock_obj"))
	s.saveAvatar(ctx, uid, data.Obj("avatar_obj"))
	s.data.PutAll(ctx, "idac_user_ticket", uid, data.Objs("ticket_data"))
	_, tuned := s.data.CarCounts(ctx, uid)
	return jsonx.O("status_code", "0", "stamp_event_data", s.stampData(ctx, uid), "fulltune_count", tuned)
}

// HandleUserUpdatemoderesultRequest also saves the tips that were shown.
func (s *Season6) HandleUserUpdatemoderesultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	if tips := str(data, "tips_list"); tips != "" {
		s.data.Put(ctx, "idac_profile_tips", userID(headers), jsonx.O("tips_list", tips))
	}
	return s.Season2.HandleUserUpdatemoderesultRequest(ctx, data, headers)
}

// HandleUserUpdateonlinebattleRequest gives no penalty.
func (s *Season6) HandleUserUpdateonlinebattleRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "bothwin_penalty", 0)
}

// HandleUserUpdatedriverdebutticketstatusRequest saves a used driver debut ticket.
func (s *Season6) HandleUserUpdatedriverdebutticketstatusRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	status := 0
	if s.data.Put(ctx, "idac_user_driver_debut", userID(headers), pick(data, "use_dt", "ticket_cnt")) {
		status = 1
	}
	return jsonx.O("status_code", "0", "update_status", status)
}

// HandleUserCheckngwordsRequest is part of naming a team; nothing is refused.
func (s *Season6) HandleUserCheckngwordsRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "ng_flag", 0)
}

// HandleUserGetpastseasonrounddataRequest: past round events are not stored.
func (s *Season6) HandleUserGetpastseasonrounddataRequest(_ context.Context, data, _ *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "season_id", data.Int("season_id"))
}

// HandleUserGetcoursepickupcarmybestRequest sends the user's best times on a
// course with the given cars.
func (s *Season6) HandleUserGetcoursepickupcarmybestRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid, course := userID(headers), data.Int("course_id")
	wanted := map[int64]bool{}
	for _, c := range data.Objs("car_ids") {
		wanted[c.Int("style_car_id")] = true
	}
	cars := []any{}
	for _, r := range s.data.BestCars(ctx, course, uid) {
		if len(wanted) == 0 || wanted[r.Int("style_car_id")] {
			cars = append(cars, s.carBest(len(cars)+1, uid, s.env.Core.Server.Name(), r))
		}
	}
	return jsonx.O("status_code", "0", "course_pickup_car_best_data", []any{jsonx.O("course_id", course, "car_list", cars)})
}

// HandleUserUpdateexpansionmoderesultRequest saves an expansion mode battle:
// the position played, the positions it opened and the content's state.
func (s *Season6) HandleUserUpdateexpansionmoderesultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveResult(ctx, uid, data, "expansion", "use_count")

	content, area, pos := data.Int("content_id"), data.Int("map_id"), data.Int("position_id")
	win, best := int64(0), int64(0)
	if data.Int("win_flag") == 1 {
		win = 1
	}
	for _, k := range []string{"advantage_0", "advantage_1", "advantage_2", "advantage_3"} {
		best = max(best, data.Int(k))
	}
	s.data.DB.Run(ctx, `INSERT INTO idac_user_expansion_map AS m
		("user", "version", content_id, map_id, position_id, clear_flag, play_count, clear_count, advantage, update_dt)
		VALUES ($1, $2, $3, $4, $5, $6, 1, $6, $7, $8)
		ON CONFLICT ("user", "version", content_id, map_id, position_id) DO UPDATE SET
		clear_flag = GREATEST(m.clear_flag, EXCLUDED.clear_flag), play_count = m.play_count + 1,
		clear_count = m.clear_count + EXCLUDED.clear_count, advantage = GREATEST(m.advantage, EXCLUDED.advantage),
		update_dt = EXCLUDED.update_dt`, uid, s.ver, content, area, pos, win, best, now())
	for _, n := range data.Objs("next_position_id_list") {
		if n.Int("flag") != 0 {
			s.data.DB.Run(ctx, `INSERT INTO idac_user_expansion_map ("user", "version", content_id, map_id, position_id, update_dt)
				VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`, uid, s.ver, content, area, n.Int("next_position_id"), now())
		}
	}
	s.data.Put(ctx, "idac_user_expansion_content", uid, data)

	mine := s.data.Row(ctx, "idac_user_expansion_map", uid, "content_id", content, "map_id", area, "position_id", pos).Int("advantage")
	faster := s.data.DB.Scalar(ctx, `SELECT count(*) FROM idac_user_expansion_map
		WHERE "version" = $1 AND content_id = $2 AND map_id = $3 AND position_id = $4 AND advantage > $5`, s.ver, content, area, pos, mine)
	return s.resultReply(ctx, uid, jsonx.O("status_code", "0", "expansion_mode_data", jsonx.O(
		"content_id", content, "map_id", area, "position_id", pos, "rank", jsonx.ToInt(faster)+1, "advantage", mine)))
}

// lotteryInfo sends the draws of a number lottery (0: the latest one).
func (s *Season6) lotteryInfo(ctx context.Context, uid, schedule int64) *jsonx.Obj {
	rows := s.data.Rows(ctx, "idac_user_number_lottery", uid)
	if schedule == 0 {
		for _, r := range rows {
			schedule = max(schedule, r.Int("m_number_lottery_schedule_no"))
		}
	}
	out := jsonx.O("lottery_count", 0)
	wins := []any{}
	for _, r := range rows {
		if r.Int("m_number_lottery_schedule_no") != schedule {
			continue
		}
		if r.Int("win_number") == 0 {
			out.Set("lottery_count", r.Int("lottery_count"))
		} else {
			wins = append(wins, r)
		}
	}
	return out.Set("win_list", wins)
}

// HandleFactoryNumberlotterybeforeRequest sends the draws so far.
func (s *Season6) HandleFactoryNumberlotterybeforeRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "lottery_info", s.lotteryInfo(ctx, userID(headers), data.Int("m_number_lottery_schedule_no")))
}

// HandleFactoryNumberlotteryresultRequest saves a draw: the count, a won
// number and the license plate it puts on the car.
func (s *Season6) HandleFactoryNumberlotteryresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid, schedule, won := userID(headers), data.Int("m_number_lottery_schedule_no"), data.Int("win_number")
	save := func(number, count int64) {
		s.data.Put(ctx, "idac_user_number_lottery", uid, jsonx.O("m_number_lottery_schedule_no", schedule, "win_number", number, "lottery_count", count))
	}
	save(0, data.Int("lottery_count"))
	if won > 0 {
		save(won, data.Int("lottery_count"))
	}
	s.data.UpdateProfile(ctx, uid, pick(data, "cash", "total_cash", "dressup_point", "avatar_point"))
	s.data.PutAll(ctx, "idac_user_ticket", uid, data.Objs("ticket_data"))
	if no := data.Int("l_no"); no > 0 {
		s.data.DB.Update(ctx, "idac_user_car", jsonx.O("l_no", no), `"user" = ? AND "version" = ? AND style_car_id = ?`, uid, s.ver, data.Int("style_car_id"))
	}
	return jsonx.O("status_code", "0", "lottery_info", s.lotteryInfo(ctx, uid, schedule))
}

// bonuses returns a team member's bonus counters, zero once their day or week
// is over.
func bonuses(m *jsonx.Obj) (daily, weekly int64) {
	at := m.Time("bonus_date")
	day, week := resets(time.Now(), at, at)
	if !day {
		daily = m.Int("daily_bonus")
	}
	if !week {
		weekly = m.Int("weekly_bonus")
	}
	return daily, weekly
}

func trimName(s string, n int) string {
	r := []rune(strings.TrimSpace(s))
	return string(r[:min(len(r), n)])
}
