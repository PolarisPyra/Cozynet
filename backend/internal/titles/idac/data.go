package idac

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// Data is IDACData for one version: the queries of schema/profile.py and
// schema/item.py. Tables with a version column only see that version.
type Data struct {
	*store.Data
	ver int
}

// str is o[key] as text, "" when it is missing or null (Obj.Str says "None",
// like Python).
func str(o *jsonx.Obj, key string) string {
	if o.Get(key) == nil {
		return ""
	}
	return o.Str(key)
}

// keep copies the fields of vals that are game data columns of the table.
// Row identity never comes from the client.
func keep(table string, vals *jsonx.Obj) *jsonx.Obj {
	t := db.T(table)
	out := jsonx.New()
	vals.Range(func(k string, v any) bool {
		if k != "id" && k != "user" && k != "version" && t.HasCol(k) {
			out.Set(k, v)
		}
		return true
	})
	return out
}

// Put inserts or updates a user's row with the fields given in vals.
func (d *Data) Put(ctx context.Context, table string, uid int64, vals *jsonx.Obj) bool {
	row := jsonx.O("user", uid)
	if db.T(table).HasCol("version") {
		row.Set("version", d.ver)
	}
	row.Update(keep(table, vals))
	for _, k := range db.T(table).Uniques[0] {
		if row.Get(k) == nil { // without its key the row could never be found again
			d.DB.Log.Warnf("%s: no %s for user %d, not saved", table, k, uid)
			return false
		}
	}
	_, ok := d.DB.Upsert(ctx, table, row, nil)
	return ok
}

// UpdateProfile saves the profile fields in vals. It never creates a profile.
func (d *Data) UpdateProfile(ctx context.Context, uid int64, vals *jsonx.Obj) {
	if set := keep("idac_profile", vals); set.Len() > 0 {
		d.DB.Update(ctx, "idac_profile", set, `"user" = ? AND "version" = ?`, uid, d.ver)
	}
}

// SetPickup sets the place of a car among the favorites.
func (d *Data) SetPickup(ctx context.Context, uid, styleCarID, seq int64) {
	d.DB.Run(ctx, `UPDATE idac_user_car SET pickup_seq = $4 WHERE "user" = $1 AND "version" = $2 AND style_car_id = $3`, uid, d.ver, styleCarID, seq)
}

// CarCounts returns how many cars a user has and how many are fully tuned.
func (d *Data) CarCounts(ctx context.Context, uid int64) (have, tuned int64) {
	r := d.DB.One(ctx, `SELECT count(*) AS have, count(*) FILTER (WHERE tune_level >= $3) AS tuned
		FROM idac_user_car WHERE "user" = $1 AND "version" = $2`, uid, d.ver, fullTuneLevel)
	return r.Int("have"), r.Int("tuned")
}

// AddRun counts a run on a course and saves the course proficiency.
func (d *Data) AddRun(ctx context.Context, uid, courseID, exp int64) {
	d.DB.Run(ctx, `INSERT INTO idac_user_course ("user", course_id, run_counts, skill_level_exp) VALUES ($1, $2, 1, $3)
		ON CONFLICT ("user", course_id) DO UPDATE SET run_counts = COALESCE(idac_user_course.run_counts, 0) + 1,
		skill_level_exp = EXCLUDED.skill_level_exp`, uid, courseID, exp)
}

// PutAll is Put for each entry of a list.
func (d *Data) PutAll(ctx context.Context, table string, uid int64, vals []*jsonx.Obj) {
	for _, v := range vals {
		d.Put(ctx, table, uid, v)
	}
}

// Rows returns a user's rows whose columns equal the key, value pairs in kv.
func (d *Data) Rows(ctx context.Context, table string, uid int64, kv ...any) []db.Row {
	sql, args := d.query(table, uid, kv)
	return d.DB.All(ctx, sql, args...)
}

// Row is the first of Rows, nil when there is none.
func (d *Data) Row(ctx context.Context, table string, uid int64, kv ...any) db.Row {
	sql, args := d.query(table, uid, kv)
	return d.DB.One(ctx, sql+" LIMIT 1", args...)
}

