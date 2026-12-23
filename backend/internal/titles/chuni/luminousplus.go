package chuni

import (
	"context"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
)

// ChuniLuminousPlus is titles/chuni/luminousplus.py ChuniLuminousPlus.
type ChuniLuminousPlus struct {
	*ChuniLuminous
}

// NewChuniLuminousPlus is ChuniLuminousPlus.__init__.
func NewChuniLuminousPlus(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniLuminousPlus {
	p := NewChuniLuminous(core, gameCfg, data, logger)
	p.Version = chuniconst.VerChunithmLuminousPlus
	return &ChuniLuminousPlus{ChuniLuminous: p}
}

func (v *ChuniLuminousPlus) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return cmPreviewAs(v.ChuniLuminous.HandleCmGetUserPreviewApiRequest(ctx, data), "2.25.00")
}

// cMissionList is the shared body of handle_get_user_c_mission_list_api_request
// (LUMINOUS PLUS and VERSE).
func (b *ChuniBase) cMissionList(ctx context.Context, data *jsonx.Obj) any {
	userID := item(data, "userId")
	req := item(data, "userCMissionList")

	missions := []any{}
	for _, mv := range asIter(req) {
		m := asDict(mv)
		userID = item(m, "userId")
		missionID := item(m, "missionId")
		point := item(m, "point")

		mission := b.Data.Item.GetCmission(ctx, argInt(userID), argInt(missionID))
		progress := b.Data.Item.GetCmissionProgress(ctx, argInt(userID), argInt(missionID))

		progressList := []any{}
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
		missions = append(missions, jsonx.O(
			"userId", userID,
			"missionId", missionID,
			"point", point,
			"userCMissionProgressList", progressList,
		))
	}
	return jsonx.O("userId", userID, "userCMissionList", missions)
}

func (v *ChuniLuminousPlus) HandleGetUserCMissionListApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.cMissionList(ctx, data)
}

// replaceHMS is datetime.replace(hour=0, minute=0, second=0) on a naive
// datetime (microseconds are kept).
func replaceHMS(t time.Time) time.Time {
	t = naive(t)
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, t.Nanosecond(), time.UTC)
}

func (v *ChuniLuminousPlus) HandleGetGameMapAreaConditionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	conditions := []any{}
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	if events == nil {
		return jsonx.O("length", len(conditions), "gameMapAreaConditionList", conditions)
	}
	byID := eventsByID(events)
	f := v.DateTimeFormat
	const forever = "2099-12-31 00:00:00"

	mystic := jsonx.O("mapAreaId", 3229601, "length", 0, "mapAreaConditionList", []any{})
	mysticList := []any{}
	mysticAdded := false

	addMystic := func(eventID, mapID, areaID int64) {
		e, ok := byID[eventID]
		if !ok {
			return
		}
		cond := mapCond(chuniconst.MapAreaConditionTypeMapCleared, mapID, condOr,
			jsonx.Strftime(replaceHMS(eventStart(e)), f), forever)
		if !mysticAdded {
			conditions = append(conditions, mystic)
			mysticAdded = true
		}
		mysticList = append(mysticList, cond)
		mystic.Set("length", len(mysticList)).Set("mapAreaConditionList", mysticList)
		conditions = append(conditions, mapArea(areaID, 1, []any{cond}))
	}

	addMystic(15005, 3020704, 3229602)
	addMystic(15306, 3020705, 3229603)
	addMystic(15451, 3020706, 3229604)
	addMystic(15506, 3020707, 3229605)

	if e, ok := byID[15009]; ok {
		sd := jsonx.Strftime(eventStart(e), f)
		conditions = append(conditions, mapArea(3229207, 1, []any{
			mapCond(chuniconst.MapAreaConditionTypeMapCleared, 3020703, condAnd, sd, forever),
		}))
	}

	if e, ok := byID[15032]; ok {
		sd := jsonx.Strftime(eventStart(e), f)
		conditions = append(conditions, mapArea(3229501, 2, []any{
			mapCond(chuniconst.MapAreaConditionTypeMapCleared, 3020704, condAnd, sd, forever),
			mapCond(chuniconst.MapAreaConditionTypeTrophyObtained, 7105, condAnd, sd, forever),
		}))
	}

	if e, ok := byID[15033]; ok {
		sd := jsonx.Strftime(eventStart(e), f)
		conditions = append(conditions, mapArea(3229701, 1, []any{
			mapCond(chuniconst.MapAreaConditionTypeAllJusticeCritical, 260003, condAnd, sd, forever),
		}))
	}

	if e, ok := byID[15512]; ok {
		sd := replaceHMS(eventStart(e))
		rankTypes := []int64{
			chuniconst.MapAreaConditionTypeRankSssp,
			chuniconst.MapAreaConditionTypeRankSss,
			chuniconst.MapAreaConditionTypeRankSs,
			chuniconst.MapAreaConditionTypeRankS,
		}

		taskTrack := []any{
			mapCond(chuniconst.MapAreaConditionTypeMapCleared, 3020707, condAnd, jsonx.Strftime(sd, f), forever),
		}
		for i, typ := range rankTypes {
			start := jsonx.Strftime(sd.Add(days(7*i)), f)
			end := jsonx.Strftime(sd.Add(days(7*(i+1))-time.Second), f)
			taskTrack = append(taskTrack, mapCond(typ, 265103, condAnd, start, end))
		}
		// set iteration order of {3220801, 3220802, 3220803, 3220804}
		areaIDs := []int64{3220801, 3220802, 3220803, 3220804}
		for _, id := range areaIDs {
			conditions = append(conditions, mapArea(id, len(taskTrack), taskTrack))
		}

		forsaken := []any{}
		for i, typ := range rankTypes {
			start := jsonx.Strftime(sd.Add(days(7*i)), f)
			end := jsonx.Strftime(sd.Add(days(7*(i+1))-time.Second), f)
			// set iteration order of {98203, 108603, 247503, 233903}
			for _, cid := range []int64{247503, 108603, 98203, 233903} {
				forsaken = append(forsaken, mapCond(typ, cid, condAnd, start, end))
			}
		}
		after := jsonx.Strftime(sd.Add(days(28)), f)
		for _, id := range areaIDs {
			forsaken = append(forsaken, mapCond(chuniconst.MapAreaConditionTypeMapAreaCleared, id, condAnd, after, forever))
		}
		conditions = append(conditions, mapArea(3220805, len(forsaken), forsaken))
	}

	if e, ok := byID[15254]; ok {
		sd := jsonx.Strftime(replaceHMS(eventStart(e)), f)
		cleared := []any{}
		// set iteration order of {2208801, 2208802, 2208803}
		for _, id := range []int64{2208801, 2208802, 2208803} {
			cleared = append(cleared, mapCond(chuniconst.MapAreaConditionTypeMapAreaCleared, id, condAnd, sd, forever))
		}
		conditions = append(conditions,
			mapArea(2208801, 1, []any{mapCond(chuniconst.MapAreaConditionTypeMapCleared, 2006533, condAnd, sd, forever)}),
			mapArea(2208802, 1, []any{mapCond(chuniconst.MapAreaConditionTypeTrophyEquipped, 7107, condAnd, sd, forever)}),
			mapArea(2208803, 1, []any{mapCond(chuniconst.MapAreaConditionTypeTrophyEquipped, 7104, condAnd, sd, forever)}),
			mapArea(2208804, 2, cleared),
		)
	}

	return jsonx.O("length", len(conditions), "gameMapAreaConditionList", conditions)
}
