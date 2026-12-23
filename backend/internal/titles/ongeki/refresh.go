package ongeki

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// OngekiReFresh is refresh.py (a subclass of OngekiBrightMemory).
type OngekiReFresh struct{ *OngekiBrightMemory }

// NewOngekiReFresh is OngekiReFresh(core_cfg, game_cfg).
func NewOngekiReFresh(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiReFresh {
	v := &OngekiReFresh{NewOngekiBrightMemory(core, gameCfg, data, logger)}
	v.Version = VerOngekiRefresh
	v.self = v
	return v
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (v *OngekiReFresh) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret, gs := gameSetting(v.OngekiBrightMemory.HandleGetGameSettingApiRequest(ctx, data))
	setDataVersion(gs, "1.50.00")
	return ret
}

// HandleGetUserPreviewApiRequest is handle_get_user_preview_api_request.
func (v *OngekiReFresh) HandleGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	profile := v.Data.Profile.GetProfilePreview(ctx, uid, v.Version)
	if profile == nil {
		return jsonx.O(
			"userId", raw,
			"isLogin", false,
			"lastLoginDate", "0000-00-00 00:00:00",
			"userName", "",
			"reincarnationNum", 0,
			"level", 0,
			"exp", 0,
			"playerRating", 0,
			"newPlayerRating", 0,
			"lastGameId", "",
			"lastRomVersion", "",
			"lastDataVersion", "",
			"lastPlayDate", "",
			"nameplateId", 0,
			"trophyId", 0,
			"cardId", 0,
			"dispPlayerLv", 0,
			"dispRating", 0,
			"dispBP", 0,
			"headphone", 0,
			"banStatus", 0,
			"isWarningConfirmed", true,
			"lastEmoneyBrand", 0,
			"lastEmoneyCredit", 0,
		)
	}
	p := func(k string) any { return mustGet(profile, k) }
	return jsonx.O(
		"userId", raw,
		"isLogin", false,
		"lastLoginDate", p("lastPlayDate"),
		"userName", p("userName"),
		"reincarnationNum", p("reincarnationNum"),
		"level", p("level"),
		"exp", p("exp"),
		"playerRating", p("playerRating"),
		"newPlayerRating", p("newPlayerRating"),
		"lastGameId", p("lastGameId"),
		"lastRomVersion", p("lastRomVersion"),
		"lastDataVersion", p("lastDataVersion"),
		"lastPlayDate", p("lastPlayDate"),
		"nameplateId", p("nameplateId"),
		"trophyId", p("trophyId"),
		"cardId", p("cardId"),
		"dispPlayerLv", p("dispPlayerLv"),
		"dispRating", p("dispRating"),
		"dispBP", p("dispBP"),
		"headphone", p("headphone"),
		"banStatus", p("banStatus"),
		"isWarningConfirmed", true,
		"lastEmoneyBrand", 0,
		"lastEmoneyCredit", 0,
	)
}

// HandleGetUserSkinApiRequest is handle_get_user_skin_api_request (None is
// treated as no skins).
func (v *OngekiReFresh) HandleGetUserSkinApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	list := rowList(v.Data.Item.GetSkins(ctx, uid), "id", "user")
	return jsonx.O("userId", raw, "length", len(list), "userSkinList", list)
}

// HandleGetUserEventMapApiRequest is handle_get_user_event_map_api_request.
func (v *OngekiReFresh) HandleGetUserEventMapApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	eventID := mustGet(data, "eventId")
	mapID := mustGet(data, "mapId")
	row := v.Data.Item.GetEventMap(ctx, uid, jsonx.ToInt(eventID), jsonx.ToInt(mapID))
	if row == nil {
		return jsonx.O("userId", raw, "userEventMap", jsonx.New())
	}
	return jsonx.O("userId", raw, "userEventMap", stripRow(row, "id", "user"))
}
