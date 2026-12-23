package chunidb

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
)

// The static importers pass opt_id as "int | None": a nil *int64 is None.
// On conflict their opt column keeps its old value unless it was NULL
// (opt = COALESCE(opt, opt_id)).

// PutLoginBonus is put_login_bonus (optID nil is None).
func (s *StaticData) PutLoginBonus(ctx context.Context, version int64, presetID int64, loginBonusID int64, loginBonusName string, presentID int64, presentAme string, itemNum int64, needLoginDayCount int64, loginBonusCategoryType int64, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"presetId", presetID,
		"loginBonusId", loginBonusID,
		"loginBonusName", loginBonusName,
		"presentId", presentID,
		"presentName", presentAme,
		"itemNum", itemNum,
		"needLoginDayCount", needLoginDayCount,
		"loginBonusCategoryType", loginBonusCategoryType,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, s.DB, "chuni_static_login_bonus", []string{"version", "presetId", "loginBonusId"}, vals,
		[]string{"loginBonusName", "presentName", "itemNum", "needLoginDayCount", "loginBonusCategoryType"})
}

// GetLoginBonus is get_login_bonus, ordered by needLoginDayCount desc.
func (s *StaticData) GetLoginBonus(ctx context.Context, version int64, presetID int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM chuni_static_login_bonus WHERE "version" = $1 AND "presetId" = $2 ORDER BY "needLoginDayCount" DESC`, version, presetID)
}

// GetLoginBonusByRequiredDays is get_login_bonus_by_required_days.
func (s *StaticData) GetLoginBonusByRequiredDays(ctx context.Context, version int64, presetID int64, needLoginDayCount int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM chuni_static_login_bonus WHERE "version" = $1 AND "presetId" = $2 AND "needLoginDayCount" = $3 LIMIT 1`, version, presetID, needLoginDayCount)
}

// PutLoginBonusPreset is put_login_bonus_preset (optID nil is None). The
// table has no id column, so the id is always 0.
func (s *StaticData) PutLoginBonusPreset(ctx context.Context, version int64, presetID int64, presetName string, isEnabled bool, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"presetId", presetID,
		"version", version,
		"presetName", presetName,
		"isEnabled", isEnabled,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, s.DB, "chuni_static_login_bonus_preset", []string{"presetId", "version"}, vals,
		[]string{"presetName", "isEnabled"})
}

// GetLoginBonusPresets is get_login_bonus_presets (Python default isEnabled true).
func (s *StaticData) GetLoginBonusPresets(ctx context.Context, version int64, isEnabled bool) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM chuni_static_login_bonus_preset WHERE "version" = $1 AND "isEnabled" = $2`, version, isEnabled)
}

// PutEvent is put_event (optID nil is None). On conflict only name (and a
// NULL opt) change.
func (s *StaticData) PutEvent(ctx context.Context, version int64, eventID int64, typ int64, name string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"eventId", eventID,
		"type", typ,
		"name", name,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, s.DB, "chuni_static_events", []string{"version", "eventId"}, vals, []string{"name"})
}

// UpdateEvent is update_event. It sets enabled and returns nil when the
// update fails. When it succeeds, Python calls get_event without await and
// subscripts the coroutine, which raises a TypeError after the update was
// done; this port keeps that result: the update is applied and nil is
// returned (an error is logged).
func (s *StaticData) UpdateEvent(ctx context.Context, version int64, eventID int64, enabled bool) *bool {
	ok := s.DB.Update(ctx, "chuni_static_events", jsonx.O("enabled", enabled), `"version" = ? AND "eventId" = ?`, version, eventID)
	if !ok {
		s.Log.Warnf("update_event: failed to update event! version: %d, event_id: %d, enabled: %v", version, eventID, enabled)
		return nil
	}
	s.Log.Errorf("update_event: 'coroutine' object is not subscriptable (event %d of version %d was updated)", eventID, version)
	return nil
}

// GetEvent is get_event.
func (s *StaticData) GetEvent(ctx context.Context, version int64, eventID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM chuni_static_events WHERE "version" = $1 AND "eventId" = $2 LIMIT 1`, version, eventID)
}

// GetEnabledEvents is get_enabled_events.
func (s *StaticData) GetEnabledEvents(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM chuni_static_events WHERE "version" = $1 AND "enabled" = true`, version)
}

// GetEvents is get_events.
func (s *StaticData) GetEvents(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM chuni_static_events WHERE "version" = $1`, version)
}