func (d *Data) query(table string, uid int64, kv []any) (string, []any) {
	var b strings.Builder
	args := []any{uid}
	fmt.Fprintf(&b, `SELECT * FROM %s WHERE "user" = $1`, db.Q(table))
	add := func(col string, v any) {
		args = append(args, v)
		fmt.Fprintf(&b, " AND %s = $%d", db.Q(col), len(args))
	}
	if db.T(table).HasCol("version") {
		add("version", d.ver)
	}
	for i := 0; i+1 < len(kv); i += 2 {
		add(kv[i].(string), kv[i+1])
	}
	b.WriteString(" ORDER BY id")
	return b.String(), args
}

// Profile is get_profile.
func (d *Data) Profile(ctx context.Context, uid int64) db.Row {
	return d.Row(ctx, "idac_profile", uid)
}

// Car is get_car.
func (d *Data) Car(ctx context.Context, uid, styleCarID int64) db.Row {
	return d.Row(ctx, "idac_user_car", uid, "style_car_id", styleCarID)
}

// PickupCars is get_cars(only_pickup=True).
func (d *Data) PickupCars(ctx context.Context, uid int64) []db.Row {
	return d.DB.All(ctx, `SELECT * FROM idac_user_car WHERE "user" = $1 AND "version" = $2 AND pickup_seq <> 0 ORDER BY pickup_seq, id`, uid, d.ver)
}

// RandomCar is get_random_user_car, or get_random_car when uid is 0.
func (d *Data) RandomCar(ctx context.Context, uid int64) db.Row {
	return d.DB.One(ctx, `SELECT * FROM idac_user_car WHERE ($1::bigint = 0 OR "user" = $1) AND "version" = $2 ORDER BY random() LIMIT 1`, uid, d.ver)
}

// CarUsed adds one play to the car's counters and saves its mileage. Rental
// cars have no row and are left alone.
func (d *Data) CarUsed(ctx context.Context, uid, styleCarID int64, mileage any, counters ...string) {
	set := make([]string, 0, len(counters)+1)
	for _, c := range counters {
		set = append(set, fmt.Sprintf("%[1]s = COALESCE(%[1]s, 0) + 1", db.Q(c)))
	}
	args := []any{uid, d.ver, styleCarID}
	if mileage != nil {
		set = append(set, "car_mileage = $4")
		args = append(args, jsonx.ToInt(mileage))
	}
	d.DB.Run(ctx, `UPDATE idac_user_car SET `+strings.Join(set, ", ")+` WHERE "user" = $1 AND "version" = $2 AND style_car_id = $3`, args...)
}

// UseTicket takes n of a ticket and never goes below zero.
func (d *Data) UseTicket(ctx context.Context, uid, ticketID, n int64) {
	d.DB.Run(ctx, `UPDATE idac_user_ticket SET ticket_cnt = GREATEST(ticket_cnt - $3, 0) WHERE "user" = $1 AND ticket_id = $2`, uid, ticketID, max(n, 0))
}

// AddPlay counts a play on the profile and saves the fields sent with it.
func (d *Data) AddPlay(ctx context.Context, uid int64, vals *jsonx.Obj) {
	vals.Set("last_play_date", time.Now())
	d.DB.Run(ctx, `UPDATE idac_profile SET total_play = COALESCE(total_play, 0) + 1 WHERE "user" = $1 AND "version" = $2`, uid, d.ver)
	d.DB.Update(ctx, "idac_profile", vals, `"user" = ? AND "version" = ?`, uid, d.ver)
}

// RandomProfiles is get_different_random_profiles, as user ids.
func (d *Data) RandomProfiles(ctx context.Context, uid int64, count int) []int64 {
	return users(d.DB.All(ctx, `SELECT "user" FROM idac_profile WHERE "user" <> $1 AND "version" = $2 ORDER BY random() LIMIT $3`, uid, d.ver, count))
}

