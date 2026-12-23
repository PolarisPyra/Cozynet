package ongeki

import (
	"context"
	"fmt"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// PutGpLog is put_gp_log. aimeID nil = None (guest). Python logged the
// failure and then read result.lastrowid on None, raising AttributeError;
// a failed insert panics here the same way.
func (l *LogData) PutGpLog(ctx context.Context, aimeID any, usedCredit, placeName, txDate, placeID, kind, pattern, currentGP any) int64 {
	id, ok := l.DB.Insert(ctx, "ongeki_gp_log", jsonx.O(
		"user", aimeID,
		"usedCredit", usedCredit,
		"placeName", placeName,
		"trxnDate", txDate,
		"placeId", placeID,
		"kind", kind,
		"pattern", pattern,
		"currentGP", currentGP,
	))
	if !ok {
		l.Log.Warnf("put_gp_log: Failed to insert GP log! aime_id: %s kind %s pattern %s current_gp %s",
			jsonx.ToStr(aimeID), jsonx.ToStr(kind), jsonx.ToStr(pattern), jsonx.ToStr(currentGP))
		panic(fmt.Errorf("'NoneType' object has no attribute 'lastrowid'"))
	}
	return id
}
