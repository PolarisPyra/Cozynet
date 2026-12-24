package ongeki

import (
	"context"
	"fmt"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

const (
	tProfile       = "ongeki_profile_data"
	tOption        = "ongeki_profile_option"
	tActivity      = "ongeki_profile_activity"
	tRecentRating  = "ongeki_profile_recent_rating"
	tRatingLog     = "ongeki_profile_rating_log"
	tTrainingRoom  = "ongeki_profile_training_room"
	tKop           = "ongeki_profile_kop"
	tRival         = "ongeki_profile_rival"
	tProfileRating = "ongeki_profile_rating"
)

// GetProfileName is get_profile_name (nil = None).
func (p *ProfileData) GetProfileName(ctx context.Context, aimeID, version int64) *string {
	row := p.DB.One(ctx, `SELECT "userName" FROM ongeki_profile_data WHERE "user" = $1 AND version <= $2 ORDER BY version DESC`, aimeID, version)
	if row == nil || row.Get("userName") == nil {
		return nil
	}
	s := jsonx.ToStr(row.Get("userName"))
	return &s
}

// GetProfilePreview is get_profile_preview: the profile joined with its
// options (columns of both tables; option values win on the shared names
// id and user).
func (p *ProfileData) GetProfilePreview(ctx context.Context, aimeID, version int64) db.Row {
	return p.DB.One(ctx, `SELECT p.*, o.* FROM ongeki_profile_data p JOIN ongeki_profile_option o ON p."user" = o."user" WHERE p."user" = $1 AND p.version <= $2 ORDER BY p.version DESC`, aimeID, version)
}

// GetProfileData is get_profile_data.
func (p *ProfileData) GetProfileData(ctx context.Context, aimeID, version int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM ongeki_profile_data WHERE "user" = $1 AND version <= $2 ORDER BY version DESC`, aimeID, version)
}

// GetProfileOptions is get_profile_options.
func (p *ProfileData) GetProfileOptions(ctx context.Context, aimeID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM ongeki_profile_option WHERE "user" = $1`, aimeID)
}

// GetProfileRecentRating is get_profile_recent_rating (a single row, as in
// Python despite its annotation).
func (p *ProfileData) GetProfileRecentRating(ctx context.Context, aimeID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM ongeki_profile_recent_rating WHERE "user" = $1`, aimeID)
}

// GetProfileRatingLog is get_profile_rating_log.
func (p *ProfileData) GetProfileRatingLog(ctx context.Context, aimeID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM ongeki_profile_rating_log WHERE "user" = $1`, aimeID)
}

// GetProfileActivity is get_profile_activity; kind nil = None (any kind).
func (p *ProfileData) GetProfileActivity(ctx context.Context, aimeID int64, kind *int64) []db.Row {
	q := newQ(`SELECT * FROM ongeki_profile_activity WHERE "user" = $1`, aimeID)
	if kind != nil {
		q.add(` AND kind = ` + q.arg(*kind))
	}
	return q.all(ctx, p.DB)
}

