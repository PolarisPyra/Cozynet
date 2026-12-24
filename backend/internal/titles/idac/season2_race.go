package idac

import (
	"context"
	"math/rand/v2"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// carBest is an entry of a best time list; member has no known meaning.
func (s *Season2) carBest(rank int, member int64, store string, r db.Row) *jsonx.Obj {
	return setTimes(jsonx.O("rank", rank, "member", member, "value", r.Int("goal_time"), "store", store, "car_id", 0), r)
}

// pickupBest lists the user's best time per car on every course.
func (s *Season2) pickupBest(ctx context.Context, uid int64) []any {
	out := []any{}
	for _, course := range s.data.TimeTrialCourses(ctx) {
		cars := []any{}
		for i, r := range s.data.BestCars(ctx, course, uid) {
			cars = append(cars, s.carBest(i+1, uid, s.env.Core.Server.Name(), r))
		}
		out = append(out, jsonx.O("course_id", course, "car_list", cars))
	}
	return out
}

// HandleTimetrialGetbestrecordpretaRequest is sent before the course select.
func (s *Season2) HandleTimetrialGetbestrecordpretaRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	uid := userID(headers)
	mine := []any{}
	for _, r := range s.data.BestCourses(ctx, s.ver, uid) {
		mine = append(mine, setTimes(jsonx.O(
			"course_id", r.Int("course_id"),
			"rank", 1,
			"member", 10000,
			"value", r.Int("goal_time"),
			"total", 10,
			"store", s.env.Core.Server.Name(),
			"car_id", 0,
		), r))
	}
	return jsonx.O("status_code", "0", "course_mybest_data", mine, "course_pickup_car_best_data", s.pickupBest(ctx, uid))
}

// HandleTimetrialGetbestrecordprebattleRequest is sent before a battle.
func (s *Season2) HandleTimetrialGetbestrecordprebattleRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "course_pickup_car_best_data", s.pickupBest(ctx, userID(headers)))
}

// HandleTimetrialGetbestrecordpreraceRequest sends the rankings of a course.
func (s *Season2) HandleTimetrialGetbestrecordpreraceRequest(ctx context.Context, data, _ *jsonx.Obj) any {
	course := data.Int("course_id")
	stores := map[int64]string{} // per user
	list := func(rows []db.Row, withCourse bool) []any {
		out := []any{}
		for i, r := range rows {
			uid := r.Int("user")
			store, ok := stores[uid]
			if !ok {
				store = s.storeName(ctx, s.data.Profile(ctx, uid).Int("store"))
				stores[uid] = store
			}
			o := s.carBest(i+1, uid, store, r)
			if withCourse {
				o = jsonx.O("course_id", course).Update(o)
			}
			out = append(out, o)
		}
		return out
	}
	return jsonx.O(
		"status_code", "0",
		"course_car_best_data", []any{jsonx.O("course_id", course, "car_list", list(s.data.BestCars(ctx, course, 0), false))},
		"course_best_data", list(s.data.Ranking(ctx, course), true),
	)
}

// HandleTimetrialGetcarbestRequest is not answered.
func (s *Season2) HandleTimetrialGetcarbestRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return nil
}

// The avatars of CPU rivals: sex, face, eye, mouth, hair, body.
var cpuAvatars = [][6]int{
	{0, 1, 1, 1, 1, 1},
	{0, 1, 1, 1, 19, 2},
	{1, 91, 265, 13, 369, 113},
	{1, 91, 265, 13, 387, 114},
}

