package ongeki

import (
	"context"
	"fmt"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// setExpr is one SET clause of a hand-written ON CONFLICT DO UPDATE: tmpl
// is a SQL expression with %s standing for the placeholder of val.
type setExpr struct {
	col  string
	tmpl string
	val  any
}

// rawUpsert is insert(table).values(vals).on_duplicate_key_update(...) for
// the statements whose update uses SQL functions (COALESCE). vals is
// filtered to the table's columns (unknown keys are logged and dropped,
// like db.Upsert) and coerced per column.
func rawUpsert(ctx context.Context, d *db.DB, table string, vals *jsonx.Obj, conflict []string, sets []setExpr) (int64, error) {
	t := db.T(table)
	var cols []string
	var raw []any
	var unknown []string
	vals.Range(func(k string, v any) bool {
		if !t.HasCol(k) {
			unknown = append(unknown, k)
			return true
		}
		cols = append(cols, k)
		raw = append(raw, v)
		return true
	})
	if len(unknown) > 0 && d.Log != nil {
		d.Log.Warnf("%s: ignoring unknown fields %s", table, strings.Join(unknown, ", "))
	}
	args, err := coerceArgs(table, cols, raw)
	if err != nil {
		return 0, err
	}
	qc := make([]string, len(cols))
	ph := make([]string, len(cols))
	for i, c := range cols {
		qc[i] = db.Q(c)
		ph[i] = fmt.Sprintf("$%d", i+1)
	}
	var setSQL []string
	for _, s := range sets {
		if !t.HasCol(s.col) {
			continue
		}
		expr := s.tmpl
		if strings.Contains(expr, "%s") {
			v := s.val
			if c, ok := t.Col(s.col); ok {
				if v, err = db.Coerce(c, v); err != nil {
					return 0, err
				}
			}
			args = append(args, v)
			expr = fmt.Sprintf(expr, fmt.Sprintf("$%d", len(args)))
		}
		setSQL = append(setSQL, db.Q(s.col)+" = "+expr)
	}
	qconf := make([]string, len(conflict))
	for i, c := range conflict {
		qconf[i] = db.Q(c)
	}
	sql := "INSERT INTO " + table + " (" + strings.Join(qc, ", ") + ") VALUES (" + strings.Join(ph, ", ") + ")" +
		" ON CONFLICT (" + strings.Join(qconf, ", ") + ") DO UPDATE SET " + strings.Join(setSQL, ", ") + " RETURNING id"
	rows, err := d.Query(ctx, sql, args...)
	if err != nil {
		return 0, err
	}
	if len(rows) == 0 {
		return 0, nil
	}
	return jsonx.ToInt(rows[0].Get("id")), nil
}

// dataSets turns the keys of a **data spread into plain "col = value" sets.
func dataSets(data *jsonx.Obj) []setExpr {
	var out []setExpr
	if data == nil {
		return out
	}
	data.Range(func(k string, v any) bool {
		out = append(out, setExpr{k, "%s", v})
		return true
	})
	return out
}

func (s *StaticData) logSQLErr(table string, err error) {
	if err != nil {
		s.Log.Errorf("%s upsert failed: %v", table, err)
	}
}

// PutCard is put_card(version, card_id, opt_id, **card_data); optID nil =
// None. On conflict the existing opt is kept (COALESCE).
func (s *StaticData) PutCard(ctx context.Context, version, cardID int64, optID any, cardData *jsonx.Obj) (int64, bool) {
	kwargsDup("values", cardData, "version", "cardId", "opt")
	vals := withKV(cardData, "version", version, "cardId", cardID, "opt", optID)
	sets := append([]setExpr{{"opt", "COALESCE(ongeki_static_cards.opt, %s)", optID}}, dataSets(cardData)...)
	id, err := rawUpsert(ctx, s.DB, "ongeki_static_cards", vals, []string{"version", "cardId"}, sets)
	if err != nil {
		s.logSQLErr("ongeki_static_cards", err)
		s.Log.Warnf("Failed to insert card! card_id %d", cardID)
		return 0, false
	}
	return id, true
}

// SetCardImagePath is set_card_image_path.
func (s *StaticData) SetCardImagePath(ctx context.Context, cardID int64, imagePath string) bool {
	return s.DB.Run(ctx, `UPDATE ongeki_static_cards SET "imagePath" = $1 WHERE "cardId" = $2`, imagePath, cardID)
}

// GetCard is get_card.
func (s *StaticData) GetCard(ctx context.Context, version, cardID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM ongeki_static_cards WHERE version <= $1 AND "cardId" = $2`, version, cardID)
}

// GetCardByCardNumber is get_card_by_card_number.
func (s *StaticData) GetCardByCardNumber(ctx context.Context, version int64, cardNumber string) db.Row {
	if !strings.HasPrefix(cardNumber, "[O.N.G.E.K.I.]") {
		cardNumber = "[O.N.G.E.K.I.]" + cardNumber
	}
	return s.DB.One(ctx, `SELECT * FROM ongeki_static_cards WHERE version <= $1 AND "cardNumber" = $2`, version, cardNumber)
}

// GetCardByName is get_card_by_name.
func (s *StaticData) GetCardByName(ctx context.Context, version int64, name string) db.Row {
	return s.DB.One(ctx, `SELECT * FROM ongeki_static_cards WHERE version <= $1 AND name = $2`, version, name)
}

// GetCards is get_cards.
func (s *StaticData) GetCards(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM ongeki_static_cards WHERE version <= $1`, version)
}

