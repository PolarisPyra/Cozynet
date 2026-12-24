package ongeki

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// PutNameplate is CozynetStaticOngekiData.put_nameplate. optID,
// description and imagePath are nil for None. On conflict the stored opt is
// kept, and the stored imagePath if there is no new one: put_nameplate
// overwrote it with None on every import.
func (c *CozynetData) PutNameplate(ctx context.Context, version int64, optID any, nameplateID int64, name, description, imagePath any) (int64, bool) {
	id, err := c.DB.UpsertSets(ctx, "cozynet_static_ongeki_nameplates", []string{"version", "nameplateId"},
		jsonx.O("version", version, "opt", optID, "nameplateId", nameplateID, "name", name, "description", description, "imagePath", imagePath),
		[]db.Set{
			{Col: "opt", Val: optID, How: db.KeepStored},
			{Col: "name", Val: name},
			{Col: "description", Val: description},
			{Col: "imagePath", Val: imagePath, How: db.KeepWhenNil},
		})
	if err != nil {
		c.Log.Errorf("cozynet_static_ongeki_nameplates insert failed: %v", err)
		return 0, false
	}
	return id, true
}

// PutInterface stores the file name of a picture from the game's interface
// (not in ARTEMiS).
func (c *CozynetData) PutInterface(ctx context.Context, version int64, kind, key, imagePath string) (int64, bool) {
	return c.DB.Upsert(ctx, "cozynet_static_ongeki_interface",
		jsonx.O("version", version, "kind", kind, "key", key, "imagePath", imagePath),
		jsonx.O("imagePath", imagePath))
}
