package chuni

import (
	"context"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
)

// ChuniLuminous is titles/chuni/luminous.py ChuniLuminous.
type ChuniLuminous struct {
	*ChuniSunPlus
}

// NewChuniLuminous is ChuniLuminous.__init__.
func NewChuniLuminous(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniLuminous {
	p := NewChuniSunPlus(core, gameCfg, data, logger)
	p.Version = chuniconst.VerChunithmLuminous
	return &ChuniLuminous{ChuniSunPlus: p}
}

func (v *ChuniLuminous) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return cmPreviewAs(v.ChuniSunPlus.HandleCmGetUserPreviewApiRequest(ctx, data), "2.20.00")
}

func (v *ChuniLuminous) HandleGetUserCMissionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := item(data, "userId")
	missionID := item(data, "missionId")

	progressList := []any{}
	var point any = 0

	mission := v.Data.Item.GetCmission(ctx, argInt(userID), argInt(missionID))
	progress := v.Data.Item.GetCmissionProgress(ctx, argInt(userID), argInt(missionID))

	if mission != nil && len(progress) > 0 {
		point = rowGet(mission, "point")
		for _, p := range progress {
			progressList = append(progressList, jsonx.O(
				"order", rowGet(p, "order"),
				"stage", rowGet(p, "stage"),
				"progress", rowGet(p, "progress"),
			))
		}
	}

	return jsonx.O(
		"userId", userID,
		"missionId", missionID,
		"point", point,
		"userCMissionProgressList", progressList,
	)
}

func (v *ChuniLuminous) HandleGetUserNetBattleRankingInfoApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := item(data, "userId")
	netBattle := jsonx.New()
	if nb := v.Data.Profile.GetNetBattle(ctx, argInt(userID)); nb != nil {
		netBattle = jsonx.O(
			"isRankUpChallengeFailed", rowGet(nb, "isRankUpChallengeFailed"),
			"highestBattleRankId", rowGet(nb, "highestBattleRankId"),
			"battleIconId", rowGet(nb, "battleIconId"),
			"battleIconNum", rowGet(nb, "battleIconNum"),
			"avatarEffectPoint", rowGet(nb, "avatarEffectPoint"),
		)
	}
	return jsonx.O("userId", userID, "userNetBattleData", netBattle)
}

// mapCond is one mapAreaConditionList entry.
func mapCond(typ, conditionID, ope int64, start, end string) *jsonx.Obj {
	return jsonx.O(
		"type", typ,
		"conditionId", conditionID,
		"logicalOpe", ope,
		"startDate", start,
		"endDate", end,
	)
}

// mapArea is one gameMapAreaConditionList entry.
func mapArea(id int64, length int, conds []any) *jsonx.Obj {
	return jsonx.O("mapAreaId", id, "length", length, "mapAreaConditionList", conds)
}

// eventsByID is {evt["eventId"]: evt for evt in events}; iterating None
// raises TypeError.
func eventsByID(events []db.Row) map[int64]db.Row {
	out := map[int64]db.Row{}
	for _, e := range iterRows(events) {
		out[argInt(rowGet(e, "eventId"))] = e
	}
	return out
}

// eventStart is event["startDate"] as a naive datetime.
func eventStart(evt db.Row) time.Time {
	return naive(asTime(rowGet(evt, "startDate")))
}

const (
	condAnd = chuniconst.MapAreaConditionLogicalOperatorAnd
	condOr  = chuniconst.MapAreaConditionLogicalOperatorOr
)

