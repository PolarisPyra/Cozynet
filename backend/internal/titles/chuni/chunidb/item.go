package chunidb

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// GetOldestFreeMatching is get_oldest_free_matching.
func (i *ItemData) GetOldestFreeMatching(ctx context.Context, version int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM chuni_item_matching WHERE "version" = $1 AND "isFull" = false ORDER BY "roomId" ASC LIMIT 1`, version)
}

// GetNewestMatching is get_newest_matching.
func (i *ItemData) GetNewestMatching(ctx context.Context, version int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM chuni_item_matching WHERE "version" = $1 ORDER BY "roomId" DESC LIMIT 1`, version)
}

// GetAllMatchings is get_all_matchings.
func (i *ItemData) GetAllMatchings(ctx context.Context, version int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_matching WHERE "version" = $1`, version)
}

// GetMatching is get_matching.
func (i *ItemData) GetMatching(ctx context.Context, version int64, roomID int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM chuni_item_matching WHERE "version" = $1 AND "roomId" = $2 LIMIT 1`, version, roomID)
}

// PutMatching is put_matching. Python defaults: userID None (pass nil),
// restSec 60, isFull false. On conflict only restMSec and the member list
// are updated. The table has no id column, so the id is always 0.
func (i *ItemData) PutMatching(ctx context.Context, version int64, roomID int64, matchingMemberInfoList []any, userID *int64, restSec int64, isFull bool) (int64, bool) {
	var list any
	if matchingMemberInfoList != nil {
		list = matchingMemberInfoList
	}
	vals := jsonx.O(
		"roomId", roomID,
		"version", version,
		"restMSec", restSec,
		"user", optAny(userID),
		"isFull", isFull,
		"matchingMemberInfoList", list,
	)
	return i.DB.Upsert(ctx, "chuni_item_matching", vals, jsonx.O("restMSec", restSec, "matchingMemberInfoList", list))
}

// DeleteMatching is delete_matching; the id is always 0 (lastrowid of a DELETE).
func (i *ItemData) DeleteMatching(ctx context.Context, version int64, roomID int64) (int64, bool) {
	if !i.DB.Run(ctx, `DELETE FROM chuni_item_matching WHERE "roomId" = $1 AND "version" = $2`, roomID, version) {
		return 0, false
	}
	return 0, true
}

// GetAllFavorites is get_all_favorites. Python defaults: favKind 1,
// limit/offset None (nil); with either given the rows are ordered by id.
func (i *ItemData) GetAllFavorites(ctx context.Context, userID int64, version int64, favKind int64, limit *int64, offset *int64) []db.Row {
	q := newQuery(`SELECT * FROM chuni_item_favorite WHERE "version" = $1 AND "user" = $2 AND "favKind" = $3`, version, userID, favKind)
	if limit != nil || offset != nil {
		q.add(` ORDER BY "id"`)
	}
	q.limitOffset(limit, offset)
	return all(ctx, i.DB, q)
}

// PutLoginBonus is put_login_bonus; loginBonusData is the **kwargs (nil is
// none). On conflict presetId and loginBonusData are updated.
func (i *ItemData) PutLoginBonus(ctx context.Context, userID int64, version int64, presetID int64, loginBonusData *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("version", version, "user", userID, "presetId", presetID).Update(loginBonusData)
	update := jsonx.O("presetId", presetID).Update(loginBonusData)
	return i.DB.Upsert(ctx, "chuni_item_login_bonus", vals, update)
}

// GetAllLoginBonus is get_all_login_bonus (Python default isFinished false).
func (i *ItemData) GetAllLoginBonus(ctx context.Context, userID int64, version int64, isFinished bool) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_login_bonus WHERE "version" = $1 AND "user" = $2 AND "isFinished" = $3`, version, userID, isFinished)
}

// GetLoginBonus is get_login_bonus.
func (i *ItemData) GetLoginBonus(ctx context.Context, userID int64, version int64, presetID int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM chuni_item_login_bonus WHERE "version" = $1 AND "user" = $2 AND "presetId" = $3 LIMIT 1`, version, userID, presetID)
}

