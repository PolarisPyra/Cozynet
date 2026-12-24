package idac

import (
	"context"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// HandleUserUpdatetimetrialresultRequest saves a time trial. The ranks count
// the players that were faster before this run.
func (s *Season2) HandleUserUpdatetimetrialresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveResult(ctx, uid, data, "timetrial", "use_count", "timetrial_use_count")

	course, car, goal := data.Int("course_id"), data.Int("style_car_id"), data.Int("goal_time")
	s.data.AddRun(ctx, uid, course, data.Int("skill_level_exp"))
	rank := s.data.Rank(ctx, s.ver, course, 0, goal)
	carRank := s.data.Rank(ctx, s.ver, course, car, goal)
	if goal > 0 {
		best := s.data.Row(ctx, "idac_user_time_trial", uid, "course_id", course, "style_car_id", car)
		if best == nil || goal < best.Int("goal_time") {
			data.Set("play_dt", time.Now())
			s.data.Put(ctx, "idac_user_time_trial", uid, data)
		}
	}
	event := jsonx.O("timetrial_event_id", s.timetrialEventID, "point", data.Int("event_point"))
	if s.timetrialEventID != 0 {
		s.data.Put(ctx, "idac_user_timetrial_event", uid, event)
	}
	return s.resultReply(ctx, uid, jsonx.O(
		"status_code", "0",
		"course_rank", rank,
		"course_car_rank", carRank,
		"location_course_store_rank", rank,
		"timetrial_event_data", event,
	))
}

// HandleUserUpdatestoryresultRequest saves a story episode. A chapter can be
// played through chapter_loop_max times; play_status 1 is active, 2 cleared.
func (s *Season2) HandleUserUpdatestoryresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveResult(ctx, uid, data, "story", "use_count", "story_use_count")
	if s.modern() {
		s.saveTune(ctx, uid, data)
	}

	chapter, episode, difficulty := data.Int("chapter"), data.Int("episode"), data.Int("difficulty")
	status, loop := data.Int("play_status"), int64(1)
	if st := s.data.Row(ctx, "idac_user_story", uid, "chapter", chapter); st != nil {
		loop = st.Int("loop_count")
	}
	// A difficulty below the loop count cannot clear the episode, otherwise
	// the next difficulties earn nothing.
	if difficulty < loop {
		status = 1
	}
	if e := s.data.Row(ctx, "idac_user_story_episode", uid, "chapter", chapter, "episode", episode); e != nil && status < e.Int("play_status") {
		status = 2
	}
	s.data.Put(ctx, "idac_user_story_episode", uid, jsonx.O("chapter", chapter, "episode", episode, "play_status", status))
	if loop < data.Int("chapter_loop_max") && data.Int("chapter_clear") == 1 {
		loop++
		s.data.DB.Run(ctx, `UPDATE idac_user_story_episode SET play_status = 1 WHERE "user" = $1 AND chapter = $2`, uid, chapter)
	}
	s.data.Put(ctx, "idac_user_story", uid, jsonx.O("story_type", data.Int("story_type"), "chapter", chapter, "loop_count", loop))
	s.data.Put(ctx, "idac_user_story_episode_difficulty", uid, jsonx.O(
		"episode", episode,
		"difficulty", difficulty,
		"play_count", 1,
		"clear_count", 1,
		"play_status", data.Int("play_status"),
		"play_score", data.Int("play_score"),
	))
	return s.resultReply(ctx, uid, jsonx.O("status_code", "0", "story_data", s.storyData(ctx, uid)))
}

// saveChallenge saves a special or challenge mode battle and counts it.
func (s *Season2) saveChallenge(ctx context.Context, uid int64, data *jsonx.Obj) {
	data.Del("play_count")
	if c := s.data.Row(ctx, "idac_user_challenge", uid, "vs_type", data.Int("vs_type"), "play_difficulty", data.Int("play_difficulty")); c != nil {
		data.Set("play_count", c.Int("play_count")+1)
	}
	s.data.Put(ctx, "idac_user_challenge", uid, data)
}