// rival is one entry of _generate_theory_rival_data. A CPU rival (uid 0) has
// the strength of the requesting player.
func (s *Season2) rival(ctx context.Context, uid, courseID, reqUID int64) *jsonx.Obj {
	cpu := uid == 0
	if cpu {
		uid = reqUID
	}
	p := s.data.Profile(ctx, uid).Clone()
	var avatar, car, running db.Row
	if cpu {
		p.Set("username", "ＣＰＵ").Set("country", 9).Set("store", 0).Set("mytitle_id", 0).
			Set("stamp_key_assign_0", 0).Set("stamp_key_assign_1", 1).
			Set("stamp_key_assign_2", 2).Set("stamp_key_assign_3", 3)
		a := cpuAvatars[rand.IntN(len(cpuAvatars))]
		avatar = jsonx.O("sex", a[0], "face", a[1], "eye", a[2], "mouth", a[3], "hair", a[4], "body", a[5], "bg", 1)
		car = s.data.RandomCar(ctx, 0)
	} else {
		avatar = s.data.Row(ctx, "idac_profile_avatar", uid)
		car = s.data.RandomCar(ctx, uid)
		running = s.data.Row(ctx, "idac_user_theory_running", uid, "course_id", courseID)
	}
	if running == nil {
		// 127 after the first play, so 128 before it
		running = jsonx.O("attack", 128, "defense", 128, "safety", 128, "runaway", 128, "trick_flag", 0)
	}
	parts := []any{}
	for _, part := range car.Objs("parts_list") {
		parts = append(parts, part.Int("parts"))
	}
	eval := s.data.DB.Scalar(ctx, `SELECT eval_id FROM idac_user_time_trial WHERE "user" = $1 AND "version" = $2 AND course_id = $3
		ORDER BY goal_time, id LIMIT 1`, uid, s.ver, courseID)

	o := jsonx.O(
		"id", uid,
		"name", str(p, "username"),
		"grade", s.data.Row(ctx, "idac_profile_rank", uid).Int("grade"),
		"powerhouseLv", s.data.Row(ctx, "idac_user_theory_course", uid, "course_id", courseID).Int("powerhouse_lv"),
		"mytitleId", p.Int("mytitle_id"),
		"country", p.Int("country"),
		"auraId", p.Int("aura_id"),
		"auraColor", p.Int("aura_color_id"),
		"auraLine", p.Int("aura_line_id"),
		"roundRanking", 0,
		"storeName", s.storeName(ctx, p.Int("store")),
		"sex", avatar.Int("sex"),
		"face", avatar.Int("face"),
		"eye", avatar.Int("eye"),
		"mouth", avatar.Int("mouth"),
		"hair", avatar.Int("hair"),
		"glasses", avatar.Int("glasses"),
		"faceAccessory", avatar.Int("face_accessory"),
		"body", avatar.Int("body"),
		"bodyAccessory", avatar.Int("body_accessory"),
		"behind", avatar.Int("behind"),
		"bg", avatar.Int("bg"),
		"effect", avatar.Int("effect"),
		"special", avatar.Int("special"),
	).Update(carFields(car)).Update(jsonx.O(
		"partsList", parts,
		"partsCount", car.Int("equip_parts_count"),
		"stamp0", p.Int("stamp_key_assign_0"),
		"stamp1", p.Int("stamp_key_assign_1"),
		"stamp2", p.Int("stamp_key_assign_2"),
		"stamp3", p.Int("stamp_key_assign_3"),
		"attack", running.Int("attack"),
		"defense", running.Int("defense"),
		"safety", running.Int("safety"),
		"runaway", running.Int("runaway"),
		"trickFlg", running.Int("trick_flag"),
		"taEval", jsonx.ToInt(eval), // the time trial medal
	))
	if s.modern() && !cpu {
		o.Set("stickerid", p.Int("sticker_id"))
		if t := s.data.TeamOf(ctx, uid); t != nil {
			o.Set("teamName", str(t, "name")).Set("league_rank_id", t.Int("league_rank_id"))
		}
	}
	return o
}

// carFields names a car the way the rival and team replies do.
func carFields(car db.Row) *jsonx.Obj {
	return jsonx.O(
		"styleCarId", car.Int("style_car_id"),
		"color", car.Int("color"),
		"bureau", car.Int("bureau"),
		"kana", car.Int("kana"),
		"sNo", car.Int("s_no"),
		"lNo", car.Int("l_no"),
		"tuneLv", car.Int("tune_level"),
		"carFlag", car.Int("car_flag"),
		"tunePoint", car.Int("tune_point"),
		"infinityTune", car.Int("infinity_tune"),
		"tuneParts", car.Int("tune_parts"),
	)
}

// HandleTheoryMatchingRequest picks nine rivals for auto match and three of
// the same powerhouse level for power match, filled up with CPUs.
func (s *Season2) HandleTheoryMatchingRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid, course := userID(headers), data.Int("course_id")
	if s.data.Profile(ctx, uid) == nil {
		return nil
	}
	fill := func(users []int64, count int) []any {
		out := make([]any, count)
		for i := range out {
			rival := int64(0)
			if i < len(users) {
				rival = users[i]
			}
			out[i] = s.rival(ctx, rival, course, uid)
		}
		return out
	}
	return jsonx.O(
		"status_code", "0",
		"server_status", 1,
		"rival_data", jsonx.O(
			"auto_match", fill(s.data.RandomProfiles(ctx, uid, 9), 9),
			"power_match", fill(s.data.PowerRivals(ctx, uid, course, data.Int("powerhouse_lv"), 3), 3),
		),
	)
}