// PutFavoriteMusic is put_favorite_music (favKind 1).
func (i *ItemData) PutFavoriteMusic(ctx context.Context, userID int64, version int64, musicID int64) (int64, bool) {
	vals := jsonx.O("user", userID, "version", version, "favId", musicID, "favKind", 1)
	return i.DB.Upsert(ctx, "chuni_item_favorite", vals, nil)
}

// DeleteFavoriteMusic is delete_favorite_music; the id is always 0.
func (i *ItemData) DeleteFavoriteMusic(ctx context.Context, userID int64, version int64, musicID int64) (int64, bool) {
	if !i.DB.Run(ctx, `DELETE FROM chuni_item_favorite WHERE "user" = $1 AND "version" = $2 AND "favId" = $3 AND "favKind" = 1`, userID, version, musicID) {
		return 0, false
	}
	return 0, true
}

// PutCharacter is put_character (characterData modified in place: user set, fix_bools).
func (i *ItemData) PutCharacter(ctx context.Context, userID int64, characterData *jsonx.Obj) (int64, bool) {
	characterData.Set("user", userID)
	FixBools(characterData)
	return i.DB.Upsert(ctx, "chuni_item_character", characterData, nil)
}

// GetCharacter is get_character.
func (i *ItemData) GetCharacter(ctx context.Context, userID int64, characterID int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM chuni_item_character WHERE "user" = $1 AND "characterId" = $2 LIMIT 1`, userID, characterID)
}

// GetCharacters is get_characters. limit/offset nil are None; with either
// given the rows are ordered by id.
func (i *ItemData) GetCharacters(ctx context.Context, userID int64, limit *int64, offset *int64) []db.Row {
	q := newQuery(`SELECT * FROM chuni_item_character WHERE "user" = $1`, userID)
	if limit != nil || offset != nil {
		q.add(` ORDER BY "id"`)
	}
	q.limitOffset(limit, offset)
	return all(ctx, i.DB, q)
}

// PutItem is put_item (itemData modified in place: user set, fix_bools).
func (i *ItemData) PutItem(ctx context.Context, userID int64, itemData *jsonx.Obj) (int64, bool) {
	itemData.Set("user", userID)
	FixBools(itemData)
	return i.DB.Upsert(ctx, "chuni_item_item", itemData, nil)
}

// GetItems is get_items. kind, limit and offset nil are None; with limit or
// offset given the rows are ordered by id.
func (i *ItemData) GetItems(ctx context.Context, userID int64, kind *int64, limit *int64, offset *int64) []db.Row {
	q := newQuery(`SELECT * FROM chuni_item_item WHERE "user" = $1`, userID)
	if kind != nil {
		q.add(` AND "itemKind" = ` + q.arg(*kind))
	}
	if limit != nil || offset != nil {
		q.add(` ORDER BY "id"`)
	}
	q.limitOffset(limit, offset)
	return all(ctx, i.DB, q)
}

// PutDuel is put_duel (duelData modified in place: user set, fix_bools).
func (i *ItemData) PutDuel(ctx context.Context, userID int64, duelData *jsonx.Obj) (int64, bool) {
	duelData.Set("user", userID)
	FixBools(duelData)
	return i.DB.Upsert(ctx, "chuni_item_duel", duelData, nil)
}

// GetDuels is get_duels.
func (i *ItemData) GetDuels(ctx context.Context, userID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_duel WHERE "user" = $1`, userID)
}

// PutMap is put_map (mapData modified in place: user set, fix_bools).
func (i *ItemData) PutMap(ctx context.Context, userID int64, mapData *jsonx.Obj) (int64, bool) {
	mapData.Set("user", userID)
	FixBools(mapData)
	return i.DB.Upsert(ctx, "chuni_item_map", mapData, nil)
}

// GetMaps is get_maps.
func (i *ItemData) GetMaps(ctx context.Context, userID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_map WHERE "user" = $1`, userID)
}

// PutMapArea is put_map_area (mapAreaData modified in place: user set, fix_bools).
func (i *ItemData) PutMapArea(ctx context.Context, userID int64, mapAreaData *jsonx.Obj) (int64, bool) {
	mapAreaData.Set("user", userID)
	FixBools(mapAreaData)
	return i.DB.Upsert(ctx, "chuni_item_map_area", mapAreaData, nil)
}

// GetMapAreas is get_map_areas (an empty mapAreaIDs matches nothing).
func (i *ItemData) GetMapAreas(ctx context.Context, userID int64, mapAreaIDs []int64) []db.Row {
	q := newQuery(`SELECT * FROM chuni_item_map_area WHERE "user" = $1`, userID)
	q.add(" AND " + q.in(`"mapAreaId"`, mapAreaIDs))
	return all(ctx, i.DB, q)
}

// GetUserGachas is get_user_gachas.
func (i *ItemData) GetUserGachas(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_gacha WHERE "user" = $1`, aimeID)
}

