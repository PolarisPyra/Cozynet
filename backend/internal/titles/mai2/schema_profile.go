package mai2

import (
	"context"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// ProfileData is Mai2ProfileData (schema/profile.py).
type ProfileData struct{ baseData }

func detailTable(isDx bool) string {
	if isDx {
		return "mai2_profile_detail"
	}
	return "maimai_profile_detail"
}

func optionTable(isDx bool) string {
	if isDx {
		return "mai2_profile_option"
	}
	return "maimai_profile_option"
}

// latest selects the first row of table for user with verCol <= version,
// ordered by "version" DESC.
func (p *ProfileData) latest(ctx context.Context, table, verCol string, userID, version int64) db.Row {
	return p.DB.One(ctx, "SELECT * FROM "+table+` WHERE "user" = $1 AND `+db.Q(verCol)+` <= $2 ORDER BY "version" DESC LIMIT 1`, userID, version)
}

// GetAllProfileVersions is get_all_profile_versions.
func (p *ProfileData) GetAllProfileVersions(ctx context.Context, userID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM mai2_profile_detail WHERE "user" = $1`, userID)
}

// PutProfileDetail is put_profile_detail. Like Python it adds user and
// version to detailData.
func (p *ProfileData) PutProfileDetail(ctx context.Context, userID, version int64, detailData *jsonx.Obj, isDx bool) (int64, bool) {
	detailData.Set("user", userID)
	detailData.Set("version", version)
	id, ok := p.upsert(ctx, detailTable(isDx), detailData, nil)
	if !ok {
		p.warnf("put_profile: Failed to create profile! user_id %d is_dx %s", userID, jsonx.ToStr(isDx))
		return 0, false
	}
	return id, true
}

// GetProfileDetail is get_profile_detail: the newest profile with version <= version.
func (p *ProfileData) GetProfileDetail(ctx context.Context, userID, version int64, isDx bool) db.Row {
	return p.latest(ctx, detailTable(isDx), "version", userID, version)
}

// PutProfileGhost is put_profile_ghost (sets user and version_int).
func (p *ProfileData) PutProfileGhost(ctx context.Context, userID, version int64, ghostData *jsonx.Obj) (int64, bool) {
	ghostData.Set("user", userID)
	ghostData.Set("version_int", version)
	id, ok := p.upsert(ctx, "mai2_profile_ghost", ghostData, nil)
	if !ok {
		p.warnf("put_profile_ghost: failed to update! %d", userID)
		return 0, false
	}
	return id, true
}

// GetProfileGhost is get_profile_ghost (version_int <= version, ordered by
// the ghost's own version column like the Python).
func (p *ProfileData) GetProfileGhost(ctx context.Context, userID, version int64) db.Row {
	return p.latest(ctx, "mai2_profile_ghost", "version_int", userID, version)
}

// PutProfileExtend is put_profile_extend.
func (p *ProfileData) PutProfileExtend(ctx context.Context, userID, version int64, extendData *jsonx.Obj) (int64, bool) {
	extendData.Set("user", userID)
	extendData.Set("version", version)
	id, ok := p.upsert(ctx, "mai2_profile_extend", extendData, nil)
	if !ok {
		p.warnf("put_profile_extend: failed to update! %d", userID)
		return 0, false
	}
	return id, true
}

// GetProfileExtend is get_profile_extend.
func (p *ProfileData) GetProfileExtend(ctx context.Context, userID, version int64) db.Row {
	return p.latest(ctx, "mai2_profile_extend", "version", userID, version)
}

// PutProfileOption is put_profile_option.
func (p *ProfileData) PutProfileOption(ctx context.Context, userID, version int64, optionData *jsonx.Obj, isDx bool) (int64, bool) {
	optionData.Set("user", userID)
	optionData.Set("version", version)
	id, ok := p.upsert(ctx, optionTable(isDx), optionData, nil)
	if !ok {
		p.warnf("put_profile_option: failed to update! %d is_dx %s", userID, jsonx.ToStr(isDx))
		return 0, false
	}
	return id, true
}

// GetProfileOption is get_profile_option.
func (p *ProfileData) GetProfileOption(ctx context.Context, userID, version int64, isDx bool) db.Row {
	return p.latest(ctx, optionTable(isDx), "version", userID, version)
}

// PutProfileRating is put_profile_rating.
func (p *ProfileData) PutProfileRating(ctx context.Context, userID, version int64, ratingData *jsonx.Obj) (int64, bool) {
	ratingData.Set("user", userID)
	ratingData.Set("version", version)
	id, ok := p.upsert(ctx, "mai2_profile_rating", ratingData, nil)
	if !ok {
		p.warnf("put_profile_rating: failed to update! %d", userID)
		return 0, false
	}
	return id, true
}

// GetProfileRating is get_profile_rating.
func (p *ProfileData) GetProfileRating(ctx context.Context, userID, version int64) db.Row {
	return p.latest(ctx, "mai2_profile_rating", "version", userID, version)
}

// PutProfileRegion is put_profile_region: insert, or playCount + 1 on a duplicate.
func (p *ProfileData) PutProfileRegion(ctx context.Context, userID int64, regionID any) (int64, bool) {
	created := jsonx.Strftime(time.Now(), DateTimeFormat)
	row, err := p.DB.QueryOne(ctx, `INSERT INTO mai2_profile_region ("user", "regionId", "created") VALUES ($1, $2, $3)
		ON CONFLICT ("user", "regionId") DO UPDATE SET "playCount" = mai2_profile_region."playCount" + 1 RETURNING "id"`,
		userID, regionID, created)
	if err != nil || row == nil {
		if err != nil {
			p.errorf("SQL error %v", err)
		}
		p.warnf("put_region: failed to update! %d", userID)
		return 0, false
	}
	return row.Int("id"), true
}

// GetRegions is get_regions.
func (p *ProfileData) GetRegions(ctx context.Context, userID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM mai2_profile_region WHERE "user" = $1`, userID)
}

