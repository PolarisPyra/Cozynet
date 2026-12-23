package store

import (
	"context"
	"math/rand/v2"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// optS turns an optional string into a SQL value (nil = NULL).
func optS(s *string) any {
	if s == nil {
		return nil
	}
	return *s
}

// optI turns an optional int into a SQL value (nil = NULL).
func optI(n *int64) any {
	if n == nil {
		return nil
	}
	return *n
}

// optT turns an optional time into a SQL value (nil = NULL).
func optT(t *time.Time) any {
	if t == nil {
		return nil
	}
	return *t
}

// bumpSeq moves a SERIAL sequence past rows inserted with an explicit id, the
// way MySQL's AUTO_INCREMENT followed explicit ids.
func (b *BaseData) bumpSeq(ctx context.Context, table string) {
	b.DB.Run(ctx, `SELECT setval(pg_get_serial_sequence($1, 'id'), GREATEST((SELECT COALESCE(max(id), 0) FROM `+db.Q(table)+`), 1))`, table)
}

// GenerateId is BaseData.generate_id: a random 5-7 digit id.
func (b *BaseData) GenerateId() int64 {
	return 10000 + rand.Int64N(9999999-10000)
}

// GetEventLog is BaseData.get_event_log (entries defaulted to 100 in Python).
func (b *BaseData) GetEventLog(ctx context.Context, entries int64) []db.Row {
	return b.DB.All(ctx, `SELECT * FROM event_log ORDER BY id DESC LIMIT $1`, entries)
}

// CreateCampaign is BaseData.create_campaign. The Python code wrote
// distribute_start_date/distribute_end_date, which are not columns of the
// campaign table (distrib_*), so SQLAlchemy rejected every call. Here the db
// layer drops the unknown keys with a warning and the rest is saved.
func (b *BaseData) CreateCampaign(ctx context.Context, campaignID int64, name string, announceDate, startDate, endDate, distributeStartDate, distributeEndDate *time.Time) (int64, bool) {
	id, ok := b.DB.Upsert(ctx, "campaign", jsonx.O(
		"id", campaignID,
		"name", name,
		"announce_date", optT(announceDate),
		"start_date", optT(startDate),
		"end_date", optT(endDate),
		"distribute_start_date", optT(distributeStartDate),
		"distribute_end_date", optT(distributeEndDate),
	), jsonx.O(
		"announce_date", optT(announceDate),
		"start_date", optT(startDate),
		"end_date", optT(endDate),
		"distribute_start_date", optT(distributeStartDate),
		"distribute_end_date", optT(distributeEndDate),
	))
	if !ok {
		b.Log.Errorf("Failed to create campaign %s ID %d!", name, campaignID)
		return 0, false
	}
	b.bumpSeq(ctx, "campaign")
	return id, true
}

// CreateCampaignOld is BaseData.create_campaign_old (legacy info0-3 campaigns).
func (b *BaseData) CreateCampaignOld(ctx context.Context, campaignID, info0, info1, info2, info3 int64) (int64, bool) {
	vals := jsonx.O("id", campaignID, "info0", info0, "info1", info1, "info2", info2, "info3", info3)
	id, ok := b.DB.Upsert(ctx, "campaign", vals, jsonx.O("info0", info0, "info1", info1, "info2", info2, "info3", info3))
	if !ok {
		b.Log.Errorf("Failed to create legacy campaign with ID %d!", campaignID)
		return 0, false
	}
	b.bumpSeq(ctx, "campaign")
	return id, true
}

// AddGameToCampaign is BaseData.add_game_to_campaign. Python passed id=
// instead of campaign_id; the unknown key is dropped, campaign_id stays NULL
// and the insert fails, so this returns false like the original.
func (b *BaseData) AddGameToCampaign(ctx context.Context, campaignID int64, gameID string) bool {
	_, ok := b.DB.InsertIgnore(ctx, "campaign_game", jsonx.O("id", campaignID, "game_id", gameID))
	if !ok {
		b.Log.Errorf("Failed to add game %s to campaign %d!", gameID, campaignID)
		return false
	}
	return true
}

const campaignJoinGame = `SELECT campaign.*, campaign_game.campaign_id, campaign_game.game_id FROM campaign JOIN campaign_game ON campaign.id = campaign_game.campaign_id`

// GetCampaignsByGame is BaseData.get_campaigns_by_game.
func (b *BaseData) GetCampaignsByGame(ctx context.Context, gameID string) []db.Row {
	return b.DB.All(ctx, campaignJoinGame+` WHERE campaign_game.game_id = $1`, gameID)
}

// GetActiveCampaignsByGame is BaseData.get_active_campaigns_by_game (with the
// original's announce_date >= now / distrib_end_date < now conditions).
func (b *BaseData) GetActiveCampaignsByGame(ctx context.Context, gameID string) []db.Row {
	now := time.Now()
	return b.DB.All(ctx, campaignJoinGame+` WHERE campaign_game.game_id = $1 AND (campaign.announce_date >= $2 OR campaign.announce_date IS NULL) AND (campaign.distrib_end_date < $2 OR campaign.distrib_end_date IS NULL)`, gameID, now)
}

// GetCampaigns is BaseData.get_campaigns.
func (b *BaseData) GetCampaigns(ctx context.Context) []db.Row {
	return b.DB.All(ctx, `SELECT * FROM campaign`)
}

// GetActiveCampaigns is BaseData.get_active_campaigns.
func (b *BaseData) GetActiveCampaigns(ctx context.Context) []db.Row {
	now := time.Now()
	return b.DB.All(ctx, `SELECT * FROM campaign WHERE (announce_date >= $1 OR announce_date IS NULL) AND (distrib_end_date < $1 OR distrib_end_date IS NULL)`, now)
}

// GetCampaignById is BaseData.get_campaign_by_id.
func (b *BaseData) GetCampaignById(ctx context.Context, campaignID int64) db.Row {
	return b.DB.One(ctx, `SELECT * FROM campaign WHERE id = $1`, campaignID)
}

// GetGamesInCampaign is BaseData.get_games_in_campaign.
func (b *BaseData) GetGamesInCampaign(ctx context.Context, campaignID int64) []db.Row {
	return b.DB.All(ctx, `SELECT * FROM campaign_game WHERE campaign_id = $1`, campaignID)
}

// IsGameInCampaign is BaseData.is_game_in_campaign.
func (b *BaseData) IsGameInCampaign(ctx context.Context, gameID string, campaignID int64) bool {
	rows := b.DB.All(ctx, `SELECT * FROM campaign_game WHERE campaign_id = $1 AND game_id = $2 LIMIT 1`, campaignID, gameID)
	return len(rows) > 0
}

// FixBools is BaseData.fix_bools: "true"/"false" strings (any case) become
// bools, except userName and teamName. data is modified and returned.
func (b *BaseData) FixBools(data *jsonx.Obj) *jsonx.Obj {
	for _, k := range data.Keys() {
		if k == "userName" || k == "teamName" {
			continue
		}
		if s, ok := data.Get(k).(string); ok {
			switch strings.ToLower(s) {
			case "true":
				data.Set(k, true)
			case "false":
				data.Set(k, false)
			}
		}
	}
	return data
}