// PutUserGacha is put_user_gacha (gachaData is not modified).
func (i *ItemData) PutUserGacha(ctx context.Context, aimeID int64, gachaID int64, gachaData *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("user", aimeID, "gachaId", gachaID).Update(gachaData)
	id, ok := i.DB.Upsert(ctx, "chuni_item_gacha", vals, nil)
	if !ok {
		i.Log.Warnf("put_user_gacha: Failed to insert! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetUserPrintStates is get_user_print_states. Python defaults: hasCompleted
// false, limit/offset None (nil); with either given the rows are ordered by id.
func (i *ItemData) GetUserPrintStates(ctx context.Context, aimeID int64, hasCompleted bool, limit *int64, offset *int64) []db.Row {
	q := newQuery(`SELECT * FROM chuni_item_print_state WHERE "user" = $1 AND "hasCompleted" = $2`, aimeID, hasCompleted)
	if limit != nil || offset != nil {
		q.add(` ORDER BY "id"`)
	}
	q.limitOffset(limit, offset)
	return all(ctx, i.DB, q)
}

// GetUserPrintStatesByGacha is get_user_print_states_by_gacha (Python
// default hasCompleted false).
func (i *ItemData) GetUserPrintStatesByGacha(ctx context.Context, aimeID int64, gachaID int64, hasCompleted bool) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_print_state WHERE "user" = $1 AND "gachaId" = $2 AND "hasCompleted" = $3`, aimeID, gachaID, hasCompleted)
}

// PutUserPrintState is put_user_print_state; printData is the **kwargs
// (nil is none).
func (i *ItemData) PutUserPrintState(ctx context.Context, aimeID int64, printData *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("user", aimeID).Update(printData)
	id, ok := i.DB.Upsert(ctx, "chuni_item_print_state", vals, nil)
	if !ok {
		i.Log.Warnf("put_user_print_state: Failed to insert! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutUserPrintDetail is put_user_print_detail (userPrintData is not
// modified; the conflict update leaves serialId alone).
func (i *ItemData) PutUserPrintDetail(ctx context.Context, aimeID int64, serialID string, userPrintData *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("user", aimeID, "serialId", serialID).Update(userPrintData)
	update := jsonx.O("user", aimeID).Update(userPrintData)
	id, ok := i.DB.Upsert(ctx, "chuni_item_print_detail", vals, update)
	if !ok {
		i.Log.Warnf("put_user_print_detail: Failed to insert! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutCmissionProgress is put_cmission_progress (progressData modified in
// place: user and missionId set).
func (i *ItemData) PutCmissionProgress(ctx context.Context, userID int64, missionID int64, progressData *jsonx.Obj) (int64, bool) {
	progressData.Set("user", userID)
	progressData.Set("missionId", missionID)
	return i.DB.Upsert(ctx, "chuni_item_cmission_progress", progressData, nil)
}

// GetCmissionProgress is get_cmission_progress, ordered by order.
func (i *ItemData) GetCmissionProgress(ctx context.Context, userID int64, missionID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_cmission_progress WHERE "user" = $1 AND "missionId" = $2 ORDER BY "order" ASC`, userID, missionID)
}

// GetCmission is get_cmission.
func (i *ItemData) GetCmission(ctx context.Context, userID int64, missionID int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM chuni_item_cmission WHERE "user" = $1 AND "missionId" = $2 LIMIT 1`, userID, missionID)
}

// PutCmission is put_cmission (missionData modified in place: user set).
func (i *ItemData) PutCmission(ctx context.Context, userID int64, missionData *jsonx.Obj) (int64, bool) {
	missionData.Set("user", userID)
	return i.DB.Upsert(ctx, "chuni_item_cmission", missionData, nil)
}

// GetCmissions is get_cmissions.
func (i *ItemData) GetCmissions(ctx context.Context, userID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_cmission WHERE "user" = $1`, userID)
}