// GetKop is get_kop.
func (p *ProfileData) GetKop(ctx context.Context, aimeID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM ongeki_profile_kop WHERE "user" = $1`, aimeID)
}

// GetRivals is get_rivals: rows of rivalUserId only.
func (p *ProfileData) GetRivals(ctx context.Context, aimeID int64) []db.Row {
	return p.DB.All(ctx, `SELECT "rivalUserId" FROM ongeki_profile_rival WHERE "user" = $1`, aimeID)
}

// PutProfileData is put_profile_data. It sets user and version on data and
// pops accessCode; like Python's data.pop("accessCode") it panics (KeyError)
// when accessCode is missing.
func (p *ProfileData) PutProfileData(ctx context.Context, aimeID, version int64, data *jsonx.Obj) (int64, bool) {
	data.Set("user", aimeID)
	data.Set("version", version)
	mustPop(data, "accessCode")
	id, ok := p.DB.Upsert(ctx, tProfile, data, data)
	if !ok {
		p.Log.Warnf("put_profile_data: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutProfileOptions is put_profile_options.
func (p *ProfileData) PutProfileOptions(ctx context.Context, aimeID int64, optionsData *jsonx.Obj) (int64, bool) {
	optionsData.Set("user", aimeID)
	id, ok := p.DB.Upsert(ctx, tOption, optionsData, optionsData)
	if !ok {
		p.Log.Warnf("put_profile_options: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutProfileRecentRating is put_profile_recent_rating.
func (p *ProfileData) PutProfileRecentRating(ctx context.Context, aimeID int64, recentRatingData any) (int64, bool) {
	id, ok := p.DB.Upsert(ctx, tRecentRating,
		jsonx.O("user", aimeID, "recentRating", recentRatingData),
		jsonx.O("recentRating", recentRatingData))
	if !ok {
		p.Log.Warnf("put_profile_recent_rating: failed to update recent rating! aime_id %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutProfileBpList is put_profile_bp_list, which does nothing in Python.
func (p *ProfileData) PutProfileBpList(ctx context.Context, aimeID int64, bpBaseList []*jsonx.Obj) (int64, bool) {
	return 0, false
}

// PutProfileRatingLog is put_profile_rating_log. The values are passed
// through as received. newHighestRating is nil for games before Re:Fresh,
// which do not send it (ARTEMiS does not save it).
func (p *ProfileData) PutProfileRatingLog(ctx context.Context, aimeID int64, dataVersion, highestRating, newHighestRating any) (int64, bool) {
	ratings := jsonx.O("highestRating", highestRating)
	if newHighestRating != nil {
		ratings.Set("newHighestRating", newHighestRating)
	}
	id, ok := p.DB.Upsert(ctx, tRatingLog, withKV(ratings, "user", aimeID, "dataVersion", dataVersion), ratings)
	if !ok {
		p.Log.Warnf("put_profile_rating_log: failed to update rating log! aime_id %d data_version %s highest_rating %s", aimeID, jsonx.ToStr(dataVersion), jsonx.ToStr(highestRating))
		return 0, false
	}
	return id, true
}

// PutProfileActivity is put_profile_activity. The values are passed through
// as received from the game.
func (p *ProfileData) PutProfileActivity(ctx context.Context, aimeID int64, kind, activityID, sortNum, p1, p2, p3, p4 any) (int64, bool) {
	id, ok := p.DB.Upsert(ctx, tActivity,
		jsonx.O("user", aimeID, "kind", kind, "activityId", activityID, "sortNumber", sortNum,
			"param1", p1, "param2", p2, "param3", p3, "param4", p4),
		jsonx.O("sortNumber", sortNum, "param1", p1, "param2", p2, "param3", p3, "param4", p4))
	if !ok {
		p.Log.Warnf("put_profile_activity: failed to put activity! aime_id %d kind %s activity_id %s", aimeID, jsonx.ToStr(kind), jsonx.ToStr(activityID))
		return 0, false
	}
	return id, true
}

// PutProfileRegion is put_profile_region. The Python statement inserts
// into the activity table with columns it does not have (region,
// playCount, created), so it always failed; this keeps that outcome
// without touching the database.
func (p *ProfileData) PutProfileRegion(ctx context.Context, aimeID, region int64, date string) (int64, bool) {
	p.Log.Warnf("put_profile_region: failed to update! aime_id %d region %d", aimeID, region)
	return 0, false
}

// PutTrainingRoom is put_training_room (its warning text is the Python one).
func (p *ProfileData) PutTrainingRoom(ctx context.Context, aimeID int64, roomDetail *jsonx.Obj) (int64, bool) {
	roomDetail.Set("user", aimeID)
	id, ok := p.DB.Upsert(ctx, tTrainingRoom, roomDetail, roomDetail)
	if !ok {
		p.Log.Warnf("put_best_score: Failed to add score! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutKop is put_kop.
func (p *ProfileData) PutKop(ctx context.Context, aimeID int64, kopData *jsonx.Obj) (int64, bool) {
	kopData.Set("user", aimeID)
	id, ok := p.DB.Upsert(ctx, tKop, kopData, kopData)
	if !ok {
		p.Log.Warnf("put_kop: Failed to add score! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutRival is put_rival.
func (p *ProfileData) PutRival(ctx context.Context, aimeID, rivalID int64) (int64, bool) {
	id, ok := p.DB.Upsert(ctx, tRival,
		jsonx.O("user", aimeID, "rivalUserId", rivalID),
		jsonx.O("rivalUserId", rivalID))
	if !ok {
		p.Log.Warnf("put_rival: failed to update! aime_id: %d, rival_id: %d", aimeID, rivalID)
		return 0, false
	}
	return id, true
}

// DeleteRival is delete_rival: the deleted row count, or (0, false) = None.
func (p *ProfileData) DeleteRival(ctx context.Context, aimeID, rivalID int64) (int64, bool) {
	n, ok := p.DB.RunCount(ctx, `DELETE FROM ongeki_profile_rival WHERE "user" = $1 AND "rivalUserId" = $2`, aimeID, rivalID)
	if !ok {
		p.Log.Errorf("delete_rival: failed to delete! aime_id: %d, rival_id: %d", aimeID, rivalID)
		return 0, false
	}
	return n, true
}

// PutProfileRating is put_profile_rating: one multi-row INSERT of
// {user, version, type, index: i, **x} for every entry, updating every
// column but id on conflict (MySQL's col = VALUES(col), so columns an entry
// lacks become NULL). An empty list fails like the empty Python INSERT.
func (p *ProfileData) PutProfileRating(ctx context.Context, aimeID, version int64, ratingType string, ratingData []*jsonx.Obj) (int64, bool) {
	fail := func() (int64, bool) {
		p.Log.Warnf("put_profile_rating_%s: Could not insert rating entries, aime_id: %d", ratingType, aimeID)
		return 0, false
	}
	if len(ratingData) == 0 {
		return fail()
	}
	t := db.T(tProfileRating)
	var cols []string
	for _, c := range t.Columns {
		if c.Name != "id" {
			cols = append(cols, c.Name)
		}
	}
	var args []any
	var tuples []string
	for i, x := range ratingData {
		row := withKV(x, "user", aimeID, "version", version, "type", ratingType, "index", i)
		vals := make([]any, len(cols))
		for j, c := range cols {
			vals[j] = row.Get(c)
		}
		cv, err := coerceArgs(tProfileRating, cols, vals)
		if err != nil {
			p.Log.Errorf("%s insert failed: %v", tProfileRating, err)
			return fail()
		}
		ph := make([]string, len(cols))
		for j := range cols {
			args = append(args, cv[j])
			ph[j] = fmt.Sprintf("$%d", len(args))
		}
		tuples = append(tuples, "("+strings.Join(ph, ", ")+")")
	}
	qc := make([]string, len(cols))
	sets := make([]string, len(cols))
	for j, c := range cols {
		qc[j] = db.Q(c)
		sets[j] = db.Q(c) + " = EXCLUDED." + db.Q(c)
	}
	sql := "INSERT INTO ongeki_profile_rating (" + strings.Join(qc, ", ") + ") VALUES " + strings.Join(tuples, ", ") +
		` ON CONFLICT ("user", version, type, index) DO UPDATE SET ` + strings.Join(sets, ", ") + ` RETURNING id`
	rows, err := p.DB.Query(ctx, sql, args...)
	if err != nil {
		p.Log.Errorf("%s insert failed: %v", tProfileRating, err)
		return fail()
	}
	if len(rows) == 0 {
		return 0, true
	}
	return jsonx.ToInt(rows[0].Get("id")), true
}

// mustPop is Python's dict.pop(key) without a default: it panics with a
// KeyError-like message when the key is missing.
func mustPop(o *jsonx.Obj, key string) any {
	if o == nil || !o.Has(key) {
		panic(keyError(key))
	}
	return o.Del(key)
}

// mustGet is Python's d[key]: it panics with a KeyError when missing.
func mustGet(o *jsonx.Obj, key string) any {
	if o == nil {
		panic(fmt.Errorf("'NoneType' object is not subscriptable"))
	}
	v, ok := o.Lookup(key)
	if !ok {
		panic(keyError(key))
	}
	return v
}

type keyError string

func (k keyError) Error() string { return "'" + string(k) + "'" }