// PutProfileActivity is put_profile_activity: "id" is renamed activityId
// (moved to the end, as the Python assign/pop did) and user is added.
func (p *ProfileData) PutProfileActivity(ctx context.Context, userID int64, activityData *jsonx.Obj) (int64, bool) {
	if activityData.Has("id") {
		activityData.Set("activityId", activityData.Get("id"))
		activityData.Del("id")
	}
	activityData.Set("user", userID)
	id, ok := p.upsert(ctx, "mai2_profile_activity", activityData, nil)
	if !ok {
		p.warnf("put_profile_activity: failed to update! user_id: %d", userID)
		return 0, false
	}
	return id, true
}

// GetProfileActivity is get_profile_activity; kind nil = any kind.
func (p *ProfileData) GetProfileActivity(ctx context.Context, userID int64, kind any) []db.Row {
	var a sqlArgs
	sql := `SELECT * FROM mai2_profile_activity WHERE "user" = ` + a.add(userID)
	if kind != nil {
		sql += ` AND "kind" = ` + a.add(kind)
	}
	return p.DB.All(ctx, sql, a.a...)
}

// PutWebOption is put_web_option.
func (p *ProfileData) PutWebOption(ctx context.Context, userID, version int64, webOpts *jsonx.Obj) (int64, bool) {
	webOpts.Set("user", userID)
	webOpts.Set("version", version)
	id, ok := p.upsert(ctx, "maimai_profile_web_option", webOpts, nil)
	if !ok {
		p.warnf("put_web_option: failed to update! user_id: %d", userID)
		return 0, false
	}
	return id, true
}

// GetWebOption is get_web_option (exact version).
func (p *ProfileData) GetWebOption(ctx context.Context, userID, version int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM maimai_profile_web_option WHERE "user" = $1 AND "version" = $2`, userID, version)
}

// PutGradeStatus is put_grade_status.
func (p *ProfileData) PutGradeStatus(ctx context.Context, userID int64, gradeStat *jsonx.Obj) (int64, bool) {
	gradeStat.Set("user", userID)
	id, ok := p.upsert(ctx, "maimai_profile_grade_status", gradeStat, nil)
	if !ok {
		p.warnf("put_grade_status: failed to update! user_id: %d", userID)
		return 0, false
	}
	return id, true
}

// GetGradeStatus is get_grade_status.
func (p *ProfileData) GetGradeStatus(ctx context.Context, userID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM maimai_profile_grade_status WHERE "user" = $1`, userID)
}

// PutBossList is put_boss_list.
func (p *ProfileData) PutBossList(ctx context.Context, userID int64, bossStat *jsonx.Obj) (int64, bool) {
	bossStat.Set("user", userID)
	id, ok := p.upsert(ctx, "maimai_profile_boss", bossStat, nil)
	if !ok {
		p.warnf("put_boss_list: failed to update! user_id: %d", userID)
		return 0, false
	}
	return id, true
}

// GetBossList is get_boss_list.
func (p *ProfileData) GetBossList(ctx context.Context, userID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM maimai_profile_boss WHERE "user" = $1`, userID)
}

// PutRecentRating is put_recent_rating (rr is the list the game sent).
func (p *ProfileData) PutRecentRating(ctx context.Context, userID int64, rr any) (int64, bool) {
	id, ok := p.upsert(ctx, "maimai_profile_recent_rating",
		jsonx.O("user", userID, "userRecentRatingList", rr),
		jsonx.O("userRecentRatingList", rr))
	if !ok {
		p.warnf("put_recent_rating: failed to update! user_id: %d", userID)
		return 0, false
	}
	return id, true
}

// GetRecentRating is get_recent_rating.
func (p *ProfileData) GetRecentRating(ctx context.Context, userID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM maimai_profile_recent_rating WHERE "user" = $1`, userID)
}

