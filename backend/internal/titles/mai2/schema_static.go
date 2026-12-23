package mai2

import (
	"context"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// StaticData is Mai2StaticData (schema/static.py).
type StaticData struct{ baseData }

// PutGameEvent is put_game_event (eventId is "updated" on a duplicate, i.e.
// the row is left alone). The Python crashed on a failed insert
// (None.lastrowid); this logs and returns (0, false).
func (s *StaticData) PutGameEvent(ctx context.Context, version, typ, eventID int64, name *string) (int64, bool) {
	id, ok := s.upsert(ctx, "mai2_static_event",
		jsonx.O("version", version, "type", typ, "eventId", eventID, "name", strArg(name)),
		jsonx.O("eventId", eventID))
	if !ok {
		s.warnf("put_game_event: Failed to insert event! event_id %d type %d name %s", eventID, typ, pyText(name))
		return 0, false
	}
	return id, true
}

// GetGameEvents is get_game_events.
func (s *StaticData) GetGameEvents(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM mai2_static_event WHERE "version" = $1`, version)
}

// GetEnabledEvents is get_enabled_events.
func (s *StaticData) GetEnabledEvents(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM mai2_static_event WHERE "version" = $1 AND "enabled" = true`, version)
}

// ToggleGameEvent is toggle_game_event. It returns the updated values
// (result.last_updated_params()), or nil when the update failed (where the
// Python raised AttributeError).
func (s *StaticData) ToggleGameEvent(ctx context.Context, version, eventID int64, toggle bool) *jsonx.Obj {
	if !s.DB.Run(ctx, `UPDATE mai2_static_event SET "enabled" = $1 WHERE "version" = $2 AND "eventId" = $3`, toggle, version, eventID) {
		s.warnf("toggle_game_event: Failed to update event! event_id %d toggle %s", eventID, jsonx.ToStr(toggle))
		return nil
	}
	en := int64(0)
	if toggle {
		en = 1
	}
	return jsonx.O("enabled", en, "version_1", version, "eventId_1", eventID)
}

// PutGameMusic is put_game_music. The string arguments are nil for None
// (stored as NULL).
func (s *StaticData) PutGameMusic(ctx context.Context, version, songID, chartID int64, titleP, artistP, genreP *string, bpm any, addedVersionP *string, difficulty float64, noteDesignerP *string) (int64, bool) {
	title, artist, genre := strArg(titleP), strArg(artistP), strArg(genreP)
	addedVersion, noteDesigner := strArg(addedVersionP), strArg(noteDesignerP)
	id, ok := s.upsert(ctx, "mai2_static_music",
		jsonx.O("version", version, "songId", songID, "chartId", chartID, "title", title, "artist", artist,
			"genre", genre, "bpm", bpm, "addedVersion", addedVersion, "difficulty", difficulty, "noteDesigner", noteDesigner),
		jsonx.O("title", title, "artist", artist, "genre", genre, "bpm", bpm, "addedVersion", addedVersion,
			"difficulty", difficulty, "noteDesigner", noteDesigner))
	if !ok {
		s.warnf("Failed to insert song %d chart %d", songID, chartID)
		return 0, false
	}
	return id, true
}

// UpdateGameMusicJacket is update_game_music_jacket.
func (s *StaticData) UpdateGameMusicJacket(ctx context.Context, songID int64, jacketPath string) *jsonx.Obj {
	if !s.DB.Run(ctx, `UPDATE mai2_static_music SET "jacketPath" = $1 WHERE "songId" = $2`, jacketPath, songID) {
		s.warnf("update_game_music_jacket: failed to set jacket for songId=%d jacketPath=%q", songID, jacketPath)
		return nil
	}
	return jsonx.O("jacketPath", jacketPath, "songId_1", songID)
}

// PutGameTicket is put_game_ticket (price updated on a duplicate).
func (s *StaticData) PutGameTicket(ctx context.Context, version, ticketID, ticketType, ticketPrice int64, name *string) (int64, bool) {
	id, ok := s.upsert(ctx, "mai2_static_ticket",
		jsonx.O("version", version, "ticketId", ticketID, "kind", ticketType, "price", ticketPrice, "name", strArg(name)),
		jsonx.O("price", ticketPrice))
	if !ok {
		s.warnf("Failed to insert charge %d type %d", ticketID, ticketType)
		return 0, false
	}
	return id, true
}

// GetEnabledTickets is get_enabled_tickets; kind nil = every kind.
func (s *StaticData) GetEnabledTickets(ctx context.Context, version int64, kind any) []db.Row {
	if kind != nil {
		return s.DB.All(ctx, `SELECT * FROM mai2_static_ticket WHERE "version" = $1 AND "enabled" = true AND "kind" = $2`, version, kind)
	}
	return s.DB.All(ctx, `SELECT * FROM mai2_static_ticket WHERE "version" = $1 AND "enabled" = true`, version)
}

// GetMusicChart is get_music_chart.
func (s *StaticData) GetMusicChart(ctx context.Context, version, songID, chartID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM mai2_static_music WHERE "version" = $1 AND "songId" = $2 AND "chartId" = $3`, version, songID, chartID)
}

// PutCard is put_card(version, card_id, card_name, **card_data): cardData
// (may be nil) is inserted and is the duplicate-key update.
func (s *StaticData) PutCard(ctx context.Context, version, cardID int64, cardName string, cardData *jsonx.Obj) (int64, bool) {
	vals := jsonx.O("version", version, "cardId", cardID, "cardName", cardName)
	update := jsonx.New()
	if cardData != nil {
		vals.Update(cardData)
		update = cardData
	}
	id, ok := s.upsert(ctx, "mai2_static_cards", vals, update)
	if !ok {
		s.warnf("Failed to insert card %d", cardID)
		return 0, false
	}
	return id, true
}

// GetEnabledCards is get_enabled_cards.
func (s *StaticData) GetEnabledCards(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM mai2_static_cards WHERE "version" = $1 AND "enabled" = true`, version)
}

// GetEventById is get_event_by_id.
func (s *StaticData) GetEventById(ctx context.Context, tableID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM mai2_static_event WHERE "id" = $1`, tableID)
}

// GetEventsByEventId is get_events_by_event_id.
func (s *StaticData) GetEventsByEventId(ctx context.Context, eventID int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM mai2_static_event WHERE "eventId" = $1`, eventID)
}

// UpdateEventById is update_event_by_id.
func (s *StaticData) UpdateEventById(ctx context.Context, tableID int64, isEnable bool, startDate time.Time) {
	if !s.DB.Run(ctx, `UPDATE mai2_static_event SET "enabled" = $1, "startDate" = $2 WHERE "id" = $3`, isEnable, startDate, tableID) {
		s.errorf("Failed to update event %d - %s %s", tableID, jsonx.ToStr(isEnable), jsonx.PyTimeStr(startDate))
	}
}

// strArg is an Optional[str] value for a write: nil (NULL) for None.
func strArg(s *string) any {
	if s == nil {
		return nil
	}
	return *s
}