// GetCmissionsAndProgress is get_cmissions_and_progress: rows with user,
// missionId, point, order, stage, progress (the progress columns are NULL for
// missions without progress rows).
func (i *ItemData) GetCmissionsAndProgress(ctx context.Context, userID int64) []db.Row {
	return i.DB.All(ctx, `SELECT c."user", c."missionId", c."point", p."order", p."stage", p."progress"
		FROM chuni_item_cmission c
		LEFT OUTER JOIN chuni_item_cmission_progress p ON p."user" = c."user" AND p."missionId" = c."missionId"
		WHERE c."user" = $1
		ORDER BY c."missionId" ASC, p."order" ASC`, userID)
}

// GetAllMates is get_all_mates.
func (i *ItemData) GetAllMates(ctx context.Context, userID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_mate WHERE "user" = $1`, userID)
}

// PutMate is put_mate. Values go through int()/bool() with the Python
// defaults (playCount 0, enterGardenCount 0, friendshipLevel 1,
// totalFriendshipExp 0, totalUsePoint 0, isValid true; bool() is
// truthiness, so the string "false" is true). Python raised KeyError /
// ValueError for a missing or non-integer mateId (or another field that
// int() rejects); this returns (0, false) without a query.
func (i *ItemData) PutMate(ctx context.Context, userID int64, version int64, mateData *jsonx.Obj) (int64, bool) {
	mateID, ok := jsonx.IntOK(mateData.Get("mateId"))
	if !ok {
		i.Log.Errorf("put_mate: invalid mateId %v for user %d", mateData.Get("mateId"), userID)
		return 0, false
	}
	intOr := func(k string, def int64) (int64, bool) {
		v, has := mateData.Lookup(k)
		if !has {
			return def, true
		}
		n, ok := jsonx.IntOK(v)
		if !ok {
			i.Log.Errorf("put_mate: invalid %s %v for user %d", k, v, userID)
		}
		return n, ok
	}
	fields := []struct {
		name string
		def  int64
	}{
		{"playCount", 0},
		{"enterGardenCount", 0},
		{"friendshipLevel", 1},
		{"totalFriendshipExp", 0},
		{"totalUsePoint", 0},
	}
	update := jsonx.New()
	for _, f := range fields {
		n, ok := intOr(f.name, f.def)
		if !ok {
			return 0, false
		}
		update.Set(f.name, n)
	}
	isValid := true
	if v, has := mateData.Lookup("isValid"); has {
		isValid = jsonx.Truthy(v)
	}
	update.Set("isValid", isValid)

	vals := jsonx.O("user", userID, "version", version, "mateId", mateID).Update(update)
	return i.DB.Upsert(ctx, "chuni_item_mate", vals, update)
}

// GetLoginChallenges returns the user's CHUNITHM MATE PLUS login challenge
// progress for a version.
func (i *ItemData) GetLoginChallenges(ctx context.Context, userID, version int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM chuni_item_login_challenge WHERE "user" = $1 AND version = $2 ORDER BY "challengeId" ASC`, userID, version)
}

// PutLoginChallenge upserts one userLoginChallengeList entry. A missing or
// non-integer challengeId is rejected without a query.
func (i *ItemData) PutLoginChallenge(ctx context.Context, userID, version int64, data *jsonx.Obj) (int64, bool) {
	if _, ok := jsonx.IntOK(data.Get("challengeId")); !ok {
		i.Log.Errorf("put_login_challenge: invalid challengeId %v for user %d", data.Get("challengeId"), userID)
		return 0, false
	}
	update := jsonx.New()
	data.Range(func(k string, v any) bool {
		if k != "user" && k != "version" && k != "id" {
			update.Set(k, v)
		}
		return true
	})
	vals := jsonx.O("user", userID, "version", version).Update(update)
	id, ok := i.DB.Upsert(ctx, "chuni_item_login_challenge", vals, update)
	if !ok {
		i.Log.Errorf("Failed to put login challenge data for user %d", userID)
		return 0, false
	}
	return id, true
}