// GetCardsByRarity is get_cards_by_rarity.
func (s *StaticData) GetCardsByRarity(ctx context.Context, version, rarity int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM ongeki_static_cards WHERE version <= $1 AND rarity = $2`, version, rarity)
}

// PutGacha is put_gacha(version, gacha_id, gacha_name, gacha_kind, **gacha_data).
func (s *StaticData) PutGacha(ctx context.Context, version, gachaID int64, gachaName any, gachaKind int64, gachaData *jsonx.Obj) (int64, bool) {
	kwargsDup("values", gachaData, "version", "gachaId", "gachaName", "kind")
	vals := withKV(gachaData, "version", version, "gachaId", gachaID, "gachaName", gachaName, "kind", gachaKind)
	id, ok := s.DB.Upsert(ctx, "ongeki_static_gachas", vals, vals)
	if !ok {
		s.Log.Warnf("Failed to insert gacha! gacha_id %d", gachaID)
		return 0, false
	}
	return id, true
}

// GetGacha is get_gacha.
func (s *StaticData) GetGacha(ctx context.Context, version, gachaID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM ongeki_static_gachas WHERE version <= $1 AND "gachaId" = $2`, version, gachaID)
}

// GetGachas is get_gachas.
func (s *StaticData) GetGachas(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM ongeki_static_gachas WHERE version = $1 ORDER BY "gachaId" ASC`, version)
}

// PutGachaCard is put_gacha_card(gacha_id, card_id, **gacha_card).
func (s *StaticData) PutGachaCard(ctx context.Context, gachaID, cardID int64, gachaCard *jsonx.Obj) (int64, bool) {
	kwargsDup("values", gachaCard, "gachaId", "cardId")
	vals := withKV(gachaCard, "gachaId", gachaID, "cardId", cardID)
	id, ok := s.DB.Upsert(ctx, "ongeki_static_gacha_cards", vals, vals)
	if !ok {
		s.Log.Warnf("Failed to insert gacha card! gacha_id %d", gachaID)
		return 0, false
	}
	return id, true
}

// GetGachaCards is get_gacha_cards.
func (s *StaticData) GetGachaCards(ctx context.Context, gachaID int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM ongeki_static_gacha_cards WHERE "gachaId" = $1`, gachaID)
}

// PutEvent is put_event(version, event_id, event_type, event_name, opt_id,
// enabled=...); optID nil = None. On conflict only the name is updated and
// the existing opt kept.
func (s *StaticData) PutEvent(ctx context.Context, version, eventID, eventType int64, eventName string, optID any, enabled bool) (int64, bool) {
	vals := jsonx.O("version", version, "eventId", eventID, "type", eventType, "name", eventName,
		"endDate", "2038-01-01 00:00:00", "enabled", enabled, "opt", optID)
	id, err := rawUpsert(ctx, s.DB, "ongeki_static_events", vals, []string{"version", "eventId", "type"}, []setExpr{
		{"name", "%s", eventName},
		{"opt", "COALESCE(ongeki_static_events.opt, %s)", optID},
	})
	if err != nil {
		s.logSQLErr("ongeki_static_events", err)
		s.Log.Warnf("Failed to insert event! event_id %d", eventID)
		return 0, false
	}
	return id, true
}

