package ongeki

import (
	"context"
	"fmt"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// kwargsDup panics like Python's "got multiple values for keyword
// argument" TypeError when a **data spread repeats an explicit keyword.
func kwargsDup(fn string, data *jsonx.Obj, keys ...string) {
	for _, k := range keys {
		if data != nil && data.Has(k) {
			panic(fmt.Errorf("%s() got multiple values for keyword argument '%s'", fn, k))
		}
	}
}

// PutCard is put_card.
func (i *ItemData) PutCard(ctx context.Context, aimeID int64, cardData *jsonx.Obj) (int64, bool) {
	cardData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_card", cardData, cardData)
	if !ok {
		i.Log.Warnf("put_card: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetCards is get_cards: ordered by id when limit or offset is set.
func (i *ItemData) GetCards(ctx context.Context, aimeID int64, limit, offset *int64) []db.Row {
	q := newQ(`SELECT * FROM ongeki_user_card WHERE "user" = $1`, aimeID)
	if limit != nil || offset != nil {
		q.add(` ORDER BY id`)
	}
	return q.limitOffset(limit, offset).all(ctx, i.DB)
}

// PutCharacter is put_character.
func (i *ItemData) PutCharacter(ctx context.Context, aimeID int64, characterData *jsonx.Obj) (int64, bool) {
	characterData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_character", characterData, characterData)
	if !ok {
		i.Log.Warnf("put_character: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetCharacters is get_characters: ordered by id when limit or offset is set.
func (i *ItemData) GetCharacters(ctx context.Context, aimeID int64, limit, offset *int64) []db.Row {
	q := newQ(`SELECT * FROM ongeki_user_character WHERE "user" = $1`, aimeID)
	if limit != nil || offset != nil {
		q.add(` ORDER BY id`)
	}
	return q.limitOffset(limit, offset).all(ctx, i.DB)
}

// PutDeck is put_deck.
func (i *ItemData) PutDeck(ctx context.Context, aimeID int64, deckData *jsonx.Obj) (int64, bool) {
	deckData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_deck", deckData, deckData)
	if !ok {
		i.Log.Warnf("put_deck: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetDeck is get_deck.
func (i *ItemData) GetDeck(ctx context.Context, aimeID, deckID int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM ongeki_user_deck WHERE "user" = $1 AND "deckId" = $2`, aimeID, deckID)
}

// GetDecks is get_decks.
func (i *ItemData) GetDecks(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_deck WHERE "user" = $1`, aimeID)
}

// PutBoss is put_boss.
func (i *ItemData) PutBoss(ctx context.Context, aimeID int64, bossData *jsonx.Obj) (int64, bool) {
	bossData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_boss", bossData, bossData)
	if !ok {
		i.Log.Warnf("put_boss: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutStory is put_story.
func (i *ItemData) PutStory(ctx context.Context, aimeID int64, storyData *jsonx.Obj) (int64, bool) {
	storyData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_story", storyData, storyData)
	if !ok {
		i.Log.Warnf("put_story: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetStories is get_stories.
func (i *ItemData) GetStories(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_story WHERE "user" = $1`, aimeID)
}

// PutChapter is put_chapter.
func (i *ItemData) PutChapter(ctx context.Context, aimeID int64, chapterData *jsonx.Obj) (int64, bool) {
	chapterData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_chapter", chapterData, chapterData)
	if !ok {
		i.Log.Warnf("put_chapter: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetChapters is get_chapters.
func (i *ItemData) GetChapters(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_chapter WHERE "user" = $1`, aimeID)
}

// PutItem is put_item.
func (i *ItemData) PutItem(ctx context.Context, aimeID int64, itemData *jsonx.Obj) (int64, bool) {
	itemData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_item", itemData, itemData)
	if !ok {
		i.Log.Warnf("put_item: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetItem is get_item (item_kind is unused, as in Python).
func (i *ItemData) GetItem(ctx context.Context, aimeID, itemID, itemKind int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM ongeki_user_item WHERE "user" = $1 AND "itemId" = $2`, aimeID, itemID)
}

// GetItems is get_items; itemKind, limit and offset nil = None.
func (i *ItemData) GetItems(ctx context.Context, aimeID int64, itemKind, limit, offset *int64) []db.Row {
	q := newQ(`SELECT * FROM ongeki_user_item WHERE "user" = $1`, aimeID)
	if itemKind != nil {
		q.add(` AND "itemKind" = ` + q.arg(*itemKind))
	}
	if limit != nil || offset != nil {
		q.add(` ORDER BY id`)
	}
	return q.limitOffset(limit, offset).all(ctx, i.DB)
}

// PutMusicItem is put_music_item.
func (i *ItemData) PutMusicItem(ctx context.Context, aimeID int64, musicItemData *jsonx.Obj) (int64, bool) {
	musicItemData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_music_item", musicItemData, musicItemData)
	if !ok {
		i.Log.Warnf("put_music_item: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetMusicItems is get_music_items.
func (i *ItemData) GetMusicItems(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_music_item WHERE "user" = $1`, aimeID)
}

// PutLoginBonus is put_login_bonus.
func (i *ItemData) PutLoginBonus(ctx context.Context, aimeID int64, loginBonusData *jsonx.Obj) (int64, bool) {
	loginBonusData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_login_bonus", loginBonusData, loginBonusData)
	if !ok {
		i.Log.Warnf("put_login_bonus: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetLoginBonuses is get_login_bonuses.
func (i *ItemData) GetLoginBonuses(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_login_bonus WHERE "user" = $1`, aimeID)
}

// PutMissionPoint is put_mission_point.
func (i *ItemData) PutMissionPoint(ctx context.Context, aimeID, version int64, missionPointData *jsonx.Obj) (int64, bool) {
	missionPointData.Set("version", version)
	missionPointData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_mission_point", missionPointData, missionPointData)
	if !ok {
		i.Log.Warnf("put_mission_point: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetMissionPoints is get_mission_points.
func (i *ItemData) GetMissionPoints(ctx context.Context, version, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_mission_point WHERE "user" = $1 AND version = $2`, aimeID, version)
}

// PutEventPoint is put_event_point: only the newest (type 1) entry is kept,
// dated now ("%Y-%m-%d %H:%M").
func (i *ItemData) PutEventPoint(ctx context.Context, aimeID, version int64, eventPointData *jsonx.Obj) (int64, bool) {
	eventPointData.Set("user", aimeID)
	eventPointData.Set("version", version)
	eventPointData.Set("type", int64(1))
	eventPointData.Set("date", jsonx.Strftime(time.Now(), "%Y-%m-%d %H:%M"))
	id, ok := i.DB.Upsert(ctx, "ongeki_user_event_point", eventPointData, eventPointData)
	if !ok {
		i.Log.Warnf("put_event_point: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetEventPoints is get_event_points.
func (i *ItemData) GetEventPoints(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_event_point WHERE "user" = $1`, aimeID)
}

// PutScenerio is put_scenerio.
func (i *ItemData) PutScenerio(ctx context.Context, aimeID int64, scenerioData *jsonx.Obj) (int64, bool) {
	scenerioData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_scenerio", scenerioData, scenerioData)
	if !ok {
		i.Log.Warnf("put_scenerio: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetScenerios is get_scenerios.
func (i *ItemData) GetScenerios(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_scenerio WHERE "user" = $1`, aimeID)
}

// PutTradeItem is put_trade_item.
func (i *ItemData) PutTradeItem(ctx context.Context, aimeID int64, tradeItemData *jsonx.Obj) (int64, bool) {
	tradeItemData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_trade_item", tradeItemData, tradeItemData)
	if !ok {
		i.Log.Warnf("put_trade_item: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetTradeItems is get_trade_items.
func (i *ItemData) GetTradeItems(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_trade_item WHERE "user" = $1`, aimeID)
}

// PutEventMusic is put_event_music.
func (i *ItemData) PutEventMusic(ctx context.Context, aimeID int64, eventMusicData *jsonx.Obj) (int64, bool) {
	eventMusicData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_event_music", eventMusicData, eventMusicData)
	if !ok {
		i.Log.Warnf("put_event_music: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetEventMusic is get_event_music.
func (i *ItemData) GetEventMusic(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_event_music WHERE "user" = $1`, aimeID)
}

// PutTechEvent is put_tech_event.
func (i *ItemData) PutTechEvent(ctx context.Context, aimeID, version int64, techEventData *jsonx.Obj) (int64, bool) {
	techEventData.Set("user", aimeID)
	techEventData.Set("version", version)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_tech_event", techEventData, techEventData)
	if !ok {
		i.Log.Warnf("put_tech_event: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutTechEventRanking is put_tech_event_ranking. It pops
// isRankingRewarded, isTotalTechNewRecord and techRecordDate (panicking
// with a KeyError when one is missing, like Python) and renames
// techRecordDate to date.
func (i *ItemData) PutTechEventRanking(ctx context.Context, aimeID, version int64, techEventData *jsonx.Obj) (int64, bool) {
	techEventData.Set("user", aimeID)
	techEventData.Set("version", version)
	mustPop(techEventData, "isRankingRewarded")
	mustPop(techEventData, "isTotalTechNewRecord")
	techEventData.Set("date", mustPop(techEventData, "techRecordDate"))
	techEventData.Set("rank", int64(0))
	id, ok := i.DB.Upsert(ctx, "ongeki_tech_event_ranking", techEventData, techEventData)
	if !ok {
		i.Log.Warnf("put_tech_event_ranking: Failed to update ranking! aime_id %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetTechEvent is get_tech_event.
func (i *ItemData) GetTechEvent(ctx context.Context, version, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_tech_event WHERE "user" = $1 AND version = $2`, aimeID, version)
}

// GetBosses is get_bosses.
func (i *ItemData) GetBosses(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_boss WHERE "user" = $1`, aimeID)
}

// PutMemorychapter is put_memorychapter.
func (i *ItemData) PutMemorychapter(ctx context.Context, aimeID int64, memorychapterData *jsonx.Obj) (int64, bool) {
	memorychapterData.Set("user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_memorychapter", memorychapterData, memorychapterData)
	if !ok {
		i.Log.Warnf("put_memorychapter: Failed to update! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetMemorychapters is get_memorychapters.
func (i *ItemData) GetMemorychapters(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_memorychapter WHERE "user" = $1`, aimeID)
}

// GetUserGacha is get_user_gacha.
func (i *ItemData) GetUserGacha(ctx context.Context, aimeID, gachaID int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM ongeki_user_gacha WHERE "user" = $1 AND "gachaId" = $2`, aimeID, gachaID)
}

// GetUserGachas is get_user_gachas.
func (i *ItemData) GetUserGachas(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_gacha WHERE "user" = $1`, aimeID)
}

// GetUserGachaSupplies is get_user_gacha_supplies.
func (i *ItemData) GetUserGachaSupplies(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_gacha_supply WHERE "user" = $1`, aimeID)
}

// PutUserGacha is put_user_gacha(aime_id, gacha_id, **data): data holds
// the keyword arguments in call order (nil = none).
func (i *ItemData) PutUserGacha(ctx context.Context, aimeID, gachaID int64, data *jsonx.Obj) (int64, bool) {
	kwargsDup("put_user_gacha", data, "user", "gachaId")
	vals := withKV(data, "user", aimeID, "gachaId", gachaID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_gacha", vals, vals)
	if !ok {
		i.Log.Warnf("put_user_gacha: Failed to insert! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// PutUserPrintDetail is put_user_print_detail.
func (i *ItemData) PutUserPrintDetail(ctx context.Context, aimeID int64, serialID string, userPrintData *jsonx.Obj) (int64, bool) {
	kwargsDup("values", userPrintData, "user", "serialId")
	vals := withKV(userPrintData, "user", aimeID, "serialId", serialID)
	update := withKV(userPrintData, "user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_print_detail", vals, update)
	if !ok {
		i.Log.Warnf("put_user_print_detail: Failed to insert! aime_id: %d", aimeID)
		return 0, false
	}
	return id, true
}

// GetRankingEventRanks is get_ranking_event_ranks: every event point row
// of the version with its rank inside its event (by point, descending).
// Python's query has no tie-breaker; MariaDB scans the table in id order, so
// tied rows usually come out by id. "id" is added here to make that order
// fixed on Postgres, whose sort would otherwise vary from run to run.
func (i *ItemData) GetRankingEventRanks(ctx context.Context, version, aimeID int64) []db.Row {
	rows := i.DB.All(ctx, `SELECT id, "user", "eventId", type, row_number() OVER (PARTITION BY "eventId" ORDER BY point DESC, id) AS rank, date, point FROM ongeki_user_event_point WHERE version = $1`, version)
	if rows == nil {
		i.Log.Errorf("failed to rank aime_id: %d ranking event positions", aimeID)
		return nil
	}
	return rows
}

// GetTechEventRanking is get_tech_event_ranking (ties broken by id, as in
// GetRankingEventRanks).
func (i *ItemData) GetTechEventRanking(ctx context.Context, version, aimeID int64) []db.Row {
	rows := i.DB.All(ctx, `SELECT id, "user", date, "eventId", row_number() OVER (PARTITION BY "eventId" ORDER BY "totalTechScore" DESC, "totalPlatinumScore" DESC, id) AS rank, "totalTechScore", "totalPlatinumScore" FROM ongeki_tech_event_ranking WHERE version = $1`, version)
	if rows == nil {
		i.Log.Warnf("aime_id: %d has no tech ranking ranks", aimeID)
		return nil
	}
	return rows
}

// GetSkins is get_skins.
func (i *ItemData) GetSkins(ctx context.Context, aimeID int64) []db.Row {
	return i.DB.All(ctx, `SELECT * FROM ongeki_user_skin WHERE "user" = $1`, aimeID)
}

// GetEventMap is get_event_map.
func (i *ItemData) GetEventMap(ctx context.Context, aimeID, eventID, mapID int64) db.Row {
	return i.DB.One(ctx, `SELECT * FROM ongeki_user_event_map WHERE "user" = $1 AND "eventId" = $2 AND "mapId" = $3`, aimeID, eventID, mapID)
}

// PutEventMap is put_event_map.
func (i *ItemData) PutEventMap(ctx context.Context, aimeID int64, userEventMap *jsonx.Obj) (int64, bool) {
	kwargsDup("values", userEventMap, "user")
	vals := withKV(userEventMap, "user", aimeID)
	id, ok := i.DB.Upsert(ctx, "ongeki_user_event_map", vals, userEventMap)
	if !ok {
		i.Log.Errorf("put_event_map: failed to insert event map for aime_id %d %s", aimeID, jsonx.Dumps(userEventMap))
		return 0, false
	}
	return id, true
}
