package popn

import (
	"context"
	"fmt"
	"math/rand/v2"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// Data is PopnData: the core tables plus popn_profile, popn_playlog and
// popn_static_music, and the one cozynet table pop'n reads.
type Data struct {
	*store.Data
	b *store.BaseData
}

// NewData wires the pop'n tables onto the core data handle.
func NewData(base *store.Data) *Data { return &Data{Data: base, b: base.Base} }

func (d *Data) db() *db.DB { return d.b.DB }

func fill(n int, v int64) []int64 {
	out := make([]int64, n)
	for i := range out {
		out[i] = v
	}
	return out
}

// profileDefaults is schema/profile.py's _defaults.
func profileDefaults(name string, pref int64) *jsonx.Obj {
	teams := make([]any, 8)
	for i := range teams {
		teams[i] = jsonx.O("team_id", i, "ex_no", 0, "point", 0, "is_cleared", false)
	}
	return jsonx.O(
		"name", name,
		"pref", pref,
		"tutorial", 308,
		"area_id", 0,
		"use_navi", 0,
		"read_news", 0,
		"staff", 0,
		"item_type", 0,
		"item_id", 0,
		"is_conv", 0,
		"active_fr_num", 0,
		"total_play_cnt", 0,
		"today_play_cnt", 0,
		"consecutive_days", 0,
		"total_days", 0,
		"interval_day", 0,
		"my_best", fill(20, -1),
		"latest_music", fill(30, -1),
		"nice", fill(100, -1),
		"favorite_chara", fill(20, -1),
		"special_area", fill(8, -1),
		"chocolate_charalist", fill(5, -1),
		"chocolate_sp_chara", 0,
		"chocolate_pass_cnt", 0,
		"chocolate_hon_cnt", 0,
		"teacher_setting", fill(10, -1),
		"license_data", fill(20, -1),
		"welcom_pack", false,
		"ranking_node", 0,
		"chara_ranking_kind_id", 0,
		"navi_evolution_flg", 0,
		"ranking_news_last_no", 0,
		"power_point", 0,
		"player_point", 300,
		"power_point_list", fill(20, -1),
		"sp_riddles_id", 0,
		"mode", 0, "chara", -1, "music", -1, "sheet", 0,
		"category", -1, "sub_category", -1, "chara_category", -1,
		"ms_banner_disp", 0, "ms_down_info", 0, "ms_raise_type", 0,
		"banner_sort", 0, "disp_setting", 0, "h_vol", 0,
		"hiscore_disp", 0, "lane_type", 0, "brightness", 50,
		"key_beam", 0, "lane_line", 0, "course_id", 0, "course_folder", 0,
		"hispeed", 10, "popkun", 0, "hidden", false, "hidden_rate", -1,
		"sudden", false, "sudden_rate", -1, "randmir", 0, "gauge_type", 0,
		"ojama_0", 0, "ojama_1", 0, "forever_0", false, "forever_1", false,
		"full_setting", true, "judge", 1, "guide_se", 0, "guide_se_vol", 0,
		"lift", false, "lift_rate", -1, "judge_ad", 0, "roof", 0,
		"long_pop", false,
		"custom_valid", 0, "custom_lv_min", -1, "custom_lv_max", -1,
		"custom_medal_min", -1, "custom_medal_max", -1, "custom_friend_no", -1,
		"custom_score_flg", -1,
		"effect_left", 0, "effect_center", 0, "effect_right", 0,
		"hukidashi", 0, "comment_1", 0, "comment_2", 0,
		"relation", 1, "ep", 0,
		"netvs_record", fill(6, 0), "netvs_dialog", []string{"", "", "", "", "", ""},
		"ojama_condition", fill(74, 0), "set_ojama", fill(3, 0),
		"set_recommend", fill(3, 0), "netvs_play_cnt", 0,
		"stamp_id", 0, "stamp_cnt", 0,
		"event2021_point", 0, "event2021_step", 0,
		"event2021_quest_point", fill(8, 0), "event2021_step_nos", 0,
		"event2021_quest_point_nos", fill(13, 0),
		"event_p27_team_id", 0, "event_p27_first_play", true,
		"event_p27_select_battery_id", 0, "event_p27_elem_first_play", true,
		"event_p27_today_first_play", true, "event_p27_teams", teams,
		"popn_class", 0,
		"option_tuto", false,
		"sc_news_no", 0,
		"read_policy", 0,
		"language", 0,
		"customize", jsonx.O(
			"seal_0", 0, "seal_1", 0, "seal_2", 0, "seal_3", 0,
			"seal_4", 0, "seal_5", 0, "seal_6", 0, "seat", 0,
			"touch_th", 0, "lane_cover", 0, "stage_bk", 0, "highlight", 0,
		),
	)
}

// generateGPmID is _generate_g_pm_id: a random unused 12-digit public ID.
func (d *Data) generateGPmID(ctx context.Context) (string, error) {
	for range 100 {
		id := fmt.Sprintf("%012d", rand.Int64N(1_000_000_000_000))
		rows, err := d.db().Query(ctx, `SELECT id FROM popn_profile WHERE g_pm_id = $1`, id)
		if err != nil {
			return "", err
		}
		if len(rows) == 0 {
			return id, nil
		}
	}
	return "", fmt.Errorf("popn: no free g_pm_id")
}

// GetProfile is get_profile (nil when missing).
func (d *Data) GetProfile(ctx context.Context, user int64) db.Row {
	return d.db().One(ctx, `SELECT * FROM popn_profile WHERE "user" = $1`, user)
}

// EnsureGPmID is ensure_g_pm_id: replaces the IDs the old static
// implementation handed out.
func (d *Data) EnsureGPmID(ctx context.Context, user int64, row db.Row) db.Row {
	cur := rowStr(row, "g_pm_id")
	if len(cur) == 12 && cur != "123456789012" && cur != fmt.Sprintf("%012d", user) {
		return row
	}
	id, err := d.generateGPmID(ctx)
	if err != nil {
		d.Log.Errorf("%v", err)
		return row
	}
	if !d.db().Update(ctx, "popn_profile", jsonx.O("g_pm_id", id), `"user" = ?`, user) {
		return row
	}
	return d.GetProfile(ctx, user)
}

// CreateProfile is create_profile: a default profile, or on conflict only a
// new name and pref. Nil on failure.
func (d *Data) CreateProfile(ctx context.Context, user int64, name string, pref int64) db.Row {
	vals := profileDefaults(name, pref)
	vals.Set("user", user)
	id, err := d.generateGPmID(ctx)
	if err != nil {
		d.Log.Errorf("Failed to create Pop'n profile for user %d: %v", user, err)
		return nil
	}
	vals.Set("g_pm_id", id)
	if _, ok := d.db().Upsert(ctx, "popn_profile", vals, jsonx.O("name", name, "pref", pref)); !ok {
		d.Log.Errorf("Failed to create Pop'n profile for user %d", user)
		return nil
	}
	return d.GetProfile(ctx, user)
}

// UpdateProfile is update_profile: keys that are not columns are dropped.
func (d *Data) UpdateProfile(ctx context.Context, user int64, values *jsonx.Obj) bool {
	t := db.T("popn_profile")
	set := jsonx.New()
	values.Range(func(k string, v any) bool {
		if t.HasCol(k) {
			set.Set(k, v)
		}
		return true
	})
	if set.Len() == 0 {
		return true
	}
	return d.db().Update(ctx, "popn_profile", set, `"user" = ?`, user)
}

// PutPlaylog is put_playlog (unknown keys are dropped).
func (d *Data) PutPlaylog(ctx context.Context, user int64, values *jsonx.Obj) (int64, bool) {
	t := db.T("popn_playlog")
	vals := jsonx.New()
	values.Range(func(k string, v any) bool {
		if t.HasCol(k) {
			vals.Set(k, v)
		}
		return true
	})
	vals.Set("user_id", user)
	d.b.FixBools(vals)
	id, ok := d.db().Insert(ctx, "popn_playlog", vals)
	if !ok {
		d.Log.Errorf("Failed to insert Pop'n playlog for user %d", user)
	}
	return id, ok
}

// GetScores is get_scores: the latest play of each (music_num, sheet_num),
// in order of first play, with "cnt" the number of plays.
func (d *Data) GetScores(ctx context.Context, user int64) []db.Row {
	rows := d.db().All(ctx, `SELECT * FROM popn_playlog WHERE user_id = $1 ORDER BY id`, user)
	type key struct{ m, s int64 }
	var order []key
	latest := map[key]db.Row{}
	counts := map[key]int64{}
	for _, r := range rows {
		if r.IsNil("music_num") || r.IsNil("sheet_num") {
			continue
		}
		k := key{r.Int("music_num"), r.Int("sheet_num")}
		if _, seen := latest[k]; !seen {
			order = append(order, k)
		}
		counts[k]++
		latest[k] = r
	}
	out := make([]db.Row, 0, len(order))
	for _, k := range order {
		r := latest[k].Clone()
		r.Set("cnt", counts[k])
		out = append(out, r)
	}
	return out
}

func intColumn(rows []db.Row, col string) []int64 {
	out := make([]int64, 0, len(rows))
	for _, r := range rows {
		out = append(out, r.Int(col))
	}
	return out
}

// GetPopularMusic is get_popular_music: the most played songs of version.
func (d *Data) GetPopularMusic(ctx context.Context, version int, limit int) []int64 {
	return intColumn(d.db().All(ctx, `SELECT music_num, count(*) AS play_count FROM popn_playlog
		WHERE music_num IS NOT NULL AND music_num IN (SELECT "songId" FROM popn_static_music WHERE version = $1)
		GROUP BY music_num ORDER BY count(*) DESC, music_num ASC LIMIT $2`, version, limit), "music_num")
}

// GetPopularChara is get_popular_chara.
func (d *Data) GetPopularChara(ctx context.Context, limit int) []int64 {
	return intColumn(d.db().All(ctx, `SELECT chara_num, count(*) AS play_count FROM popn_playlog
		WHERE chara_num IS NOT NULL AND chara_num >= 0
		GROUP BY chara_num ORDER BY count(*) DESC, chara_num ASC LIMIT $1`, limit), "chara_num")
}

// PutMusic is put_music (an upsert on version, songId, chartId).
func (d *Data) PutMusic(ctx context.Context, version, songID, chartID int64, title, artist, genre, category string, difficulty int64, isLicense bool) (int64, bool) {
	upd := jsonx.O("title", title, "artist", artist, "genre", genre, "category", category,
		"difficulty", difficulty, "isLicense", isLicense)
	vals := jsonx.O("version", version, "songId", songID, "chartId", chartID).Update(upd.Clone())
	return d.db().Upsert(ctx, "popn_static_music", vals, upd)
}

// GetMusic is get_music: every chart of version (of songID when not nil).
// ok is false when the query failed (Python's None).
func (d *Data) GetMusic(ctx context.Context, version int, songID *int64) ([]db.Row, bool) {
	var rows []db.Row
	var err error
	if songID == nil {
		rows, err = d.db().Query(ctx, `SELECT * FROM popn_static_music WHERE version = $1`, version)
	} else {
		rows, err = d.db().Query(ctx, `SELECT * FROM popn_static_music WHERE version = $1 AND "songId" = $2`, version, *songID)
	}
	if err != nil {
		d.Log.Errorf("popn_static_music: %v", err)
		return nil, false
	}
	return rows, true
}

// GetLicenseMusic is get_license_music: the sorted distinct songIds of the
// version's licensed charts.
func (d *Data) GetLicenseMusic(ctx context.Context, version int) []int64 {
	return intColumn(d.db().All(ctx, `SELECT DISTINCT "songId" FROM popn_static_music
		WHERE version = $1 AND "isLicense" IS TRUE AND "songId" IS NOT NULL ORDER BY "songId"`, version), "songId")
}

// GetMusicChart is get_music_chart.
func (d *Data) GetMusicChart(ctx context.Context, version int, songID, chartID int64) db.Row {
	return d.db().One(ctx, `SELECT * FROM popn_static_music WHERE version = $1 AND "songId" = $2 AND "chartId" = $3`, version, songID, chartID)
}

// GetOption is cozynet get_option: the user's option value, nil when unset.
func (d *Data) GetOption(ctx context.Context, user int64, key string) *string {
	row := d.db().One(ctx, `SELECT value FROM cozynet_user_option WHERE "user" = $1 AND "key" = $2 LIMIT 1`, user, key)
	if row == nil || row.IsNil("value") {
		return nil
	}
	v := jsonx.ToStr(row.Get("value"))
	return &v
}

// rowStr is a string column with NULL or a missing row as "".
func rowStr(r db.Row, k string) string {
	if r == nil || r.IsNil(k) {
		return ""
	}
	return r.Str(k)
}
