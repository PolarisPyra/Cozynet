package chuni

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
)

// newVersion is self.versions[internal_ver](core_cfg, game_cfg): the
// handler class of an internal version (VER_CHUNITHM .. VER_CHUNITHM_MATE),
// or nil for a version outside the list.
func newVersion(internalVer int, core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) any {
	switch internalVer {
	case chuniconst.VerChunithm:
		return NewChuniBase(core, gameCfg, data, logger)
	case chuniconst.VerChunithmPlus:
		return NewChuniPlus(core, gameCfg, data, logger)
	case chuniconst.VerChunithmAir:
		return NewChuniAir(core, gameCfg, data, logger)
	case chuniconst.VerChunithmAirPlus:
		return NewChuniAirPlus(core, gameCfg, data, logger)
	case chuniconst.VerChunithmStar:
		return NewChuniStar(core, gameCfg, data, logger)
	case chuniconst.VerChunithmStarPlus:
		return NewChuniStarPlus(core, gameCfg, data, logger)
	case chuniconst.VerChunithmAmazon:
		return NewChuniAmazon(core, gameCfg, data, logger)
	case chuniconst.VerChunithmAmazonPlus:
		return NewChuniAmazonPlus(core, gameCfg, data, logger)
	case chuniconst.VerChunithmCrystal:
		return NewChuniCrystal(core, gameCfg, data, logger)
	case chuniconst.VerChunithmCrystalPlus:
		return NewChuniCrystalPlus(core, gameCfg, data, logger)
	case chuniconst.VerChunithmParadise:
		return NewChuniParadise(core, gameCfg, data, logger)
	case chuniconst.VerChunithmNew:
		return NewChuniNew(core, gameCfg, data, logger)
	case chuniconst.VerChunithmNewPlus:
		return NewChuniNewPlus(core, gameCfg, data, logger)
	case chuniconst.VerChunithmSun:
		return NewChuniSun(core, gameCfg, data, logger)
	case chuniconst.VerChunithmSunPlus:
		return NewChuniSunPlus(core, gameCfg, data, logger)
	case chuniconst.VerChunithmLuminous:
		return NewChuniLuminous(core, gameCfg, data, logger)
	case chuniconst.VerChunithmLuminousPlus:
		return NewChuniLuminousPlus(core, gameCfg, data, logger)
	case chuniconst.VerChunithmVerse:
		return NewChuniVerse(core, gameCfg, data, logger)
	case chuniconst.VerChunithmXVerse:
		return NewChuniXVerse(core, gameCfg, data, logger)
	case chuniconst.VerChunithmXVerseX:
		return NewChuniXVerseX(core, gameCfg, data, logger)
	case chuniconst.VerChunithmMate:
		return NewChuniMate(core, gameCfg, data, logger)
	case chuniconst.VerChunithmMatePlus:
		return NewChuniMatePlus(core, gameCfg, data, logger)
	}
	return nil
}

// ChuniPlus is titles/chuni/plus.py ChuniPlus.
type ChuniPlus struct {
	*ChuniBase
}

// NewChuniPlus is ChuniPlus.__init__.
func NewChuniPlus(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniPlus {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmPlus
	return &ChuniPlus{ChuniBase: b}
}

func (v *ChuniPlus) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.05.00")
}

// ChuniAir is titles/chuni/air.py ChuniAir.
type ChuniAir struct {
	*ChuniBase
}

// NewChuniAir is ChuniAir.__init__.
func NewChuniAir(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniAir {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmAir
	return &ChuniAir{ChuniBase: b}
}

func (v *ChuniAir) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.10.00")
}

// ChuniAirPlus is titles/chuni/airplus.py ChuniAirPlus.
type ChuniAirPlus struct {
	*ChuniBase
}

// NewChuniAirPlus is ChuniAirPlus.__init__.
func NewChuniAirPlus(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniAirPlus {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmAirPlus
	return &ChuniAirPlus{ChuniBase: b}
}

func (v *ChuniAirPlus) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.15.00")
}

// ChuniStar is titles/chuni/star.py ChuniStar.
type ChuniStar struct {
	*ChuniBase
}

// NewChuniStar is ChuniStar.__init__.
func NewChuniStar(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniStar {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmStar
	return &ChuniStar{ChuniBase: b}
}

func (v *ChuniStar) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.20.00")
}

// ChuniStarPlus is titles/chuni/starplus.py ChuniStarPlus.
type ChuniStarPlus struct {
	*ChuniBase
}

// NewChuniStarPlus is ChuniStarPlus.__init__.
func NewChuniStarPlus(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniStarPlus {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmStarPlus
	return &ChuniStarPlus{ChuniBase: b}
}

func (v *ChuniStarPlus) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.25.00")
}

// ChuniAmazon is titles/chuni/amazon.py ChuniAmazon.
type ChuniAmazon struct {
	*ChuniBase
}

// NewChuniAmazon is ChuniAmazon.__init__.
func NewChuniAmazon(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniAmazon {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmAmazon
	return &ChuniAmazon{ChuniBase: b}
}

func (v *ChuniAmazon) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.30.00")
}

