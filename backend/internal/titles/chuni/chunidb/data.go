// Package chunidb is the CHUNITHM data layer: a port of titles/chuni/database.py
// (ChuniData) and titles/chuni/schema/*.py (profile, score, item, static, client
// and the cozynet extension).
//
// Conventions (see docs/porting.md): every method takes ctx first and then the
// Python parameters in order; Optional[Row] returns db.Row (nil = None),
// List[Row] returns []db.Row (nil = None / SQL error), lastrowid returns
// (id, ok) where ok=false is None. Like the Python code, the put_* methods that
// take a dict mutate it in place (they set "user", "version", pop "accessCode",
// apply fix_bools ...).
package chunidb

import (
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// Data is ChuniData.
type Data struct {
	*store.Data
	Profile *ProfileData
	Score   *ScoreData
	Item    *ItemData
	Static  *StaticData
	Client  *ClientData
	Cozynet *CozynetData
}

// New wires the CHUNITHM sub-stores onto the core data handle.
func New(base *store.Data) *Data {
	b := base.Base
	return &Data{
		Data:    base,
		Profile: &ProfileData{BaseData: b},
		Score:   &ScoreData{BaseData: b},
		Item:    &ItemData{BaseData: b},
		Static:  &StaticData{BaseData: b},
		Client:  &ClientData{BaseData: b},
		Cozynet: &CozynetData{BaseData: b},
	}
}

// ProfileData is ChuniProfileData (schema/profile.py).
type ProfileData struct{ *store.BaseData }

// ScoreData is ChuniScoreData (schema/score.py).
type ScoreData struct{ *store.BaseData }

// ItemData is ChuniItemData (schema/item.py).
type ItemData struct{ *store.BaseData }

// StaticData is ChuniStaticData (schema/static.py).
type StaticData struct{ *store.BaseData }

// ClientData is ChuniClientData (schema/client.py).
type ClientData struct{ *store.BaseData }

// CozynetData is CozynetStaticData (schema/cozynet.py).
type CozynetData struct{ *store.BaseData }