// GetEvent is get_event.
func (s *StaticData) GetEvent(ctx context.Context, version, eventID int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM ongeki_static_events WHERE version = $1 AND "eventId" = $2`, version, eventID)
}

// GetEvents is get_events.
func (s *StaticData) GetEvents(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM ongeki_static_events WHERE version = $1`, version)
}

// GetEnabledEvents is get_enabled_events.
func (s *StaticData) GetEnabledEvents(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM ongeki_static_events WHERE version = $1 AND enabled IS true`, version)
}

// PutChart is put_chart; noteCount and optID nil = None. On conflict a
// None noteCount keeps the stored one and the existing opt is kept.
func (s *StaticData) PutChart(ctx context.Context, version, songID, chartID int64, title, artist, genre string, level float64, noteCount, optID any) (int64, bool) {
	vals := jsonx.O("version", version, "songId", songID, "chartId", chartID, "title", title,
		"artist", artist, "genre", genre, "level", level, "noteCount", noteCount, "opt", optID)
	id, err := rawUpsert(ctx, s.DB, "ongeki_static_music", vals, []string{"version", "songId", "chartId"}, []setExpr{
		{"title", "%s", title},
		{"artist", "%s", artist},
		{"genre", "%s", genre},
		{"level", "%s", level},
		{"noteCount", "COALESCE(%s, ongeki_static_music.\"noteCount\")", noteCount},
		{"opt", "COALESCE(ongeki_static_music.opt, %s)", optID},
	})
	if err != nil {
		s.logSQLErr("ongeki_static_music", err)
		s.Log.Warnf("Failed to insert chart! song_id: %d, chart_id: %d", songID, chartID)
		return 0, false
	}
	return id, true
}

// SetChartJacketPath is set_chart_jacket_path.
func (s *StaticData) SetChartJacketPath(ctx context.Context, version, songID int64, jacketPath string) bool {
	return s.DB.Run(ctx, `UPDATE ongeki_static_music SET "jacketPath" = $1 WHERE version = $2 AND "songId" = $3`, jacketPath, version, songID)
}

// GetChart is get_chart, which is a stub (pass) in Python: always None.
func (s *StaticData) GetChart(ctx context.Context, version, songID int64, chartID *int64) []db.Row {
	return nil
}

// GetMusic is get_music, which is a stub (pass) in Python: always None.
func (s *StaticData) GetMusic(ctx context.Context, version int64) []db.Row { return nil }

// GetMusicChart is get_music_chart.
func (s *StaticData) GetMusicChart(ctx context.Context, version, songID, chartID int64) db.Row {
	return s.DB.One(ctx, `SELECT * FROM ongeki_static_music WHERE version = $1 AND "songId" = $2 AND "chartId" = $3`, version, songID, chartID)
}

// GetRankingList is get_ranking_list.
func (s *StaticData) GetRankingList(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT "musicId" AS id, point, "userName" FROM ongeki_static_music_ranking_list WHERE version = $1`, version)
}

// PutReward is put_reward; optID nil = None.
func (s *StaticData) PutReward(ctx context.Context, version, rewardID int64, rewardname string, itemKind, itemID int64, optID any) (int64, bool) {
	vals := jsonx.O("version", version, "rewardId", rewardID, "rewardname", rewardname,
		"itemKind", itemKind, "itemId", itemID, "opt", optID)
	id, err := rawUpsert(ctx, s.DB, "ongeki_static_rewards", vals, []string{"version", "rewardId"}, []setExpr{
		{"rewardname", "%s", rewardname},
		{"opt", "COALESCE(ongeki_static_rewards.opt, %s)", optID},
	})
	if err != nil {
		s.logSQLErr("ongeki_static_rewards", err)
		s.Log.Warnf("Failed to insert reward! reward_id: %d", rewardID)
		return 0, false
	}
	return id, true
}

