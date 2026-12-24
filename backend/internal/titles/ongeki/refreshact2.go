package ongeki

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// OngekiReFreshAct2 is Re:Fresh Act.2 (1.60), which ARTEMiS does not have.
// It makes the same requests as Act.1.
type OngekiReFreshAct2 struct{ *OngekiReFresh }

// NewOngekiReFreshAct2 makes the handlers of Re:Fresh Act.2.
func NewOngekiReFreshAct2(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiReFreshAct2 {
	v := &OngekiReFreshAct2{NewOngekiReFresh(core, gameCfg, data, logger)}
	v.Version = VerOngekiRefreshAct2
	v.self = v
	return v
}

// HandleGetGameSettingApiRequest answers with Act.2's data version.
func (v *OngekiReFreshAct2) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret, gs := gameSetting(v.OngekiReFresh.HandleGetGameSettingApiRequest(ctx, data))
	setDataVersion(gs, "1.60.00")
	return ret
}
