package chunidb

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// The cozynet put_* methods take opt_id as "int | None" (nil *int64 is None)
// and on conflict overwrite every other column except a non-NULL opt.

// PutCharacter is put_character (works, illustratorName and optID nil are None).
func (z *CozynetData) PutCharacter(ctx context.Context, version int64, characterID int64, name string, sortName string, rareType int64, works *string, illustratorName *string, imagePath string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"characterId", characterID,
		"name", name,
		"sortName", sortName,
		"rareType", rareType,
		"works", optAny(works),
		"illustratorName", optAny(illustratorName),
		"imagePath", imagePath,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, z.DB, "cozynet_static_chuni_character", []string{"version", "characterId"}, vals,
		[]string{"name", "sortName", "rareType", "works", "illustratorName", "imagePath"})
}

// PutNameplate is put_nameplate (optID nil is None).
func (z *CozynetData) PutNameplate(ctx context.Context, version int64, nameplateID int64, name string, sortName string, explainText string, imagePath string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"nameplateId", nameplateID,
		"name", name,
		"sortName", sortName,
		"explainText", explainText,
		"imagePath", imagePath,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, z.DB, "cozynet_static_chuni_nameplate", []string{"version", "nameplateId"}, vals,
		[]string{"name", "sortName", "explainText", "imagePath"})
}

// PutSystemVoice is put_system_voice (optID nil is None).
func (z *CozynetData) PutSystemVoice(ctx context.Context, version int64, systemVoiceID int64, name string, explainText string, imagePath string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"systemVoiceId", systemVoiceID,
		"name", name,
		"explainText", explainText,
		"imagePath", imagePath,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, z.DB, "cozynet_static_chuni_system_voice", []string{"version", "systemVoiceId"}, vals,
		[]string{"name", "explainText", "imagePath"})
}

// PutMapIcon is put_map_icon (optID nil is None).
func (z *CozynetData) PutMapIcon(ctx context.Context, version int64, mapIconID int64, name string, sortName string, explainText string, imagePath string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"mapIconId", mapIconID,
		"name", name,
		"sortName", sortName,
		"explainText", explainText,
		"imagePath", imagePath,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, z.DB, "cozynet_static_chuni_map_icon", []string{"version", "mapIconId"}, vals,
		[]string{"name", "sortName", "explainText", "imagePath"})
}

// PutTrophy is put_trophy (imagePath and optID nil are None).
func (z *CozynetData) PutTrophy(ctx context.Context, version int64, trophyID int64, name string, explainText string, rareType int64, imagePath *string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"trophyId", trophyID,
		"name", name,
		"explainText", explainText,
		"rareType", rareType,
		"imagePath", optAny(imagePath),
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, z.DB, "cozynet_static_chuni_trophy", []string{"version", "trophyId"}, vals,
		[]string{"name", "explainText", "rareType", "imagePath"})
}

// PutTicket is put_ticket (optID nil is None).
func (z *CozynetData) PutTicket(ctx context.Context, version int64, ticketID int64, name string, typ int64, target int64, stockMaxNum int64, explainText string, imagePath string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"ticketId", ticketID,
		"name", name,
		"type", typ,
		"target", target,
		"stockMaxNum", stockMaxNum,
		"explainText", explainText,
		"imagePath", imagePath,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, z.DB, "cozynet_static_chuni_ticket", []string{"version", "ticketId"}, vals,
		[]string{"name", "type", "target", "stockMaxNum", "explainText", "imagePath"})
}

// GetTicket is get_ticket. typ nil is None (any type; an empty slice matches
// nothing); canBeStocked nil is None, true is stockMaxNum > 0, false is
// stockMaxNum == 0.
func (z *CozynetData) GetTicket(ctx context.Context, version int64, typ []int64, canBeStocked *bool) []db.Row {
	q := newQuery(`SELECT * FROM cozynet_static_chuni_ticket WHERE "version" = $1`, version)
	if typ != nil {
		q.add(" AND " + q.in(`"type"`, typ))
	}
	if canBeStocked != nil {
		if *canBeStocked {
			q.add(` AND "stockMaxNum" > 0`)
		} else {
			q.add(` AND "stockMaxNum" = 0`)
		}
	}
	return all(ctx, z.DB, q)
}

// PutSkill is put_skill (skillVersion and optID nil are None).
func (z *CozynetData) PutSkill(ctx context.Context, version int64, skillID int64, name string, skillVersion *int64, categoryID int64, categoryName string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"skillId", skillID,
		"name", name,
		"skillVersion", optAny(skillVersion),
		"categoryId", categoryID,
		"categoryName", categoryName,
		"opt", optAny(optID),
	)
	return upsertCoalesceOpt(ctx, z.DB, "cozynet_static_chuni_skill", []string{"version", "skillId"}, vals,
		[]string{"name", "skillVersion", "categoryId", "categoryName"})
}

// GetOption is get_option: the user's value for key, nil when there is no
// row, the value is NULL or the query failed.
func (z *CozynetData) GetOption(ctx context.Context, user int64, key string) *string {
	row := z.DB.One(ctx, `SELECT * FROM cozynet_user_option WHERE "user" = $1 AND "key" = $2 LIMIT 1`, user, key)
	if row == nil || row.Get("value") == nil {
		return nil
	}
	v := jsonx.ToStr(row.Get("value"))
	return &v
}

// GetRecommendations is get_recommendations.
func (z *CozynetData) GetRecommendations(ctx context.Context, user int64, game string) []db.Row {
	return z.DB.All(ctx, `SELECT * FROM cozynet_user_music_recommendations WHERE "user" = $1 AND "game" = $2`, user, game)
}

// PutStage is put_stage (imagePath and optID nil are None).
func (z *CozynetData) PutStage(ctx context.Context, version int64, stageID int64, name string, imagePath *string, optID *int64) (int64, bool) {
	vals := jsonx.O(
		"version", version,
		"opt", optAny(optID),
		"stageId", stageID,
		"name", name,
		"imagePath", optAny(imagePath),
	)
	return upsertCoalesceOpt(ctx, z.DB, "cozynet_static_chuni_stages", []string{"version", "stageId"}, vals,
		[]string{"name", "imagePath"})
}

// PutInterface stores the file name of a picture from the game's interface
// (not in ARTEMiS).
func (z *CozynetData) PutInterface(ctx context.Context, version int64, kind, key, imagePath string) (int64, bool) {
	return z.DB.Upsert(ctx, "cozynet_static_chuni_interface",
		jsonx.O("version", version, "kind", kind, "key", key, "imagePath", imagePath),
		jsonx.O("imagePath", imagePath))
}

// PutWebPermission is put_web_permission (username nil is None).
func (z *CozynetData) PutWebPermission(ctx context.Context, userID int64, username *string, status int64) (int64, bool) {
	u := optAny(username)
	return z.DB.Upsert(ctx, "cozynet_web_permissions",
		jsonx.O("user", userID, "username", u, "status", status),
		jsonx.O("username", u, "status", status))
}

// GetWebPermission is get_web_permission.
func (z *CozynetData) GetWebPermission(ctx context.Context, userID int64) db.Row {
	return z.DB.One(ctx, `SELECT * FROM cozynet_web_permissions WHERE "user" = $1 LIMIT 1`, userID)
}

// GetAllWebPermissions is get_all_web_permissions.
func (z *CozynetData) GetAllWebPermissions(ctx context.Context) []db.Row {
	return z.DB.All(ctx, `SELECT * FROM cozynet_web_permissions`)
}