// PowerRivals is get_theory_course_by_powerhouse_lv, as user ids. The course
// table has no version, so the profile decides who can appear.
func (d *Data) PowerRivals(ctx context.Context, uid, courseID, lv int64, count int) []int64 {
	return users(d.DB.All(ctx, `SELECT c."user" FROM idac_user_theory_course c
		JOIN idac_profile p ON p."user" = c."user" AND p."version" = $4
		WHERE c."user" <> $1 AND c.course_id = $2 AND c.powerhouse_lv = $3 ORDER BY random() LIMIT $5`, uid, courseID, lv, d.ver, count))
}

func users(rows []db.Row) []int64 {
	out := make([]int64, len(rows))
	for i, r := range rows {
		out[i] = r.Int("user")
	}
	return out
}

// Challenges is get_best_challenges_by_vs_type: the hardest difficulty played
// per opponent. Story type 4 is special mode, 3 the Bunta challenge.
func (d *Data) Challenges(ctx context.Context, uid, storyType int64) []db.Row {
	return d.DB.All(ctx, `SELECT DISTINCT ON (vs_type) story_type, vs_type, cleared_difficulty AS max_clear_lv,
		play_difficulty AS last_play_lv, course_id AS last_play_course_id, play_count
		FROM idac_user_challenge WHERE "user" = $1 AND story_type = $2
		ORDER BY vs_type, play_difficulty DESC`, uid, storyType)
}

// TimeTrialCourses is get_time_trial_courses.
func (d *Data) TimeTrialCourses(ctx context.Context) []int64 {
	var out []int64
	for _, r := range d.DB.All(ctx, `SELECT DISTINCT course_id FROM idac_user_time_trial WHERE "version" = $1 ORDER BY course_id`, d.ver) {
		out = append(out, r.Int("course_id"))
	}
	return out
}

// BestCourses is get_time_trial_user_best_courses: the user's best time on
// each course.
func (d *Data) BestCourses(ctx context.Context, ver int, uid int64) []db.Row {
	return d.DB.All(ctx, `SELECT DISTINCT ON (course_id) * FROM idac_user_time_trial
		WHERE "version" = $1 AND "user" = $2 ORDER BY course_id, goal_time, id`, ver, uid)
}

// BestCars is get_time_trial_best_cars_by_course: the best time of each car,
// of one user or (uid 0) of everyone.
func (d *Data) BestCars(ctx context.Context, courseID, uid int64) []db.Row {
	return d.DB.All(ctx, `SELECT * FROM (SELECT DISTINCT ON (style_car_id) * FROM idac_user_time_trial
		WHERE "version" = $1 AND course_id = $2 AND ($3::bigint = 0 OR "user" = $3)
		ORDER BY style_car_id, goal_time, id) t ORDER BY goal_time, id`, d.ver, courseID, uid)
}

// Ranking is get_time_trial_ranking_by_course: each user's best time, top ten.
func (d *Data) Ranking(ctx context.Context, courseID int64) []db.Row {
	return d.DB.All(ctx, `SELECT * FROM (SELECT DISTINCT ON ("user") * FROM idac_user_time_trial
		WHERE "version" = $1 AND course_id = $2 ORDER BY "user", goal_time, id) t ORDER BY goal_time, id LIMIT 10`, d.ver, courseID)
}

// Rank is the place a time takes on a course, with one car or (0) with any.
func (d *Data) Rank(ctx context.Context, ver int, courseID, styleCarID, goalTime int64) int64 {
	return 1 + jsonx.ToInt(d.DB.Scalar(ctx, `SELECT count(DISTINCT "user") FROM idac_user_time_trial
		WHERE "version" = $1 AND course_id = $2 AND ($3::bigint = 0 OR style_car_id = $3) AND goal_time < $4`, ver, courseID, styleCarID, goalTime))
}

// TimeRelease returns the imported time release data of the highest version
// up to ver (341 = 3.41), nil when none was imported.
func (d *Data) TimeRelease(ctx context.Context, ver int, cols string) db.Row {
	return d.DB.One(ctx, `SELECT `+cols+` FROM idac_static_data WHERE kind = 'timerelease' AND "version" <= $1 ORDER BY "version" DESC LIMIT 1`, ver)
}