// ChuniAmazonPlus is titles/chuni/amazonplus.py ChuniAmazonPlus.
type ChuniAmazonPlus struct {
	*ChuniBase
}

// NewChuniAmazonPlus is ChuniAmazonPlus.__init__.
func NewChuniAmazonPlus(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniAmazonPlus {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmAmazonPlus
	return &ChuniAmazonPlus{ChuniBase: b}
}

func (v *ChuniAmazonPlus) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.35.00")
}

// ChuniCrystal is titles/chuni/crystal.py ChuniCrystal.
type ChuniCrystal struct {
	*ChuniBase
}

// NewChuniCrystal is ChuniCrystal.__init__.
func NewChuniCrystal(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniCrystal {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmCrystal
	return &ChuniCrystal{ChuniBase: b}
}

func (v *ChuniCrystal) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.40.00")
}

// ChuniCrystalPlus is titles/chuni/crystalplus.py ChuniCrystalPlus.
type ChuniCrystalPlus struct {
	*ChuniBase
}

// NewChuniCrystalPlus is ChuniCrystalPlus.__init__.
func NewChuniCrystalPlus(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniCrystalPlus {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmCrystalPlus
	return &ChuniCrystalPlus{ChuniBase: b}
}

func (v *ChuniCrystalPlus) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.45.00")
}

// ChuniParadise is titles/chuni/paradise.py ChuniParadise.
type ChuniParadise struct {
	*ChuniBase
}

// NewChuniParadise is ChuniParadise.__init__.
func NewChuniParadise(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniParadise {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmParadise
	return &ChuniParadise{ChuniBase: b}
}

func (v *ChuniParadise) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.gameSetting("1.50.00")
}

// cmPreviewAs is a handle_cm_get_user_preview_api_request override:
// super()'s result with lastDataVersion set, also on the {} of a missing
// profile (Python set the key on it too).
func cmPreviewAs(res any, lastDataVersion string) any {
	o := res.(*jsonx.Obj)
	o.Set("lastDataVersion", lastDataVersion)
	return o
}

// ChuniNewPlus is titles/chuni/newplus.py ChuniNewPlus.
type ChuniNewPlus struct {
	*ChuniNew
}

// NewChuniNewPlus is ChuniNewPlus.__init__.
func NewChuniNewPlus(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniNewPlus {
	p := NewChuniNew(core, gameCfg, data, logger)
	p.Version = chuniconst.VerChunithmNewPlus
	return &ChuniNewPlus{ChuniNew: p}
}

func (v *ChuniNewPlus) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return cmPreviewAs(v.ChuniNew.HandleCmGetUserPreviewApiRequest(ctx, data), "2.05.00")
}

// ChuniSun is titles/chuni/sun.py ChuniSun.
type ChuniSun struct {
	*ChuniNewPlus
}

// NewChuniSun is ChuniSun.__init__.
func NewChuniSun(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniSun {
	p := NewChuniNewPlus(core, gameCfg, data, logger)
	p.Version = chuniconst.VerChunithmSun
	return &ChuniSun{ChuniNewPlus: p}
}

func (v *ChuniSun) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return cmPreviewAs(v.ChuniNewPlus.HandleCmGetUserPreviewApiRequest(ctx, data), "2.10.00")
}

// HandleGetUserCtoCPlayApiRequest is handle_get_user_cto_c_play_api_request
// (SDGS exclusive).
func (v *ChuniSun) HandleGetUserCtoCPlayApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O(
		"userId", item(data, "userId"),
		"orderBy", "0",
		"count", "0",
		"userCtoCPlayList", []any{},
	)
}

// ChuniSunPlus is titles/chuni/sunplus.py ChuniSunPlus.
type ChuniSunPlus struct {
	*ChuniSun
}

// NewChuniSunPlus is ChuniSunPlus.__init__.
func NewChuniSunPlus(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniSunPlus {
	p := NewChuniSun(core, gameCfg, data, logger)
	p.Version = chuniconst.VerChunithmSunPlus
	return &ChuniSunPlus{ChuniSun: p}
}

func (v *ChuniSunPlus) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return cmPreviewAs(v.ChuniSun.HandleCmGetUserPreviewApiRequest(ctx, data), "2.15.00")
}

// ChuniMate is titles/chuni/mate.py ChuniMate. Its user_preview and
// favorite_collection overrides only call super(), so the promoted methods
// are used.
type ChuniMate struct {
	*ChuniXVerseX
}

// NewChuniMate is ChuniMate.__init__.
func NewChuniMate(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniMate {
	p := NewChuniXVerseX(core, gameCfg, data, logger)
	p.Version = chuniconst.VerChunithmMate
	return &ChuniMate{ChuniXVerseX: p}
}

func (v *ChuniMate) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return cmPreviewAs(v.ChuniXVerseX.HandleCmGetUserPreviewApiRequest(ctx, data), "2.50.00")
}

func (v *ChuniMate) HandleGetUserMateApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	rows := v.Data.Item.GetAllMates(ctx, userID)
	list := []any{}
	for _, r := range rows {
		list = append(list, asdict(r))
	}
	return jsonx.O("userId", userID, "length", len(list), "userMateList", list)
}