// AddConsecLogin is add_consec_login: logins = 1, or logins + 1 on a duplicate.
func (p *ProfileData) AddConsecLogin(ctx context.Context, userID, version int64) {
	_, err := p.DB.Exec(ctx, `INSERT INTO mai2_profile_consec_logins ("user", "version", "logins") VALUES ($1, $2, 1)
		ON CONFLICT ("user", "version") DO UPDATE SET "logins" = mai2_profile_consec_logins."logins" + 1`, userID, version)
	if err != nil {
		p.errorf("SQL error %v", err)
		p.errorf("Failed to update consecutive login count for user %d version %d", userID, version)
	}
}

// GetConsecLogin is get_consec_login.
func (p *ProfileData) GetConsecLogin(ctx context.Context, userID, version int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM mai2_profile_consec_logins WHERE "user" = $1 AND "version" = $2`, userID, version)
}

// ResetConsecLogin is reset_consec_login: sets logins = 1. The Python
// called fetchone() on the UPDATE result, which raises; this returns nil.
func (p *ProfileData) ResetConsecLogin(ctx context.Context, userID, version int64) db.Row {
	p.DB.Run(ctx, `UPDATE mai2_profile_consec_logins SET "logins" = 1 WHERE "user" = $1 AND "version" = $2`, userID, version)
	return nil
}

// GetRivals is get_rivals.
func (p *ProfileData) GetRivals(ctx context.Context, userID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM mai2_user_rival WHERE "user" = $1`, userID)
}

// GetRivalsGame is get_rivals_game: shown rivals, ordered by id when paged.
func (p *ProfileData) GetRivalsGame(ctx context.Context, userID int64, limit, offset *int64) []db.Row {
	var a sqlArgs
	sql := `SELECT * FROM mai2_user_rival WHERE "user" = ` + a.add(userID) + ` AND "show" IS true`
	sql = a.page(sql, `"id"`, limit, offset)
	return p.DB.All(ctx, sql, a.a...)
}

// SetRivalShown is set_rival_shown.
func (p *ProfileData) SetRivalShown(ctx context.Context, userID, rivalID int64, isShown bool) {
	if !p.DB.Run(ctx, `UPDATE mai2_user_rival SET "show" = $1 WHERE "user" = $2 AND "rival" = $3`, isShown, userID, rivalID) {
		p.errorf("Failed to set rival %d shown status to %s for user %d", rivalID, jsonx.ToStr(isShown), userID)
	}
}

// AddRival is add_rival.
func (p *ProfileData) AddRival(ctx context.Context, userID, rivalID int64) (int64, bool) {
	id, ok := p.upsert(ctx, "mai2_user_rival", jsonx.O("user", userID, "rival", rivalID), jsonx.O("rival", rivalID))
	if ok {
		return id, true
	}
	p.errorf("Failed to add music %d as favorite for user %d!", rivalID, userID)
	return 0, false
}

// RemoveRival is remove_rival.
func (p *ProfileData) RemoveRival(ctx context.Context, userID, rivalID int64) {
	if !p.DB.Run(ctx, `DELETE FROM mai2_user_rival WHERE "user" = $1 AND "rival" = $2`, userID, rivalID) {
		p.errorf("Failed to remove rival %d for user %d!", rivalID, userID)
	}
}

// GetIntimacy is get_intimacy.
func (p *ProfileData) GetIntimacy(ctx context.Context, userID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM mai2_user_intimate WHERE "user" = $1`, userID)
}

// PutIntimacy is put_intimacy. The values are passed as the game sent them.
func (p *ProfileData) PutIntimacy(ctx context.Context, userID int64, partnerID, level, countRewarded any) (int64, bool) {
	id, ok := p.upsert(ctx, "mai2_user_intimate",
		jsonx.O("user", userID, "partnerId", partnerID, "intimateLevel", level, "intimateCountRewarded", countRewarded),
		jsonx.O("intimateLevel", level, "intimateCountRewarded", countRewarded))
	if ok {
		return id, true
	}
	p.errorf("Failed to update intimacy for user %d and partner %s!", userID, jsonx.ToStr(partnerID))
	return 0, false
}

// UpdateName is update_name.
func (p *ProfileData) UpdateName(ctx context.Context, userID int64, newName string) bool {
	if !p.DB.Run(ctx, `UPDATE mai2_profile_detail SET "userName" = $1 WHERE "user" = $2`, newName, userID) {
		p.warnf("Failed to set user %d name to %s", userID, newName)
		return false
	}
	return true
}
