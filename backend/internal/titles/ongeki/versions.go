package ongeki

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// gameSetting runs the parent's get_game_setting and returns the result
// with its "gameSetting" dict, the way the version classes patched
// ret["gameSetting"][...] after super().
func gameSetting(ret any) (*jsonx.Obj, *jsonx.Obj) {
	o := ret.(*jsonx.Obj)
	return o, o.Obj("gameSetting")
}

// setDataVersion sets dataVersion and onlineDataVersion.
func setDataVersion(gs *jsonx.Obj, v string) {
	gs.Set("dataVersion", v)
	gs.Set("onlineDataVersion", v)
}

// OngekiPlus is plus.py.
type OngekiPlus struct{ *OngekiBase }

// NewOngekiPlus is OngekiPlus(core_cfg, game_cfg).
func NewOngekiPlus(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiPlus {
	v := &OngekiPlus{NewOngekiBase(core, gameCfg, data, logger)}
	v.Version = VerOngekiPlus
	v.self = v
	return v
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (v *OngekiPlus) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret, gs := gameSetting(v.OngekiBase.HandleGetGameSettingApiRequest(ctx, data))
	setDataVersion(gs, "1.05.00")
	return ret
}

// OngekiSummer is summer.py.
type OngekiSummer struct{ *OngekiBase }

// NewOngekiSummer is OngekiSummer(core_cfg, game_cfg).
func NewOngekiSummer(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiSummer {
	v := &OngekiSummer{NewOngekiBase(core, gameCfg, data, logger)}
	v.Version = VerOngekiSummer
	v.self = v
	return v
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (v *OngekiSummer) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret, gs := gameSetting(v.OngekiBase.HandleGetGameSettingApiRequest(ctx, data))
	setDataVersion(gs, "1.10.00")
	return ret
}

// OngekiSummerPlus is summerplus.py.
type OngekiSummerPlus struct{ *OngekiBase }

// NewOngekiSummerPlus is OngekiSummerPlus(core_cfg, game_cfg).
func NewOngekiSummerPlus(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiSummerPlus {
	v := &OngekiSummerPlus{NewOngekiBase(core, gameCfg, data, logger)}
	v.Version = VerOngekiSummerPlus
	v.self = v
	return v
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (v *OngekiSummerPlus) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret, gs := gameSetting(v.OngekiBase.HandleGetGameSettingApiRequest(ctx, data))
	setDataVersion(gs, "1.15.00")
	return ret
}

// OngekiRed is red.py.
type OngekiRed struct{ *OngekiBase }

// NewOngekiRed is OngekiRed(core_cfg, game_cfg).
func NewOngekiRed(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiRed {
	v := &OngekiRed{NewOngekiBase(core, gameCfg, data, logger)}
	v.Version = VerOngekiRed
	v.self = v
	return v
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (v *OngekiRed) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret, gs := gameSetting(v.OngekiBase.HandleGetGameSettingApiRequest(ctx, data))
	setDataVersion(gs, "1.20.00")
	return ret
}

// OngekiRedPlus is redplus.py.
type OngekiRedPlus struct{ *OngekiBase }

// NewOngekiRedPlus is OngekiRedPlus(core_cfg, game_cfg).
func NewOngekiRedPlus(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiRedPlus {
	v := &OngekiRedPlus{NewOngekiBase(core, gameCfg, data, logger)}
	v.Version = VerOngekiRedPlus
	v.self = v
	return v
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (v *OngekiRedPlus) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret, gs := gameSetting(v.OngekiBase.HandleGetGameSettingApiRequest(ctx, data))
	setDataVersion(gs, "1.25.00")
	gs.Set("maxCountCharacter", 50)
	gs.Set("maxCountCard", 300)
	gs.Set("maxCountItem", 300)
	gs.Set("maxCountMusic", 50)
	gs.Set("maxCountMusicItem", 300)
	gs.Set("macCountRivalMusic", 300)
	return ret
}
