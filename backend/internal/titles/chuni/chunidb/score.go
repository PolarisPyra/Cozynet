package chunidb

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// GetCourses is get_courses. limit and offset nil are None; when either is
// given the rows are ordered by id.
func (s *ScoreData) GetCourses(ctx context.Context, aimeID int64, limit *int64, offset *int64) []db.Row {
	q := newQuery(`SELECT * FROM chuni_score_course WHERE "user" = $1`, aimeID)
	if limit != nil || offset != nil {
		q.add(` ORDER BY "id"`)
	}
	q.limitOffset(limit, offset)
	return all(ctx, s.DB, q)
}

// PutCourse is put_course (courseData modified in place: user set, fix_bools).
func (s *ScoreData) PutCourse(ctx context.Context, aimeID int64, courseData *jsonx.Obj) (int64, bool) {
	courseData.Set("user", aimeID)
	FixBools(courseData)
	return s.DB.Upsert(ctx, "chuni_score_course", courseData, nil)
}

// GetScores is get_scores. levels nil is None (all levels; an empty slice
// matches nothing). limit and offset nil are None; when either is given
// they page over distinct musicIds (ordered by musicId) and every chart of
// the selected songs is returned.
func (s *ScoreData) GetScores(ctx context.Context, aimeID int64, levels []int64, limit *int64, offset *int64) []db.Row {
	q := newQuery("")
	cond := `b."user" = ` + q.arg(aimeID)
	if levels != nil {
		cond += " AND " + q.in(`b."level"`, levels)
	}
	if limit == nil && offset == nil {
		q.add(`SELECT b.* FROM chuni_score_best b WHERE ` + cond + ` ORDER BY b."musicId" ASC, b."level" ASC`)
		return all(ctx, s.DB, q)
	}
	q.add(`SELECT b.* FROM chuni_score_best b JOIN (SELECT DISTINCT b."musicId" FROM chuni_score_best b WHERE ` + cond + ` ORDER BY b."musicId"`)
	q.limitOffset(limit, offset)
	q.add(`) sq ON b."musicId" = sq."musicId" WHERE ` + cond + ` ORDER BY b."musicId", b."level"`)
	return all(ctx, s.DB, q)
}

// PutScore is put_score (scoreData modified in place: user set, fix_bools).
func (s *ScoreData) PutScore(ctx context.Context, aimeID int64, scoreData *jsonx.Obj) (int64, bool) {
	scoreData.Set("user", aimeID)
	FixBools(scoreData)
	return s.DB.Upsert(ctx, "chuni_score_best", scoreData, nil)
}

// GetPlaylogs is get_playlogs.
func (s *ScoreData) GetPlaylogs(ctx context.Context, aimeID int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM chuni_score_playlog WHERE "user" = $1`, aimeID)
}

// GetPlaylogsLimited is get_playlogs_limited: page index of count playlogs,
// newest first.
func (s *ScoreData) GetPlaylogsLimited(ctx context.Context, aimeID int64, index int64, count int64) []db.Row {
	rows := s.DB.All(ctx, `SELECT * FROM chuni_score_playlog WHERE "user" = $1 ORDER BY "id" DESC LIMIT $2 OFFSET $3`, aimeID, count, index*count)
	if rows == nil {
		s.Log.Warnf(" aime_id %d has no playlog ", aimeID)
		return nil
	}
	return rows
}

// GetUserPlaylogsCount is get_user_playlogs_count; ok=false is None (SQL error).
func (s *ScoreData) GetUserPlaylogsCount(ctx context.Context, aimeID int64) (int64, bool) {
	rows := s.DB.All(ctx, `SELECT count(*) AS count FROM chuni_score_playlog WHERE "user" = $1`, aimeID)
	if len(rows) == 0 {
		s.Log.Warnf(" aime_id %d has no playlog ", aimeID)
		return 0, false
	}
	return jsonx.ToInt(rows[0].Get("count")), true
}

var playlogRomVersion = map[int64]string{
	10: "1.50.0",
	9:  "1.45.0",
	8:  "1.40.0",
	7:  "1.35.0",
	6:  "1.30.0",
	5:  "1.25.0",
	4:  "1.20.0",
	3:  "1.15.0",
	2:  "1.10.0",
	1:  "1.05.0",
	0:  "1.00.0",
}

// PutPlaylog is put_playlog (playlogData modified in place: user set,
// fix_bools, romVersion filled in from the game version when missing).
func (s *ScoreData) PutPlaylog(ctx context.Context, aimeID int64, playlogData *jsonx.Obj, version int64) (int64, bool) {
	playlogData.Set("user", aimeID)
	FixBools(playlogData)
	if !playlogData.Has("romVersion") {
		rv, ok := playlogRomVersion[version]
		if !ok {
			rv = "1.00.0"
		}
		playlogData.Set("romVersion", rv)
	}
	return s.DB.Insert(ctx, "chuni_score_playlog", playlogData)
}

var rankingRomVersion = map[int64]string{
	15: "2.20%",
	14: "2.15%",
	13: "2.10%",
	12: "2.05%",
	11: "2.00%",
	10: "1.50%",
	9:  "1.45%",
	8:  "1.40%",
	7:  "1.35%",
	6:  "1.30%",
	5:  "1.25%",
	4:  "1.20%",
	3:  "1.15%",
	2:  "1.10%",
	1:  "1.05%",
	0:  "1.00%",
}

// GetRankings is get_rankings: the 10 most played songs (non-WORLD'S END,
// romVersion matching the game version) as rows {"id": musicId,
// "point": play count}.
func (s *ScoreData) GetRankings(ctx context.Context, version int64) []db.Row {
	like, ok := rankingRomVersion[version]
	if !ok {
		like = "%"
	}
	return s.DB.All(ctx, `SELECT "musicId" AS id, count("musicId") AS point FROM chuni_score_playlog
		WHERE "level" != 4 AND "romVersion" LIKE $1 GROUP BY "musicId" ORDER BY count("musicId") DESC LIMIT 10`, like)
}