// PutMusic is put_music. artist, genre, jacketPath, weTag and optID nil are None.
func (s *StaticData) PutMusic(ctx context.Context, version int64, songID int64, chartID int64, title string, artist *string, level float64, genre *string, jacketPath *string, weTag *string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"songId", songID,
		"chartId", chartID,
		"title", title,
		"artist", optAny(artist),
		"level", level,
		"genre", optAny(genre),
		"jacketPath", optAny(jacketPath),
		"worldsEndTag", optAny(weTag),
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, s.DB, "chuni_static_music", []string{"version", "songId", "chartId"}, vals,
		[]string{"title", "artist", "level", "genre", "jacketPath", "worldsEndTag"})
}

// PutCharge is put_charge (optID nil is None).
func (s *StaticData) PutCharge(ctx context.Context, version int64, chargeID int64, name string, expirationDays int64, consumeType int64, sellingAppeal bool, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"chargeId", chargeID,
		"name", name,
		"expirationDays", expirationDays,
		"consumeType", consumeType,
		"sellingAppeal", sellingAppeal,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, s.DB, "chuni_static_charge", []string{"version", "chargeId"}, vals,
		[]string{"name", "expirationDays", "consumeType", "sellingAppeal"})
}

// GetEnabledCharges is get_enabled_charges.
func (s *StaticData) GetEnabledCharges(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM chuni_static_charge WHERE "version" = $1 AND "enabled" = true`, version)
}

// GetCharges is get_charges.
func (s *StaticData) GetCharges(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM chuni_static_charge WHERE "version" = $1`, version)
}

// GetMusic is get_music: charts with version <= version. Python defaults:
// limit/offset None (nil), unique false, ultima False (pass Ptr(false)),
// worldsEnd None (nil).
//
// ultima non-nil requires version >= CHUNITHM NEW (else a warning and nil)
// and restricts to version >= NEW, level != 0 and chartId == 4 (true) or
// != 4 (false). worldsEnd false keeps songId < 8000, true songId >= 8000.
// With limit or offset the rows are ordered by songId. unique returns one
// row per songId (MySQL GROUP BY songId; here DISTINCT ON songId, lowest id).
func (s *StaticData) GetMusic(ctx context.Context, version int64, limit *int64, offset *int64, unique bool, ultima *bool, worldsEnd *bool) []db.Row {
	q := newQuery("")
	cond := `"version" <= ` + q.arg(version)
	if ultima != nil {
		if version < chuniconst.VerChunithmNew {
			s.Log.Warnf("ULTIMAs are only available since CHUNITHM NEW")
			return nil
		}
		cond += ` AND "version" >= ` + q.arg(int64(chuniconst.VerChunithmNew))
		if *ultima {
			cond += ` AND "chartId" = 4`
		} else {
			cond += ` AND "chartId" != 4`
		}
		cond += ` AND "level" != 0`
	}
	if worldsEnd != nil {
		if *worldsEnd {
			cond += ` AND "songId" >= 8000`
		} else {
			cond += ` AND "songId" < 8000`
		}
	}
	if unique {
		q.add(`SELECT DISTINCT ON ("songId") * FROM chuni_static_music WHERE ` + cond + ` ORDER BY "songId", "id"`)
	} else {
		q.add(`SELECT * FROM chuni_static_music WHERE ` + cond)
		if limit != nil || offset != nil {
			q.add(` ORDER BY "songId"`)
		}
	}
	q.limitOffset(limit, offset)
	return all(ctx, s.DB, q)
}

// GetMusicChart is get_music_chart (one row, as Python's fetchone).
func (s *StaticData) GetMusicChart(ctx context.Context, version int64, songID int64, chartID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM chuni_static_music WHERE "version" = $1 AND "songId" = $2 AND "chartId" = $3 LIMIT 1`, version, songID, chartID)
}

// GetSong is get_song (by the row id).
func (s *StaticData) GetSong(ctx context.Context, musicID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM chuni_static_music WHERE "id" = $1 LIMIT 1`, musicID)
}

// PutAvatar is put_avatar (optID nil is None).
func (s *StaticData) PutAvatar(ctx context.Context, version int64, avatarAccessoryId int64, name string, category int64, iconPath string, texturePath string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"avatarAccessoryId", avatarAccessoryId,
		"name", name,
		"category", category,
		"iconPath", iconPath,
		"texturePath", texturePath,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, s.DB, "chuni_static_avatar", []string{"version", "avatarAccessoryId"}, vals,
		[]string{"name", "category", "iconPath", "texturePath"})
}

// PutGacha is put_gacha; gachaData is the **kwargs (nil is none). Python
// annotates gacha_name as int but it is a String column; it is a string here.
func (s *StaticData) PutGacha(ctx context.Context, version int64, gachaID int64, gachaName string, gachaData *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("version", version, "gachaId", gachaID, "gachaName", gachaName).Update(gachaData)
	id, ok := s.DB.Upsert(ctx, "chuni_static_gachas", vals, nil)
	if !ok {
		s.Log.Warnf("Failed to insert gacha! gacha_id %d", gachaID)
		return 0, false
	}
	return id, true
}