// HandleUserUpdatespecialmoderesultRequest saves the special event (story type 4).
func (s *Season2) HandleUserUpdatespecialmoderesultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveResult(ctx, uid, data, "special", "story_use_count")
	s.saveChallenge(ctx, uid, data)
	return s.resultReply(ctx, uid, jsonx.O("status_code", "0", "special_mode_data", s.specialData(ctx, uid)))
}

// HandleUserUpdatechallengemoderesultRequest saves the challenge mode (story type 3).
func (s *Season2) HandleUserUpdatechallengemoderesultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveResult(ctx, uid, data, "challenge", "story_use_count")
	s.saveChallenge(ctx, uid, data)
	return s.resultReply(ctx, uid, jsonx.O("status_code", "0", "challenge_mode_data", s.challengeData(ctx, uid)))
}

// HandleUserUpdatetheoryresultRequest saves a theory of street battle. Any
// positive advantage is a win.
func (s *Season2) HandleUserUpdatetheoryresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveResult(ctx, uid, data, "theory", "use_count", "theory_use_count")

	old := s.data.Row(ctx, "idac_profile_theory", uid)
	win := int64(0)
	for _, k := range []string{"advantage_1", "advantage_2", "advantage_3", "advantage_4"} {
		if data.Int(k) > 0 {
			win = 1
		}
	}
	counts := jsonx.O(
		"play_count", old.Int("play_count")+1,
		"play_count_multi", old.Int("play_count_multi")+1,
		"win_count", old.Int("win_count")+win,
		"win_count_multi", old.Int("win_count_multi")+win,
	)
	s.data.Put(ctx, "idac_profile_theory", uid, pick(data, "partner_id", "partner_progress", "partner_progress_score",
		"practice_start_rank", "general_flag", "vs_history", "rating").
		Set("vs_history_multi", data.Get("vs_history")).Update(counts))
	s.data.Put(ctx, "idac_user_theory_course", uid, pick(data, "course_id", "max_victory_grade", "powerhouse_lv", "powerhouse_exp").
		Set("run_count", 1).
		Set("played_powerhouse_lv", data.Get("powerhouse_lv")).
		Set("update_dt", time.Now()))
	s.data.Put(ctx, "idac_user_theory_partner", uid, pick(data, "partner_id", "fellowship_lv", "fellowship_exp"))
	s.data.Put(ctx, "idac_user_theory_running", uid, pick(data, "course_id", "attack", "defense", "safety", "runaway", "trick_flag"))

	return s.resultReply(ctx, uid, jsonx.O("status_code", "0", "played_powerhouse_lv", data.Int("powerhouse_lv")).Update(counts))
}

// HandleUserUpdateonlinebattleRequest is sent before an online battle.
func (s *Season2) HandleUserUpdateonlinebattleRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "bothwin_penalty", 1)
}

// saveBattle stores a battle (mode 0 online, 1 in store) and returns
// vsinfo_data. 2.x always gets battle mode 0, as in ARTEMiS.
func (s *Season2) saveBattle(ctx context.Context, uid int64, data *jsonx.Obj, mode int64, priority any) any {
	data.Set("battle_mode", mode)
	s.data.Put(ctx, "idac_user_vs_info", uid, data)
	if s.modern() {
		return vsTotals(s.data.Rows(ctx, "idac_user_vs_info", uid), mode)
	}
	return oneBattle(data, 0, priority)
}

// HandleUserUpdateonlinebattleresultRequest saves an online battle.
func (s *Season2) HandleUserUpdateonlinebattleresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveResult(ctx, uid, data, "online_battle", "use_count", "net_vs_use_count")
	return s.resultReply(ctx, uid, jsonx.O(
		"status_code", "0",
		"vsinfo_data", s.saveBattle(ctx, uid, data, 0, data.Get("course_select_priority")),
		"round_event", []any{jsonx.O("count", 1, "win", 1, "rank", 1, "point", 1, "total_round_point", 1)},
	))
}

// HandleUserUpdatestorebattleresultRequest saves an in-store battle.
func (s *Season2) HandleUserUpdatestorebattleresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveResult(ctx, uid, data, "store_battle", "use_count", "vs_use_count")
	return s.resultReply(ctx, uid, jsonx.O("status_code", "0", "vsinfo_data", s.saveBattle(ctx, uid, data, 1, 0)))
}
