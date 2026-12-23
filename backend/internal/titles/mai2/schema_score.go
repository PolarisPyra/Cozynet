package mai2

import (
	"context"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// ScoreData is Mai2ScoreData (schema/score.py).
type ScoreData struct{ baseData }

func bestScoreTable(isDx bool) string {
	if isDx {
		return "mai2_score_best"
	}
	return "maimai_score_best"
}

func playlogTable(isDx bool) string {
	if isDx {
		return "mai2_playlog"
	}
	return "maimai_playlog"
}

// PutBestScore is put_best_score (adds user to scoreData).
func (s *ScoreData) PutBestScore(ctx context.Context, userID int64, scoreData *jsonx.Obj, isDx bool) (int64, bool) {
	scoreData.Set("user", userID)
	id, ok := s.upsert(ctx, bestScoreTable(isDx), scoreData, nil)
	if !ok {
		s.errorf("put_best_score:  Failed to insert best score! user_id %d is_dx %s", userID, jsonx.ToStr(isDx))
		return 0, false
	}
	return id, true
}

// GetBestScores is get_best_scores. songID nil = any song, levels nil = any
// level. With a limit or offset the paging applies to distinct musicIds
// (every chart of a song is returned together).
func (s *ScoreData) GetBestScores(ctx context.Context, userID int64, songID *int64, isDx bool, limit, offset *int64, levels []int64) []db.Row {
	t := bestScoreTable(isDx)
	var a sqlArgs
	cond := func(prefix string) string {
		c := prefix + `"user" = ` + a.add(userID)
		if songID != nil {
			c += " AND " + prefix + `"musicId" = ` + a.add(*songID)
		}
		if levels != nil {
			if len(levels) == 0 {
				c += " AND false"
			} else {
				ph := make([]string, len(levels))
				for i, l := range levels {
					ph[i] = a.add(l)
				}
				c += " AND " + prefix + `"level" IN (` + strings.Join(ph, ", ") + ")"
			}
		}
		return c
	}
	var sql string
	if limit == nil && offset == nil {
		sql = "SELECT * FROM " + t + " WHERE " + cond("") + ` ORDER BY "musicId", "level"`
	} else {
		sub := `SELECT DISTINCT "musicId" FROM ` + t + " WHERE " + cond("") + ` ORDER BY "musicId"`
		if limit != nil {
			sub += " LIMIT " + a.add(*limit)
		}
		if offset != nil {
			sub += " OFFSET " + a.add(*offset)
		}
		sql = "SELECT " + t + ".* FROM " + t + " JOIN (" + sub + ") AS anon_1 ON " + t + `."musicId" = anon_1."musicId" WHERE ` +
			cond(t+".") + " ORDER BY " + t + `."musicId", ` + t + `."level"`
	}
	return s.DB.All(ctx, sql, a.a...)
}

// GetBestScore is get_best_score. The Python referenced columns that do not
// exist (song_id, chart_id) and always raised; this answers None.
func (s *ScoreData) GetBestScore(ctx context.Context, userID, songID, chartID int64) db.Row {
	s.errorf("get_best_score: mai2_score_best has no song_id/chart_id columns")
	return nil
}

// PutPlaylog is put_playlog: a plain insert (adds user to playlogData).
func (s *ScoreData) PutPlaylog(ctx context.Context, userID int64, playlogData *jsonx.Obj, isDx bool) (int64, bool) {
	playlogData.Set("user", userID)
	id, ok := s.insert(ctx, playlogTable(isDx), playlogData)
	if !ok {
		s.errorf("put_playlog:  Failed to insert! user_id %d is_dx %s", userID, jsonx.ToStr(isDx))
		return 0, false
	}
	return id, true
}

// PutPlaylog2p is put_playlog_2p.
func (s *ScoreData) PutPlaylog2p(ctx context.Context, userID int64, playlog2pData *jsonx.Obj) (int64, bool) {
	playlog2pData.Set("user", userID)
	id, ok := s.upsert(ctx, "mai2_playlog_2p", playlog2pData, nil)
	if !ok {
		s.errorf("put_playlog_2p:  Failed to insert! user_id %d", userID)
		return 0, false
	}
	return id, true
}

// PutCourse is put_course.
func (s *ScoreData) PutCourse(ctx context.Context, userID int64, courseData *jsonx.Obj) (int64, bool) {
	courseData.Set("user", userID)
	id, ok := s.upsert(ctx, "mai2_score_course", courseData, nil)
	if !ok {
		s.errorf("put_course:  Failed to insert! user_id %d", userID)
		return 0, false
	}
	return id, true
}

// GetCourses is get_courses.
func (s *ScoreData) GetCourses(ctx context.Context, userID int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM mai2_score_course WHERE "user" = $1`, userID)
}

// GetPlaylogs is get_playlogs: LIMIT limit (when non-zero) OFFSET idx*limit
// (when idx is non-zero too).
func (s *ScoreData) GetPlaylogs(ctx context.Context, userID, idx, limit int64) []db.Row {
	var a sqlArgs
	sql := `SELECT * FROM mai2_playlog WHERE "user" = ` + a.add(userID)
	if limit != 0 {
		sql += " LIMIT " + a.add(limit)
		if idx != 0 {
			sql += " OFFSET " + a.add(idx*limit)
		}
	}
	return s.DB.All(ctx, sql, a.a...)
}

// GetUserPlaylogsCount is get_user_playlogs_count.
func (s *ScoreData) GetUserPlaylogsCount(ctx context.Context, aimeID int64) (int64, bool) {
	row, err := s.DB.QueryOne(ctx, `SELECT count(*) AS count_1 FROM mai2_playlog WHERE "user" = $1`, aimeID)
	if err != nil || row == nil {
		s.warnf("aime_id %d has no playlog ", aimeID)
		return 0, false
	}
	return row.Int("count_1"), true
}

// GetUserKaleidxscopeList is get_user_kaleidxscope_list.
func (s *ScoreData) GetUserKaleidxscopeList(ctx context.Context, userID int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM mai2_score_kaleidxscope WHERE "user" = $1`, userID)
}

// PutUserKaleidxscope is put_user_kaleidxscope.
func (s *ScoreData) PutUserKaleidxscope(ctx context.Context, userID int64, data *jsonx.Obj) (int64, bool) {
	data.Set("user", userID)
	id, ok := s.upsert(ctx, "mai2_score_kaleidxscope", data, nil)
	if !ok {
		s.errorf("put_user_kaleidxscope:  Failed to insert! user_id %d", userID)
		return 0, false
	}
	return id, true
}
