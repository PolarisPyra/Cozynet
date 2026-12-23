package mai2

import (
	"context"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// ItemData is Mai2ItemData (schema/item.py).
type ItemData struct{ baseData }

// PutItem is put_item (stock and isValid are updated on a duplicate).
func (it *ItemData) PutItem(ctx context.Context, userID, itemKind, itemID int64, stock, isValid any) (int64, bool) {
	id, ok := it.upsert(ctx, "mai2_item_item",
		jsonx.O("user", userID, "itemKind", itemKind, "itemId", itemID, "stock", stock, "isValid", isValid),
		jsonx.O("stock", stock, "isValid", isValid))
	if !ok {
		it.warnf("put_item: failed to insert item! user_id: %d, item_kind: %d, item_id: %d", userID, itemKind, itemID)
		return 0, false
	}
	return id, true
}

// GetItems is get_items; itemKind nil = every kind, ordered by id when paged.
func (it *ItemData) GetItems(ctx context.Context, userID int64, itemKind *int64, limit, offset *int64) []db.Row {
	var a sqlArgs
	sql := `SELECT * FROM mai2_item_item WHERE "user" = ` + a.add(userID)
	if itemKind != nil {
		sql += ` AND "itemKind" = ` + a.add(*itemKind)
	}
	sql = a.page(sql, `"id"`, limit, offset)
	return it.DB.All(ctx, sql, a.a...)
}

// GetItem is get_item.
func (it *ItemData) GetItem(ctx context.Context, userID, itemKind, itemID int64) db.Row {
	return it.DB.One(ctx, `SELECT * FROM mai2_item_item WHERE "user" = $1 AND "itemKind" = $2 AND "itemId" = $3`, userID, itemKind, itemID)
}

// PutLoginBonus is put_login_bonus.
func (it *ItemData) PutLoginBonus(ctx context.Context, userID int64, bonusID, point, isCurrent, isComplete any) (int64, bool) {
	id, ok := it.upsert(ctx, "mai2_item_login_bonus",
		jsonx.O("user", userID, "bonusId", bonusID, "point", point, "isCurrent", isCurrent, "isComplete", isComplete),
		jsonx.O("point", point, "isCurrent", isCurrent, "isComplete", isComplete))
	if !ok {
		it.warnf("put_login_bonus: failed to insert item! user_id: %d, bonus_id: %s, point: %s", userID, jsonx.ToStr(bonusID), jsonx.ToStr(point))
		return 0, false
	}
	return id, true
}

// GetLoginBonuses is get_login_bonuses.
func (it *ItemData) GetLoginBonuses(ctx context.Context, userID int64, limit, offset *int64) []db.Row {
	var a sqlArgs
	sql := `SELECT * FROM mai2_item_login_bonus WHERE "user" = ` + a.add(userID)
	sql = a.page(sql, `"id"`, limit, offset)
	return it.DB.All(ctx, sql, a.a...)
}

// GetLoginBonus is get_login_bonus. The Python used a bonus_id column that
// does not exist and always raised; this answers None.
func (it *ItemData) GetLoginBonus(ctx context.Context, userID, bonusID int64) db.Row {
	it.errorf("get_login_bonus: mai2_item_login_bonus has no bonus_id column")
	return nil
}

// PutMap is put_map.
func (it *ItemData) PutMap(ctx context.Context, userID int64, mapID, distance, isLock, isClear, isComplete any) (int64, bool) {
	id, ok := it.upsert(ctx, "mai2_item_map",
		jsonx.O("user", userID, "mapId", mapID, "distance", distance, "isLock", isLock, "isClear", isClear, "isComplete", isComplete),
		jsonx.O("distance", distance, "isLock", isLock, "isClear", isClear, "isComplete", isComplete))
	if !ok {
		it.warnf("put_map: failed to insert item! user_id: %d, map_id: %s, distance: %s", userID, jsonx.ToStr(mapID), jsonx.ToStr(distance))
		return 0, false
	}
	return id, true
}

// GetMaps is get_maps.
func (it *ItemData) GetMaps(ctx context.Context, userID int64, limit, offset *int64) []db.Row {
	var a sqlArgs
	sql := `SELECT * FROM mai2_item_map WHERE "user" = ` + a.add(userID)
	sql = a.page(sql, `"id"`, limit, offset)
	return it.DB.All(ctx, sql, a.a...)
}

// GetMap is get_map.
func (it *ItemData) GetMap(ctx context.Context, userID, mapID int64) db.Row {
	return it.DB.One(ctx, `SELECT * FROM mai2_item_map WHERE "user" = $1 AND "mapId" = $2`, userID, mapID)
}

// PutCharacter_ is put_character_ (the whole dict, user added).
func (it *ItemData) PutCharacter_(ctx context.Context, userID int64, charData *jsonx.Obj) (int64, bool) {
	charData.Set("user", userID)
	id, ok := it.upsert(ctx, "mai2_item_character", charData, nil)
	if !ok {
		it.warnf("put_character_: failed to insert item! user_id: %d", userID)
		return 0, false
	}
	return id, true
}

// PutCharacter is put_character.
func (it *ItemData) PutCharacter(ctx context.Context, userID int64, characterID, level, awakening, useCount any) (int64, bool) {
	id, ok := it.upsert(ctx, "mai2_item_character",
		jsonx.O("user", userID, "characterId", characterID, "level", level, "awakening", awakening, "useCount", useCount),
		jsonx.O("level", level, "awakening", awakening, "useCount", useCount))
	if !ok {
		it.warnf("put_character: failed to insert item! user_id: %d, character_id: %s, level: %s", userID, jsonx.ToStr(characterID), jsonx.ToStr(level))
		return 0, false
	}
	return id, true
}

// GetCharacters is get_characters.
func (it *ItemData) GetCharacters(ctx context.Context, userID int64) []db.Row {
	return it.DB.All(ctx, `SELECT * FROM mai2_item_character WHERE "user" = $1`, userID)
}

// GetCharacter is get_character. The Python used a character_id column that
// does not exist and always raised; this answers None.
func (it *ItemData) GetCharacter(ctx context.Context, userID, characterID int64) db.Row {
	it.errorf("get_character: mai2_item_character has no character_id column")
	return nil
}

// GetFriendSeasonRanking is get_friend_season_ranking.
func (it *ItemData) GetFriendSeasonRanking(ctx context.Context, userID int64, limit, offset *int64) []db.Row {
	var a sqlArgs
	sql := `SELECT * FROM mai2_item_friend_season_ranking WHERE "user" = ` + a.add(userID)
	sql = a.page(sql, `"id"`, limit, offset)
	return it.DB.All(ctx, sql, a.a...)
}

// PutFriendSeasonRanking is put_friend_season_ranking.
func (it *ItemData) PutFriendSeasonRanking(ctx context.Context, aimeID int64, data *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("user", aimeID)
	vals.Update(data)
	id, ok := it.upsert(ctx, "mai2_item_friend_season_ranking", vals, data)
	if !ok {
		it.warnf("put_friend_season_ranking: failed to insert")
		return 0, false
	}
	return id, true
}

// PutFavorite is put_favorite.
func (it *ItemData) PutFavorite(ctx context.Context, userID int64, kind, itemIDList any) (int64, bool) {
	id, ok := it.upsert(ctx, "mai2_item_favorite",
		jsonx.O("user", userID, "itemKind", kind, "itemIdList", itemIDList),
		jsonx.O("itemIdList", itemIDList))
	if !ok {
		it.warnf("put_favorite: failed to insert item! user_id: %d, kind: %s", userID, jsonx.ToStr(kind))
		return 0, false
	}
	return id, true
}

// GetFavorites is get_favorites; kind nil = every kind.
func (it *ItemData) GetFavorites(ctx context.Context, userID int64, kind any) []db.Row {
	var a sqlArgs
	sql := `SELECT * FROM mai2_item_favorite WHERE "user" = ` + a.add(userID)
	if kind != nil {
		sql += ` AND "itemKind" = ` + a.add(kind)
	}
	return it.DB.All(ctx, sql, a.a...)
}

// GetFavMusic is get_fav_music.
func (it *ItemData) GetFavMusic(ctx context.Context, userID int64, limit, offset *int64) []db.Row {
	var a sqlArgs
	sql := `SELECT * FROM mai2_item_favorite_music WHERE "user" = ` + a.add(userID)
	sql = a.page(sql, `"id"`, limit, offset)
	return it.DB.All(ctx, sql, a.a...)
}

// AddFavMusic is add_fav_music (orderID nil = NULL).
func (it *ItemData) AddFavMusic(ctx context.Context, userID int64, musicID, orderID any) (int64, bool) {
	id, ok := it.upsert(ctx, "mai2_item_favorite_music",
		jsonx.O("user", userID, "musicId", musicID, "orderId", orderID),
		jsonx.O("orderId", orderID))
	if ok {
		return id, true
	}
	it.errorf("Failed to add music %s as favorite for user %d!", jsonx.ToStr(musicID), userID)
	return 0, false
}

// RemoveFavMusic is remove_fav_music.
func (it *ItemData) RemoveFavMusic(ctx context.Context, userID, musicID int64) {
	if !it.DB.Run(ctx, `DELETE FROM mai2_item_favorite_music WHERE "user" = $1 AND "musicId" = $2`, userID, musicID) {
		it.errorf("Failed to remove music %d as favorite for user %d!", musicID, userID)
	}
}

// PutCard is put_card: cardTypeID goes to cardId and cardKind to
// cardTypeId, as in the Python.
func (it *ItemData) PutCard(ctx context.Context, userID int64, cardTypeID, cardKind, charaID, mapID any, startDate, endDate time.Time) (int64, bool) {
	id, ok := it.upsert(ctx, "mai2_item_card",
		jsonx.O("user", userID, "cardId", cardTypeID, "cardTypeId", cardKind, "charaId", charaID, "mapId", mapID, "startDate", startDate, "endDate", endDate),
		jsonx.O("charaId", charaID, "mapId", mapID, "startDate", startDate, "endDate", endDate))
	if !ok {
		it.warnf("put_card: failed to insert card! user_id: %d, kind: %s", userID, jsonx.ToStr(cardKind))
		return 0, false
	}
	return id, true
}

// GetCards is get_cards, newest first. A non-nil kind made the Python
// reference a missing cardKind column and raise; it answers None here.
func (it *ItemData) GetCards(ctx context.Context, userID int64, kind *int64, limit, offset *int64) []db.Row {
	if kind != nil {
		it.errorf("get_cards: mai2_item_card has no cardKind column")
		return nil
	}
	var a sqlArgs
	sql := `SELECT * FROM mai2_item_card WHERE "user" = ` + a.add(userID) + ` ORDER BY "startDate" DESC, "id" ASC`
	if limit != nil {
		sql += " LIMIT " + a.add(*limit)
	}
	if offset != nil {
		sql += " OFFSET " + a.add(*offset)
	}
	return it.DB.All(ctx, sql, a.a...)
}

// PutCharge is put_charge.
func (it *ItemData) PutCharge(ctx context.Context, userID int64, chargeID, stock, purchaseDate, validDate any) (int64, bool) {
	id, ok := it.upsert(ctx, "mai2_item_charge",
		jsonx.O("user", userID, "chargeId", chargeID, "stock", stock, "purchaseDate", purchaseDate, "validDate", validDate),
		jsonx.O("stock", stock, "purchaseDate", purchaseDate, "validDate", validDate))
	if !ok {
		it.warnf("put_card: failed to insert charge! user_id: %d, chargeId: %s", userID, jsonx.ToStr(chargeID))
		return 0, false
	}
	return id, true
}

// GetCharges is get_charges.
func (it *ItemData) GetCharges(ctx context.Context, userID int64) []db.Row {
	return it.DB.All(ctx, `SELECT * FROM mai2_item_charge WHERE "user" = $1`, userID)
}

// PutUserPrintDetail is put_user_print_detail.
func (it *ItemData) PutUserPrintDetail(ctx context.Context, aimeID int64, serialID string, data *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("user", aimeID, "serialId", serialID)
	vals.Update(data)
	id, ok := it.upsert(ctx, "mai2_item_print_detail", vals, data)
	if !ok {
		it.warnf("put_user_print_detail: Failed to insert! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutPresent is put_present; version, userID, startDate and endDate may be
// nil (None).
func (it *ItemData) PutPresent(ctx context.Context, itemKind, itemID int64, version, userID, startDate, endDate any) (int64, bool) {
	id, ok := it.upsert(ctx, "mai2_item_present",
		jsonx.O("version", version, "user", userID, "itemKind", itemKind, "itemId", itemID, "startDate", startDate, "endDate", endDate),
		jsonx.O("startDate", startDate, "endDate", endDate))
	if ok {
		return id, true
	}
	it.errorf("Failed to add present item %d!", itemID)
	return 0, false
}

// GetPresentsByUser is get_presents_by_user. The Python "user is None" test
// was a constant False, so only user = userID (IS NULL for nil) matches.
func (it *ItemData) GetPresentsByUser(ctx context.Context, userID any) []db.Row {
	if userID == nil {
		return it.DB.All(ctx, `SELECT * FROM mai2_item_present WHERE "user" IS NULL`)
	}
	return it.DB.All(ctx, `SELECT * FROM mai2_item_present WHERE "user" = $1`, userID)
}

// GetPresentsByVersion is get_presents_by_version (same quirk as above).
func (it *ItemData) GetPresentsByVersion(ctx context.Context, ver any) []db.Row {
	if ver == nil {
		return it.DB.All(ctx, `SELECT * FROM mai2_item_present WHERE "version" IS NULL`)
	}
	return it.DB.All(ctx, `SELECT * FROM mai2_item_present WHERE "version" = $1`, ver)
}

// GetPresentsByVersionUser is get_presents_by_version_user. version and
// userID nil = None. Like the Python, excludeOwned joins mai2_item_item and
// then requires its itemKind/itemId to be NULL, which never matches, so
// it always yields no rows.
func (it *ItemData) GetPresentsByVersionUser(ctx context.Context, version, userID any, excludeOwned, excludeNotInPresentPeriod bool, limit, offset *int64) []db.Row {
	var a sqlArgs
	eq := func(col string, v any) string {
		if v == nil {
			return col + " IS NULL"
		}
		return col + " = " + a.add(v)
	}
	sql := "SELECT mai2_item_present.* FROM mai2_item_present"
	if excludeOwned {
		sql += ` JOIN mai2_item_item ON mai2_item_present."itemKind" = mai2_item_item."itemKind" AND mai2_item_present."itemId" = mai2_item_item."itemId"`
	}
	cond := "(" + eq(`mai2_item_present."user"`, userID) + ` OR mai2_item_present."user" IS NULL) AND (` +
		eq(`mai2_item_present."version"`, version) + ` OR mai2_item_present."version" IS NULL)`
	if excludeOwned {
		cond += ` AND mai2_item_item."itemKind" IS NULL AND mai2_item_item."itemId" IS NULL`
	}
	if excludeNotInPresentPeriod {
		cond += ` AND (mai2_item_present."startDate" IS NULL OR mai2_item_present."startDate" <= now())`
		cond += ` AND (mai2_item_present."endDate" IS NULL OR mai2_item_present."endDate" >= now())`
	}
	sql += " WHERE " + cond
	if limit == nil && offset == nil && !excludeOwned {
		// Python has no ORDER BY here; MariaDB answers through the "user"
		// index (ref_or_null), giving the user's own presents first and then
		// the global (user IS NULL) ones, each by id. Match that order.
		sql += ` ORDER BY (mai2_item_present."user" IS NULL), mai2_item_present."id"`
	}
	sql = a.page(sql, `mai2_item_present."id"`, limit, offset)
	return it.DB.All(ctx, sql, a.a...)
}

// GetPresentById is get_present_by_id.
func (it *ItemData) GetPresentById(ctx context.Context, presentID int64) db.Row {
	return it.DB.One(ctx, `SELECT * FROM mai2_item_present WHERE "id" = $1`, presentID)
}