// GetGachas is get_gachas (version <= version, ordered by gachaId).
func (s *StaticData) GetGachas(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM chuni_static_gachas WHERE "version" <= $1 ORDER BY "gachaId" ASC`, version)
}

// GetGacha is get_gacha.
func (s *StaticData) GetGacha(ctx context.Context, version int64, gachaID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM chuni_static_gachas WHERE "version" <= $1 AND "gachaId" = $2 LIMIT 1`, version, gachaID)
}

// PutGachaCard is put_gacha_card; gachaCard is the **kwargs (nil is none).
func (s *StaticData) PutGachaCard(ctx context.Context, gachaID int64, cardID int64, gachaCard *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("gachaId", gachaID, "cardId", cardID).Update(gachaCard)
	id, ok := s.DB.Upsert(ctx, "chuni_static_gacha_cards", vals, nil)
	if !ok {
		s.Log.Warnf("Failed to insert gacha card! gacha_id %d", gachaID)
		return 0, false
	}
	return id, true
}

// GetGachaCards is get_gacha_cards.
func (s *StaticData) GetGachaCards(ctx context.Context, gachaID int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM chuni_static_gacha_cards WHERE "gachaId" = $1`, gachaID)
}

// GetGachaCardByCharacter is get_gacha_card_by_character. Like the Python
// scalar subquery, it fails (nil) when several cards share the character.
func (s *StaticData) GetGachaCardByCharacter(ctx context.Context, gachaID int64, charaID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM chuni_static_gacha_cards WHERE "gachaId" = $1
		AND "cardId" = (SELECT "cardId" FROM chuni_static_cards WHERE "charaId" = $2) LIMIT 1`, gachaID, charaID)
}

// PutCard is put_card; cardData is the **kwargs (nil is none) and is the
// conflict update. With no cardData Python's on_duplicate_key_update()
// raised ValueError; this returns (0, false) without a query.
func (s *StaticData) PutCard(ctx context.Context, version int64, cardID int64, cardData *jsonx.Obj) (int64, bool) {
	if cardData.Len() == 0 {
		s.Log.Warnf("Failed to insert card! card_id %d", cardID)
		return 0, false
	}
	vals := jsonx.O("version", version, "cardId", cardID).Update(cardData)
	id, ok := s.DB.Upsert(ctx, "chuni_static_cards", vals, cardData)
	if !ok {
		s.Log.Warnf("Failed to insert card! card_id %d", cardID)
		return 0, false
	}
	return id, true
}

// GetCard is get_card (version <= version).
func (s *StaticData) GetCard(ctx context.Context, version int64, cardID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM chuni_static_cards WHERE "version" <= $1 AND "cardId" = $2 LIMIT 1`, version, cardID)
}

// PutOpt is put_opt: registers an option folder; on conflict the sequence
// and whenRead are refreshed. Returns the row id.
func (s *StaticData) PutOpt(ctx context.Context, version int64, name string, sequence int64) (int64, bool) {
	row := s.DB.One(ctx, `INSERT INTO chuni_static_opts ("version", "name", "sequence") VALUES ($1, $2, $3)
		ON CONFLICT ("version", "name") DO UPDATE SET "sequence" = EXCLUDED."sequence", "whenRead" = now()
		RETURNING "id"`, version, name, sequence)
	if row == nil {
		s.Log.Warnf("Failed to insert option! version=%d name=%s sequence=%d", version, name, sequence)
		return 0, false
	}
	return jsonx.ToInt(row.Get("id")), true
}

// GetOptByVersionFolder is get_opt_by_version_folder.
func (s *StaticData) GetOptByVersionFolder(ctx context.Context, version int64, name string) db.Row {
	return s.DB.One(ctx, `SELECT * FROM chuni_static_opts WHERE "version" = $1 AND "name" = $2 LIMIT 1`, version, name)
}

// DisableOldAnnouncementEvents is disable_old_announcement_events: disables
// the version's announcement events that came from another option folder
// (rows with a NULL opt are left alone, as in SQL "opt != x").
func (s *StaticData) DisableOldAnnouncementEvents(ctx context.Context, version int64, optID int64) bool {
	return s.DB.Update(ctx, "chuni_static_events", jsonx.O("enabled", false),
		`"version" = ? AND "type" = ? AND "opt" != ?`, version, int64(chuniconst.EventTypeAnnouncement), optID)
}