// GetRewardList is get_reward_list.
func (s *StaticData) GetRewardList(ctx context.Context, version int64) []db.Row {
	rows := s.DB.All(ctx, `SELECT * FROM ongeki_static_rewards WHERE version = $1`, version)
	if rows == nil {
		s.Log.Warnf("Failed to load reward list")
	}
	return rows
}

// GetPresentList is get_present_list.
func (s *StaticData) GetPresentList(ctx context.Context, version int64) []db.Row {
	rows := s.DB.All(ctx, `SELECT * FROM ongeki_static_present_list WHERE version = $1`, version)
	if rows == nil {
		s.Log.Warnf("Failed to load present list")
	}
	return rows
}

// GetTechMusic is get_tech_music.
func (s *StaticData) GetTechMusic(ctx context.Context, version int64) []db.Row {
	return s.DB.All(ctx, `SELECT * FROM ongeki_static_tech_music WHERE version = $1`, version)
}

// PutClientTestmodeData is put_client_testmode_data.
func (s *StaticData) PutClientTestmodeData(ctx context.Context, regionID any, clientTestmodeData *jsonx.Obj) (int64, bool) {
	kwargsDup("values", clientTestmodeData, "regionId")
	vals := withKV(clientTestmodeData, "regionId", regionID)
	id, ok := s.DB.Upsert(ctx, "ongeki_static_client_testmode", vals, vals)
	if !ok {
		s.Log.Warnf("region_id: %s Failed to update ClientTestMode data", jsonx.ToStr(regionID))
		return 0, false
	}
	return id, true
}

// PutClientSettingData is put_client_setting_data (UPDATE machine SET data).
// Python returned lastrowid of an UPDATE, which is 0.
func (s *StaticData) PutClientSettingData(ctx context.Context, machineID int64, clientSettingData *jsonx.Obj) (int64, bool) {
	if !s.DB.Update(ctx, "machine", jsonx.O("data", clientSettingData), `id = ?`, machineID) {
		s.Log.Warnf("machine_id: %d Failed to update ClientSetting data", machineID)
		return 0, false
	}
	return 0, true
}

// PutStaticGamePointDefaults is put_static_game_point_defaults: one
// multi-row INSERT of the six default GP costs.
func (s *StaticData) PutStaticGamePointDefaults(ctx context.Context) (int64, bool) {
	row := s.DB.One(ctx, `INSERT INTO ongeki_static_game_point (type, cost) VALUES (0, 100), (1, 230), (2, 370), (3, 120), (4, 240), (5, 360) RETURNING id`)
	if row == nil {
		s.Log.Warnf("Failed to insert default GP table!")
		return 0, false
	}
	return jsonx.ToInt(row.Get("id")), true
}

// GetStaticGamePoint is get_static_game_point.
func (s *StaticData) GetStaticGamePoint(ctx context.Context) []db.Row {
	return s.DB.All(ctx, `SELECT type, cost, "startDate", "endDate" FROM ongeki_static_game_point`)
}

// PutOpt is put_opt: on conflict the sequence and whenRead are refreshed.
func (s *StaticData) PutOpt(ctx context.Context, version int64, name string, sequence, cardMakerSequence int64) (int64, bool) {
	row := s.DB.One(ctx, `INSERT INTO ongeki_static_opt (version, name, sequence, "cmReleaseVer") VALUES ($1, $2, $3, $4)
ON CONFLICT (version, name) DO UPDATE SET sequence = $3, "whenRead" = now() RETURNING id`, version, name, sequence, cardMakerSequence)
	if row == nil {
		s.Log.Warnf("Failed to insert option! version=%d name=%s sequence=%d card_maker_sequence=%d", version, name, sequence, cardMakerSequence)
		return 0, false
	}
	return jsonx.ToInt(row.Get("id")), true
}

// GetOptByVersionFolder is get_opt_by_version_folder.
func (s *StaticData) GetOptByVersionFolder(ctx context.Context, version int64, name string) db.Row {
	return s.DB.One(ctx, `SELECT * FROM ongeki_static_opt WHERE version = $1 AND name = $2`, version, name)
}
