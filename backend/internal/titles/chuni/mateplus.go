package chuni

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
)

// ChuniMatePlus is CHUNITHM MATE PLUS (SDHD 2.55). It has no ARTEMiS
// counterpart; it extends MATE with the endpoints the 2.55 client adds
// (GetUserLoginChallengeApi, GetMatchingCrowdedApi, UpsertClientUploadApi)
// and the renumbered map-flag events of the 2.55 data.
type ChuniMatePlus struct {
	*ChuniMate
}

// NewChuniMatePlus builds the MATE PLUS handler on top of MATE.
func NewChuniMatePlus(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniMatePlus {
	p := NewChuniMate(core, gameCfg, data, logger)
	p.Version = chuniconst.VerChunithmMatePlus
	return &ChuniMatePlus{ChuniMate: p}
}

func (v *ChuniMatePlus) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return cmPreviewAs(v.ChuniMate.HandleCmGetUserPreviewApiRequest(ctx, data), "2.55.00")
}

// HandleGetGameMapAreaConditionApiRequest: the 2.55 data drops the mystic
// areas (3230401, 3239201, 3232001-3232005) X-VERSE-X conditioned, and the
// Secret AREA LUMINOUS map (3020815) is now flagged by event 20012 instead
// of 18559. Its first two areas keep the trophy 10122 condition.
func (v *ChuniMatePlus) HandleGetGameMapAreaConditionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	conditions := []any{}
	if events != nil {
		byID := eventsByID(events)
		if e, ok := byID[20012]; ok && e != nil {
			sd := jsonx.Strftime(replaceHMS(eventStart(e)), v.DateTimeFormat)
			cond := mapCond(chuniconst.MapAreaConditionTypeTrophyObtained, 10122, condAnd, sd, "2099-12-31 00:00:00")
			for _, id := range []int64{3232101, 3232102} {
				conditions = append(conditions, jsonx.O("mapAreaId", id, "length", 1, "condition", []any{cond}))
			}
		}
	}
	return jsonx.O("length", len(conditions), "gameMapAreaConditionList", conditions)
}

// HandleGetUserLoginChallengeApiRequest returns the stored
// userLoginChallengeList. The fields are the ones the 2.55 client's
// UserLoginChallenge serializer writes (challengeId, status, count,
// exLoopCount, lastUpdateDate, isValid); NULL columns get neutral defaults.
func (v *ChuniMatePlus) HandleGetUserLoginChallengeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	list := []any{}
	for _, r := range v.Data.Item.GetLoginChallenges(ctx, userID, v.Version) {
		list = append(list, jsonx.O(
			"challengeId", rowGet(r, "challengeId"),
			"status", orDefault(rowGet(r, "status"), int64(0)),
			"count", orDefault(rowGet(r, "count"), int64(0)),
			"exLoopCount", orDefault(rowGet(r, "exLoopCount"), int64(0)),
			"lastUpdateDate", orDefault(rowGet(r, "lastUpdateDate"), "2000-01-01 00:00:00"),
			"isValid", orDefault(rowGet(r, "isValid"), true),
		))
	}
	return jsonx.O("userId", userID, "length", len(list), "userLoginChallengeList", list)
}

// orDefault returns def when v is nil (a NULL column).
func orDefault(v, def any) any {
	if v == nil {
		return def
	}
	return v
}

// HandleGetMatchingCrowdedApiRequest: there is no matchmaking load to
// report, so the server is never crowded.
func (v *ChuniMatePlus) HandleGetMatchingCrowdedApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("crowdedLevel", 0)
}

// HandleUpsertClientUploadApiRequest accepts the client's upload report.
func (v *ChuniMatePlus) HandleUpsertClientUploadApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", "1")
}

// HandleUpsertUserAllApiRequest saves everything MATE saves plus the
// userLoginChallengeList.
func (v *ChuniMatePlus) HandleUpsertUserAllApiRequest(ctx context.Context, data *jsonx.Obj) any {
	resp := v.ChuniMate.HandleUpsertUserAllApiRequest(ctx, data)
	userIDRaw := item(data, "userId")
	if pyInt(userIDRaw)&0x1000000000001 == 0x1000000000001 {
		return resp
	}
	upsert := itemObj(data, "upsertUserAll")
	if upsert != nil && upsert.Has("userLoginChallengeList") {
		userID := argInt(userIDRaw)
		for _, c := range itemList(upsert, "userLoginChallengeList") {
			v.Data.Item.PutLoginChallenge(ctx, userID, v.Version, asDict(c))
		}
	}
	return resp
}
