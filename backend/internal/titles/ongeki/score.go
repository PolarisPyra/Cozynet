package ongeki

import (
	"context"
	"fmt"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

const (
	tScoreBest = "ongeki_score_best"
	tPlaylog   = "ongeki_score_playlog"
	tTechCount = "ongeki_score_tech_count"
)

// GetTechCount is get_tech_count.
func (s *ScoreData) GetTechCount(ctx context.Context, aimeID int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM ongeki_score_tech_count WHERE "user" = $1`, aimeID)
}

// PutTechCount is put_tech_count.
func (s *ScoreData) PutTechCount(ctx context.Context, aimeID int64, techCountData *jsonx.Obj) (int64, bool) {
	techCountData.Set("user", aimeID)
	id, ok := s.DB.Upsert(ctx, tTechCount, techCountData, techCountData)
	if !ok {
		s.Log.Warnf("put_tech_count: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetBestScores is get_best_scores. With limit or offset set, the page is
// taken over the distinct musicIds (ordered), and every chart of those
// songs is returned.
func (s *ScoreData) GetBestScores(ctx context.Context, aimeID int64, limit, offset *int64) []db.Row {
	if limit == nil && offset == nil {
		return s.DB.All(ctx, `SELECT * FROM ongeki_score_best WHERE "user" = $1 ORDER BY "musicId", level`, aimeID)
	}
	q := newQ(`SELECT ongeki_score_best.* FROM ongeki_score_best JOIN (SELECT DISTINCT "musicId" FROM ongeki_score_best WHERE "user" = $1 ORDER BY "musicId"`, aimeID)
	q.limitOffset(limit, offset)
	q.add(`) AS anon_1 ON ongeki_score_best."musicId" = anon_1."musicId" WHERE ongeki_score_best."user" = $1 ORDER BY ongeki_score_best."musicId", ongeki_score_best.level`)
	return q.all(ctx, s.DB)
}

// GetBestScore is get_best_score, which always returns [] in Python.
func (s *ScoreData) GetBestScore(ctx context.Context, aimeID, songID int64, chartID *int64) []db.Row {
	return []db.Row{}
}

// PutBestScore is put_best_score.
func (s *ScoreData) PutBestScore(ctx context.Context, aimeID int64, musicDetail *jsonx.Obj) (int64, bool) {
	musicDetail.Set("user", aimeID)
	id, ok := s.DB.Upsert(ctx, tScoreBest, musicDetail, musicDetail)
	if !ok {
		s.Log.Warnf("put_best_score: Failed to add score! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutPlaylog is put_playlog (version nil = None). Python built the values
// with values(**playlog_data, version=version), which raises a TypeError
// when the playlog itself has a version key; that panics here too.
func (s *ScoreData) PutPlaylog(ctx context.Context, aimeID int64, playlogData *jsonx.Obj, version *int64) (int64, bool) {
	playlogData.Set("user", aimeID)
	if playlogData.Has("version") {
		panic(fmt.Errorf("sqlalchemy.sql.dml.ValuesBase.values() got multiple values for keyword argument 'version'"))
	}
	vals := playlogData.Clone()
	if version != nil {
		vals.Set("version", *version)
	} else {
		vals.Set("version", nil)
	}
	id, ok := s.DB.Insert(ctx, tPlaylog, vals)
	if !ok {
		s.Log.Warnf("put_playlog: Failed to add playlog! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}
