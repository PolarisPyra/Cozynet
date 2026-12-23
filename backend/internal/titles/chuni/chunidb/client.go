package chunidb

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// PutBookkeeping is put_bookkeeping: upsert on (placeId, clientId).
func (c *ClientData) PutBookkeeping(ctx context.Context, bookkeepingData *jsonx.Obj) (int64, bool) {
	return c.DB.Upsert(ctx, "chuni_client_bookkeeping", bookkeepingData, nil)
}

// PutDevelop is put_develop (plain insert).
func (c *ClientData) PutDevelop(ctx context.Context, developData *jsonx.Obj) (int64, bool) {
	return c.DB.Insert(ctx, "chuni_client_develop", developData)
}

// PutError is put_error (plain insert).
func (c *ClientData) PutError(ctx context.Context, errorData *jsonx.Obj) (int64, bool) {
	return c.DB.Insert(ctx, "chuni_client_error", errorData)
}

// GetSetting is get_setting.
func (c *ClientData) GetSetting(ctx context.Context, placeID int64, clientID string) db.Row {
	return c.DB.One(ctx, `SELECT * FROM chuni_client_setting WHERE "placeId" = $1 AND "clientId" = $2 LIMIT 1`, placeID, clientID)
}

// PutSetting is put_setting: upsert on (placeId, clientId).
func (c *ClientData) PutSetting(ctx context.Context, settingData *jsonx.Obj) (int64, bool) {
	return c.DB.Upsert(ctx, "chuni_client_setting", settingData, nil)
}

// PutTestmode is put_testmode: upsert on (placeId, clientId).
func (c *ClientData) PutTestmode(ctx context.Context, testmodeData *jsonx.Obj) (int64, bool) {
	return c.DB.Upsert(ctx, "chuni_client_testmode", testmodeData, nil)
}
