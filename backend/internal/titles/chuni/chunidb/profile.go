package chunidb

import (
	"context"
	"sort"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

const (
	tProfile        = "chuni_profile_data"
	tProfileEx      = "chuni_profile_data_ex"
	tOption         = "chuni_profile_option"
	tOptionEx       = "chuni_profile_option_ex"
	tRecentRating   = "chuni_profile_recent_rating"
	tActivity       = "chuni_profile_activity"
	tCharge         = "chuni_profile_charge"
	tEmoney         = "chuni_profile_emoney"
	tOverpower      = "chuni_profile_overpower"
	tTeam           = "chuni_profile_team"
	tRating         = "chuni_profile_rating"
	tNetBattle      = "chuni_profile_net_battle"
	tUnlockChalleng = "chuni_profile_unlock_challenge"
	tLinkedVerse    = "chuni_profile_linked_verse"
)

// UpdateName is update_name.
func (p *ProfileData) UpdateName(ctx context.Context, userID int64, newName string) bool {
	ok := p.DB.Update(ctx, tProfile, jsonx.O("userName", newName), `"user" = ?`, userID)
	if !ok {
		p.Log.Warnf("Failed to set user %d name to %s", userID, newName)
		return false
	}
	return true
}

// PutProfileData is put_profile_data. profileData is modified in place
// (user, version set, accessCode removed, fix_bools applied).
func (p *ProfileData) PutProfileData(ctx context.Context, aimeID int64, version int64, profileData *jsonx.Obj) (int64, bool) {
	profileData.Set("user", aimeID)
	profileData.Set("version", version)
	if profileData.Has("accessCode") {
		profileData.Del("accessCode")
	}
	FixBools(profileData)

	id, ok := p.DB.Upsert(ctx, tProfile, profileData, nil)
	if !ok {
		p.Log.Warnf("put_profile_data: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// previewSelect builds the select([profile, option]) column list. SQLAlchemy
// labels the option columns whose names already appeared as "<name>_1".
func previewSelect() string {
	seen := map[string]bool{}
	var cols []string
	for _, c := range db.T(tProfile).ColumnNames() {
		seen[c] = true
		cols = append(cols, "p."+db.Q(c))
	}
	for _, c := range db.T(tOption).ColumnNames() {
		if seen[c] {
			cols = append(cols, "o."+db.Q(c)+" AS "+db.Q(c+"_1"))
			continue
		}
		seen[c] = true
		cols = append(cols, "o."+db.Q(c))
	}
	return strings.Join(cols, ", ")
}

// GetProfilePreview is get_profile_preview: the newest profile with
// version <= version joined with the option row. Option columns that clash
// with profile columns (id, user, ext1..ext10) are named "<name>_1", as
// SQLAlchemy labelled them.
func (p *ProfileData) GetProfilePreview(ctx context.Context, aimeID int64, version int64) db.Row {
	sql := `SELECT ` + previewSelect() + ` FROM chuni_profile_data p JOIN chuni_profile_option o ON p."user" = o."user"
		WHERE p."user" = $1 AND p."version" <= $2 ORDER BY p."version" DESC LIMIT 1`
	return p.DB.One(ctx, sql, aimeID, version)
}

// GetProfileData is get_profile_data: the newest profile with version <= version.
func (p *ProfileData) GetProfileData(ctx context.Context, aimeID int64, version int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM chuni_profile_data WHERE "user" = $1 AND "version" <= $2 ORDER BY "version" DESC LIMIT 1`, aimeID, version)
}

// PutProfileDataEx is put_profile_data_ex (profileExData modified in place).
func (p *ProfileData) PutProfileDataEx(ctx context.Context, aimeID int64, version int64, profileExData *jsonx.Obj) (int64, bool) {
	profileExData.Set("user", aimeID)
	profileExData.Set("version", version)
	if profileExData.Has("accessCode") {
		profileExData.Del("accessCode")
	}

	id, ok := p.DB.Upsert(ctx, tProfileEx, profileExData, nil)
	if !ok {
		p.Log.Warnf("put_profile_data_ex: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetProfileDataEx is get_profile_data_ex.
func (p *ProfileData) GetProfileDataEx(ctx context.Context, aimeID int64, version int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM chuni_profile_data_ex WHERE "user" = $1 AND "version" <= $2 ORDER BY "version" DESC LIMIT 1`, aimeID, version)
}

// PutProfileOption is put_profile_option (optionData modified in place).
func (p *ProfileData) PutProfileOption(ctx context.Context, aimeID int64, optionData *jsonx.Obj) (int64, bool) {
	optionData.Set("user", aimeID)

	id, ok := p.DB.Upsert(ctx, tOption, optionData, nil)
	if !ok {
		p.Log.Warnf("put_profile_option: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetProfileOption is get_profile_option.
func (p *ProfileData) GetProfileOption(ctx context.Context, aimeID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM chuni_profile_option WHERE "user" = $1 LIMIT 1`, aimeID)
}

// PutProfileOptionEx is put_profile_option_ex (optionExData modified in place).
func (p *ProfileData) PutProfileOptionEx(ctx context.Context, aimeID int64, optionExData *jsonx.Obj) (int64, bool) {
	optionExData.Set("user", aimeID)

	id, ok := p.DB.Upsert(ctx, tOptionEx, optionExData, nil)
	if !ok {
		p.Log.Warnf("put_profile_option_ex: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetProfileOptionEx is get_profile_option_ex.
func (p *ProfileData) GetProfileOptionEx(ctx context.Context, aimeID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM chuni_profile_option_ex WHERE "user" = $1 LIMIT 1`, aimeID)
}

// PutProfileRecentRating is put_profile_recent_rating. A nil list is stored
// as JSON null (Python None).
func (p *ProfileData) PutProfileRecentRating(ctx context.Context, aimeID int64, recentRatingData []*jsonx.Obj) (int64, bool) {
	var v any
	if recentRatingData != nil {
		v = recentRatingData
	}
	id, ok := p.DB.Upsert(ctx, tRecentRating, jsonx.O("user", aimeID, "recentRating", v), jsonx.O("recentRating", v))
	if !ok {
		p.Log.Warnf("put_profile_recent_rating: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetProfileRecentRating is get_profile_recent_rating.
func (p *ProfileData) GetProfileRecentRating(ctx context.Context, aimeID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM chuni_profile_recent_rating WHERE "user" = $1 LIMIT 1`, aimeID)
}

// PutProfileActivity is put_profile_activity: the game's "id" is stored as
// activityId (activityData modified in place: user set, id moved to
// activityId). Python raised KeyError when "id" was missing; this returns
// (0, false) without touching the database.
func (p *ProfileData) PutProfileActivity(ctx context.Context, aimeID int64, activityData *jsonx.Obj) (int64, bool) {
	activityData.Set("user", aimeID)
	if !activityData.Has("id") {
		p.Log.Errorf("put_profile_activity: activity has no id! aime_id: %d", aimeID)
		return 0, false
	}
	activityData.Set("activityId", activityData.Get("id"))
	activityData.Del("id")

	id, ok := p.DB.Upsert(ctx, tActivity, activityData, nil)
	if !ok {
		p.Log.Warnf("put_profile_activity: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetProfileActivity is get_profile_activity, ordered by sortNumber desc.
// limit nil is None (no limit).
func (p *ProfileData) GetProfileActivity(ctx context.Context, aimeID int64, kind int64, limit *int64) []db.Row {
	q := newQuery(`SELECT * FROM chuni_profile_activity WHERE "user" = $1 AND "kind" = $2 ORDER BY "sortNumber" DESC`, aimeID, kind)
	q.limitOffset(limit, nil)
	return all(ctx, p.DB, q)
}

// PutProfileCharge is put_profile_charge (chargeData modified in place).
func (p *ProfileData) PutProfileCharge(ctx context.Context, aimeID int64, chargeData *jsonx.Obj) (int64, bool) {
	chargeData.Set("user", aimeID)

	id, ok := p.DB.Upsert(ctx, tCharge, chargeData, nil)
	if !ok {
		p.Log.Warnf("put_profile_charge: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetProfileCharge is get_profile_charge.
func (p *ProfileData) GetProfileCharge(ctx context.Context, aimeID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM chuni_profile_charge WHERE "user" = $1`, aimeID)
}

// AddProfileRegion is add_profile_region, which is a no-op in Python
// (returns None).
func (p *ProfileData) AddProfileRegion(ctx context.Context, aimeID int64, regionID int64) (int64, bool) {
	return 0, false
}

// GetProfileRegions is get_profile_regions, which is a no-op in Python
// (returns None).
func (p *ProfileData) GetProfileRegions(ctx context.Context, aimeID int64) []db.Row {
	return nil
}

// PutProfileEmoney is put_profile_emoney (emoneyData modified in place).
func (p *ProfileData) PutProfileEmoney(ctx context.Context, aimeID int64, emoneyData *jsonx.Obj) (int64, bool) {
	emoneyData.Set("user", aimeID)
	return p.DB.Upsert(ctx, tEmoney, emoneyData, nil)
}

// GetProfileEmoney is get_profile_emoney.
func (p *ProfileData) GetProfileEmoney(ctx context.Context, aimeID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM chuni_profile_emoney WHERE "user" = $1`, aimeID)
}

// PutProfileOverpower is put_profile_overpower (overpowerData modified in place).
func (p *ProfileData) PutProfileOverpower(ctx context.Context, aimeID int64, overpowerData *jsonx.Obj) (int64, bool) {
	overpowerData.Set("user", aimeID)
	return p.DB.Upsert(ctx, tOverpower, overpowerData, nil)
}

// GetProfileOverpower is get_profile_overpower.
func (p *ProfileData) GetProfileOverpower(ctx context.Context, aimeID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM chuni_profile_overpower WHERE "user" = $1`, aimeID)
}

// GetTeamById is get_team_by_id.
func (p *ProfileData) GetTeamById(ctx context.Context, teamID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM chuni_profile_team WHERE "id" = $1 LIMIT 1`, teamID)
}

// GetTeamRank is get_team_rank: the 1-based position of the team when all
// teams are sorted by teamPoint desc, 0 when it is not found (or on a SQL
// error, where Python raised a TypeError iterating None).
func (p *ProfileData) GetTeamRank(ctx context.Context, teamID int64) int64 {
	rows := p.DB.All(ctx, `SELECT "id" FROM chuni_profile_team ORDER BY "teamPoint" DESC`)
	for i, r := range rows {
		if jsonx.ToInt(r.Get("id")) == teamID {
			return int64(i + 1)
		}
	}
	return 0
}

// UpdateTeam is update_team. The Python version calls get_team_by_id without
// await and then evaluates "userTeamPoint" in <coroutine>, which raises a
// TypeError before anything is written, every time (and its only caller also
// passes too few arguments, inside a bare try/except). To keep the observable
// behaviour (no database effect, failure) this logs and returns false.
func (p *ProfileData) UpdateTeam(ctx context.Context, teamID int64, teamData *jsonx.Obj, userID string, userPointDelta int64) bool {
	teamData.Set("id", teamID)
	p.Log.Errorf("update_team: Failed to update team! team id: %d. argument of type 'coroutine' is not iterable", teamID)
	return false
}

// GetRival is get_rival: the first profile row of the user (any version).
func (p *ProfileData) GetRival(ctx context.Context, rivalID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM chuni_profile_data WHERE "user" = $1 LIMIT 1`, rivalID)
}

// GetOverview is get_overview: {"total_play_count": sum of playCount}.
// Python returned 0 when the query failed and raised a TypeError when a
// playCount was NULL; both give nil here.
func (p *ProfileData) GetOverview(ctx context.Context) *jsonx.Obj {
	rows := p.DB.All(ctx, `SELECT "playCount" FROM chuni_profile_data`)
	if rows == nil {
		p.Log.Warnf("get_overview: Couldn't pull playcounts")
		return nil
	}
	var total int64
	for _, r := range rows {
		v := r.Get("playCount")
		if v == nil {
			p.Log.Errorf("get_overview: unsupported operand type(s) for +=: 'int' and 'NoneType'")
			return nil
		}
		total += jsonx.ToInt(v)
	}
	return jsonx.O("total_play_count", total)
}

// PutProfileRating is put_profile_rating: one row per list entry with
// index = position, upserted on (user, version, type, index). Like the
// MySQL statement (ON DUPLICATE KEY UPDATE col = VALUES(col) for every
// column but id), an update overwrites every column, so columns missing from
// an entry become NULL. Returns the id of the first row. An empty list makes
// no query and returns (0, false) (SQLAlchemy cannot build an empty
// multi-row insert).
func (p *ProfileData) PutProfileRating(ctx context.Context, aimeID int64, version int64, ratingType string, ratingData []*jsonx.Obj) (int64, bool) {
	if len(ratingData) == 0 {
		p.Log.Warnf("put_profile_rating: Could not insert %s, aime_id: %d", ratingType, aimeID)
		return 0, false
	}
	t := db.T(tRating)
	var first int64
	for i, x := range ratingData {
		vals := jsonx.O("user", aimeID, "version", version, "type", ratingType, "index", int64(i))
		vals.Update(x)
		update := jsonx.New()
		for _, c := range t.ColumnNames() {
			if c == "id" {
				continue
			}
			update.Set(c, vals.Get(c))
		}
		id, ok := p.DB.Upsert(ctx, tRating, vals, update)
		if !ok {
			p.Log.Warnf("put_profile_rating: Could not insert %s, aime_id: %d", ratingType, aimeID)
			return 0, false
		}
		if i == 0 {
			first = id
		}
	}
	return first, true
}

// GetProfileRating is get_profile_rating (every rating row with version <= version).
func (p *ProfileData) GetProfileRating(ctx context.Context, aimeID int64, version int64) []db.Row {
	rows := p.DB.All(ctx, `SELECT * FROM chuni_profile_rating WHERE "user" = $1 AND "version" <= $2`, aimeID, version)
	if rows == nil {
		p.Log.Warnf("Rating of user %d, version %d was None", aimeID, version)
		return nil
	}
	return rows
}

// GetAllProfileVersions is get_all_profile_versions: the user's profile
// versions sorted descending (nil on SQL error).
func (p *ProfileData) GetAllProfileVersions(ctx context.Context, aimeID int64) []int64 {
	rows := p.DB.All(ctx, `SELECT "version" FROM chuni_profile_data WHERE "user" = $1`, aimeID)
	if rows == nil {
		p.Log.Warnf("user %d, has no profile", aimeID)
		return nil
	}
	versions := make([]int64, 0, len(rows))
	for _, r := range rows {
		versions = append(versions, jsonx.ToInt(r.Get("version")))
	}
	sort.Slice(versions, func(i, j int) bool { return versions[i] > versions[j] })
	return versions
}

// PutNetBattle is put_net_battle. Python raised KeyError when one of the five
// fields was missing; this returns (0, false) without a query.
func (p *ProfileData) PutNetBattle(ctx context.Context, aimeID int64, netBattleData *jsonx.Obj) (int64, bool) {
	fields := []string{"isRankUpChallengeFailed", "highestBattleRankId", "battleIconId", "battleIconNum", "avatarEffectPoint"}
	vals := jsonx.O("user", aimeID)
	update := jsonx.New()
	for _, f := range fields {
		v, ok := netBattleData.Lookup(f)
		if !ok {
			p.Log.Errorf("Failed to put net battle data for user %d", aimeID)
			return 0, false
		}
		vals.Set(f, v)
		update.Set(f, v)
	}
	id, ok := p.DB.Upsert(ctx, tNetBattle, vals, update)
	if !ok {
		p.Log.Errorf("Failed to put net battle data for user %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetNetBattle is get_net_battle.
func (p *ProfileData) GetNetBattle(ctx context.Context, aimeID int64) db.Row {
	return p.DB.One(ctx, `SELECT * FROM chuni_profile_net_battle WHERE "user" = $1 LIMIT 1`, aimeID)
}

// GetUnlockChallenge is get_unlock_challenge.
func (p *ProfileData) GetUnlockChallenge(ctx context.Context, aimeID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM chuni_profile_unlock_challenge WHERE "user" = $1`, aimeID)
}

// PutUnlockChallenge is put_unlock_challenge. unlockChallengeData is not
// modified; the conflict update sets the given fields (not user).
func (p *ProfileData) PutUnlockChallenge(ctx context.Context, aimeID int64, unlockChallengeData *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("user", aimeID).Update(unlockChallengeData)
	id, ok := p.DB.Upsert(ctx, tUnlockChalleng, vals, unlockChallengeData)
	if !ok {
		p.Log.Errorf("Failed to put unlock challenge data for user %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetBest30Average is get_best30_average: FLOOR(AVG(rating)) over the user's
// userRatingBaseList entries of that version, joined with the static music
// levels. Returns (value, true); (0, false) is Python's None (no rated rows,
// AVG is NULL). A SQL error gives (0, true) like the Python "return 0".
func (p *ProfileData) GetBest30Average(ctx context.Context, aimeID int64, version int64) (int64, bool) {
	// MySQL "/" is exact division; ::numeric keeps that for the integer
	// score terms (Postgres would truncate).
	sql := `
	SELECT FLOOR(AVG((CASE
			WHEN cpr."score" >= 1009000 THEN ROUND(csm."level" * 100) + 215
			WHEN cpr."score" >= 1007500 THEN FLOOR(ROUND(csm."level" * 100) + 200 + (cpr."score" - 1007500)::numeric / 100)
			WHEN cpr."score" >= 1005000 THEN FLOOR(ROUND(csm."level" * 100) + 150 + ((cpr."score" - 1005000) * 10)::numeric / 500)
			WHEN cpr."score" >= 1000000 THEN FLOOR(ROUND(csm."level" * 100) + 100 + ((cpr."score" - 1000000) * 5)::numeric / 500)
			WHEN cpr."score" >= 975000 THEN FLOOR(ROUND(csm."level" * 100) + ((cpr."score" - 975000) * 2)::numeric / 500)
			WHEN cpr."score" >= 900000 THEN FLOOR(ROUND(csm."level" * 100) - 500 + ((cpr."score" - 900000) * 2)::numeric / 300)
			WHEN cpr."score" >= 800000 THEN FLOOR((ROUND(csm."level" * 100) - 500) / 2 + ((cpr."score" - 800000) * ((ROUND(csm."level" * 100) - 500) / 2)) / 100000)
			WHEN cpr."score" >= 500000 THEN FLOOR((((ROUND(csm."level" * 100) - 500) / 2) * (cpr."score" - 500000)) / 300000)
			ELSE 0
		END)))::bigint AS b30_average
	FROM chuni_profile_rating cpr
	LEFT JOIN chuni_static_music csm ON cpr."musicId" = csm."songId"
		AND cpr."difficultId" = csm."chartId"
		AND cpr."version" = csm."version"
	WHERE cpr."version" = $1
		AND cpr."user" = $2
		AND cpr."type" = 'userRatingBaseList'`
	rows := p.DB.All(ctx, sql, version, aimeID)
	if rows == nil {
		return 0, true
	}
	if len(rows) == 0 {
		return 0, true
	}
	v := rows[0].Get("b30_average")
	if v == nil {
		return 0, false
	}
	return jsonx.ToInt(v), true
}

// GetLinkedVerse is get_linked_verse.
func (p *ProfileData) GetLinkedVerse(ctx context.Context, aimeID int64) []db.Row {
	return p.DB.All(ctx, `SELECT * FROM chuni_profile_linked_verse WHERE "user" = $1`, aimeID)
}

// PutLinkedVerse is put_linked_verse (fix_bools applied to linkedVerseData in
// place; the conflict update sets the given fields, not user).
func (p *ProfileData) PutLinkedVerse(ctx context.Context, aimeID int64, linkedVerseData *jsonx.Obj) (int64, bool) {
	FixBools(linkedVerseData)
	vals := jsonx.O("user", aimeID).Update(linkedVerseData)
	id, ok := p.DB.Upsert(ctx, tLinkedVerse, vals, linkedVerseData)
	if !ok {
		p.Log.Errorf("Failed to put Linked Verse data for user %d", aimeID)
		return 0, false
	}
	return id, true
}
