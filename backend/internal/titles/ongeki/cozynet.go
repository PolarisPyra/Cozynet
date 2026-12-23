package ongeki

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// PutNameplate is CozynetStaticOngekiData.put_nameplate. optID,
// description and imagePath are nil for None. On conflict the existing
// opt is kept (COALESCE) and the other fields are overwritten.
func (c *CozynetData) PutNameplate(ctx context.Context, version int64, optID any, nameplateID int64, name, description, imagePath any) (int64, bool) {
	cols := []string{"version", "opt", "nameplateId", "name", "description", "imagePath"}
	args, err := coerceArgs("cozynet_static_ongeki_nameplates", cols, []any{version, optID, nameplateID, name, description, imagePath})
	if err != nil {
		c.Log.Errorf("cozynet_static_ongeki_nameplates insert failed: %v", err)
		return 0, false
	}
	row := c.DB.One(ctx, `INSERT INTO cozynet_static_ongeki_nameplates (version, opt, "nameplateId", name, description, "imagePath")
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (version, "nameplateId") DO UPDATE SET
opt = COALESCE(cozynet_static_ongeki_nameplates.opt, EXCLUDED.opt),
name = EXCLUDED.name, description = EXCLUDED.description, "imagePath" = EXCLUDED."imagePath"
RETURNING id`, args...)
	if row == nil {
		return 0, false
	}
	return jsonx.ToInt(row.Get("id")), true
}

// SetNameplateImagePath is set_nameplate_image_path.
func (c *CozynetData) SetNameplateImagePath(ctx context.Context, nameplateID int64, imagePath string) bool {
	return c.DB.Run(ctx, `UPDATE cozynet_static_ongeki_nameplates SET "imagePath" = $1 WHERE "nameplateId" = $2`, imagePath, nameplateID)
}