func (v *ChuniLuminous) HandleGetGameMapAreaConditionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	byID := eventsByID(v.Data.Static.GetEnabledEvents(ctx, v.Version))
	f := v.DateTimeFormat
	conditions := []any{}

	mystic := jsonx.O("mapAreaId", 3229301, "length", 0, "mapAreaConditionList", []any{})
	mysticList := []any{}
	mysticAdded := false

	if e, ok := byID[14029]; ok {
		startDate := jsonx.Strftime(eventStart(e), f)
		missionEnd := "2099-12-31 00:00:00.0"
		if e2, ok := byID[14214]; ok {
			missionEnd = jsonx.Strftime(eventStart(e2).Add(-2*time.Hour), f)
		}
		const forever = "2099-12-31 00:00:00.0"
		trophy := int64(chuniconst.MapAreaConditionTypeTrophyObtained)
		cleared := []any{}
		for x := int64(2206201); x < 2206207; x++ {
			cleared = append(cleared, mapCond(chuniconst.MapAreaConditionTypeMapAreaCleared, x, condAnd, startDate, forever))
		}
		conditions = append(conditions,
			mapArea(2206201, 1, []any{mapCond(trophy, 6832, condAnd, startDate, missionEnd)}),
			mapArea(2206202, 1, []any{mapCond(trophy, 6832, condAnd, startDate, missionEnd)}),
			mapArea(2206203, 1, []any{mapCond(trophy, 6833, condAnd, startDate, forever)}),
			mapArea(2206204, 2, []any{
				mapCond(trophy, 6834, condAnd, startDate, forever),
				mapCond(trophy, 6835, condAnd, startDate, forever),
			}),
			mapArea(2206205, 2, []any{mapCond(trophy, 6836, condAnd, startDate, forever)}),
			mapArea(2206206, 1, []any{mapCond(trophy, 6838, condAnd, startDate, forever)}),
			mapArea(2206207, 6, cleared),
		)
	}

	for _, ep := range []struct{ event, mapID, areaID int64 }{
		{14005, 3020701, 3229302},
		{14251, 3020702, 3229303},
		{14481, 3020703, 3229304},
	} {
		e, ok := byID[ep.event]
		if !ok {
			continue
		}
		startDate := jsonx.Strftime(eventStart(e), f)
		if !mysticAdded {
			conditions = append(conditions, mystic)
			mysticAdded = true
		}
		mysticList = append(mysticList, mapCond(chuniconst.MapAreaConditionTypeMapCleared, ep.mapID, condOr, startDate, "2099-12-31 00:00:00.0"))
		conditions = append(conditions, mapArea(ep.areaID, 1, []any{
			mapCond(chuniconst.MapAreaConditionTypeMapCleared, ep.mapID, condAnd, startDate, "2099-12-31 00:00:00.0"),
		}))
	}
	mystic.Set("length", len(mysticList)).Set("mapAreaConditionList", mysticList)

	if e, ok := byID[14483]; ok {
		sd := replaceHMS(eventStart(e))
		sdStr := jsonx.Strftime(sd, f)
		firstEnd := jsonx.Strftime(sd.Add(days(14)-time.Second), f)

		titleConds := []any{
			mapCond(chuniconst.MapAreaConditionTypeAllJustice, 258103, condAnd, sdStr, firstEnd),
			mapCond(chuniconst.MapAreaConditionTypeAllJustice, 258003, condAnd, sdStr, firstEnd),
			mapCond(chuniconst.MapAreaConditionTypeRankSss, 17304, condAnd, sdStr, firstEnd),
		}
		for i, typ := range []int64{
			chuniconst.MapAreaConditionTypeRankSsp,
			chuniconst.MapAreaConditionTypeRankSp,
			chuniconst.MapAreaConditionTypeRankS,
			chuniconst.MapAreaConditionTypeInvalid,
		} {
			start := jsonx.Strftime(sd.Add(days(14*(i+1))), f)
			if typ != chuniconst.MapAreaConditionTypeInvalid {
				end := jsonx.Strftime(sd.Add(days(14*(i+2))-time.Second), f)
				// set iteration order of {17304, 258003, 258103}
				for _, cid := range []int64{17304, 258003, 258103} {
					titleConds = append(titleConds, mapCond(typ, cid, condAnd, start, end))
				}
			} else {
				titleConds = append(titleConds, mapCond(typ, 0, condAnd, start, "2099-12-31 00:00:00"))
			}
		}
		for id := int64(3229201); id < 3229207; id++ {
			conditions = append(conditions, mapArea(id, len(titleConds), titleConds))
		}

		uf := []any{}
		// set iteration order of {6851, 6853, 6855, 6857, 6858, 6860}
		for _, tid := range []int64{6851, 6853, 6855, 6857, 6858, 6860} {
			uf = append(uf, mapCond(chuniconst.MapAreaConditionTypeTrophyObtained, tid, condAnd, sdStr, "2099-12-31 00:00:00"))
		}
		// set iteration order of {6852, 6854, 6856}
		for _, tid := range []int64{6856, 6852, 6854} {
			uf = append(uf, mapCond(chuniconst.MapAreaConditionTypeTrophyObtained, tid, condAnd, sdStr, firstEnd))
		}
		for i, typ := range []int64{
			chuniconst.MapAreaConditionTypeRankSss,
			chuniconst.MapAreaConditionTypeRankSs,
			chuniconst.MapAreaConditionTypeRankS,
		} {
			start := jsonx.Strftime(sd.Add(days(14*(i+1))), f)
			end := jsonx.Strftime(sd.Add(days(14*(i+2))-time.Second), f)
			// set iteration order of {109403, 212103, 244203}
			for _, cid := range []int64{109403, 244203, 212103} {
				uf = append(uf, mapCond(typ, cid, condAnd, start, end))
			}
		}
		conditions = append(conditions, mapArea(3229207, len(uf), uf))
	}

	return jsonx.O("length", len(conditions), "gameMapAreaConditionList", conditions)
}
