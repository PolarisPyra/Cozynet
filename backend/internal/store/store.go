// Package store is core/data: the user, card, arcade and base tables shared
// by every title. Method names follow the Python ones; return values follow
// the Python Optional conventions (nil Row = None, nil slice = error).
package store

import (
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// Data is core.data.Data.
type Data struct {
	DB       *db.DB
	Cfg      *config.Core
	Log      *logging.Logger
	User     *UserData
	Card     *CardData
	Arcade   *ArcadeData
	Perm     *PermissionData
	Versions *VersionData
	Options  *OptionsData
	Base     *BaseData
}

// New wires the core tables onto a database handle.
func New(d *db.DB, cfg *config.Core) *Data {
	base := &BaseData{DB: d, Cfg: cfg, Log: d.Log}
	versions := &VersionData{BaseData: base}
	return &Data{
		DB: d, Cfg: cfg, Log: d.Log,
		Base:     base,
		User:     &UserData{BaseData: base},
		Card:     &CardData{BaseData: base},
		Arcade:   &ArcadeData{BaseData: base},
		Versions: versions,
		Perm:     &PermissionData{BaseData: base, Versions: versions},
		Options:  &OptionsData{BaseData: base},
	}
}

// BaseData holds the shared handle (core/data/schema/base.py BaseData).
type BaseData struct {
	DB  *db.DB
	Cfg *config.Core
	Log *logging.Logger
}

// UserData is core/data/schema/user.py.
type UserData struct{ *BaseData }

// CardData is core/data/schema/card.py.
type CardData struct{ *BaseData }

// ArcadeData is core/data/schema/arcade.py.
type ArcadeData struct{ *BaseData }
