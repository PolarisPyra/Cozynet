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

// generateLinkedCourseLevels is xverse.py generate_course_levels.
func generateLinkedCourseLevels(startDate time.Time, courseIDs []int64, layout string) *jsonx.Obj {
	if len(courseIDs) > 6 {
		raise("ValueError", "Expected at most 6 Linked VERSE course IDs")
	}
	startDate = time.Date(startDate.Year(), startDate.Month(), startDate.Day(), 7, 0, 0, 0, time.UTC)
	deltas := []int{0, 7, 7, 7, 7, 7}
	sum := func(n int) int {
		s := 0
		for _, d := range deltas[:n] {
			s += d
		}
		return s
	}
	now := naive(time.Now().UTC())

	for i, courseID := range courseIDs {
		periodStart := startDate.Add(days(sum(i + 1)))
		var periodEnd time.Time
		if i < len(courseIDs)-1 {
			periodEnd = startDate.Add(days(sum(i + 2)))
		} else {
			periodEnd = time.Date(2099, 12, 31, 23, 59, 59, 0, time.UTC)
		}
		if !periodStart.After(now) && !now.After(periodEnd) {
			return jsonx.O(
				"courseId", courseID,
				"startDate", jsonx.Strftime(periodStart, layout),
				"endDate", jsonx.Strftime(periodEnd, layout),
			)
		}
	}
	return jsonx.O(
		"courseId", courseIDs[len(courseIDs)-1],
		"startDate", jsonx.Strftime(startDate, layout),
		"endDate", "2099-12-31 23:59:59",
	)
}

// addLinkedGateOpenedByMap is xverse.py add_linked_gate_opened_by_map.
func addLinkedGateOpenedByMap(conditions []any, byID map[int64]db.Row, eventID, linkedVerseID, mapID int64, layout string) []any {
	e, ok := byID[eventID]
	if !ok || e == nil {
		return conditions
	}
	return append(conditions, jsonx.O(
		"linkedVerseId", linkedVerseID,
		"length", 1,
		"conditionList", []any{
			mapCond(chuniconst.MapAreaConditionTypeMapCleared, mapID, condAnd,
				jsonx.Strftime(eventStart(e), layout), "2099-12-31 23:59:59"),
		},
	))
}

// ChuniXVerse is titles/chuni/xverse.py ChuniXVerse.
type ChuniXVerse struct {
	*ChuniVerse
}

// NewChuniXVerse is ChuniXVerse.__init__.
func NewChuniXVerse(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniXVerse {
	p := NewChuniVerse(core, gameCfg, data, logger)
	p.Version = chuniconst.VerChunithmXVerse
	return &ChuniXVerse{ChuniVerse: p}
}

func (v *ChuniXVerse) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return cmPreviewAs(v.ChuniVerse.HandleCmGetUserPreviewApiRequest(ctx, data), "2.35.00")
}

func (v *ChuniXVerse) HandleCmGetUserDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.cmUserData(ctx, data, "id", "user", "version")
}

func (v *ChuniXVerse) HandleGetUserDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.userData(ctx, data, "id", "user", "version")
}

func (v *ChuniXVerse) HandleGetUserCMissionListApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	rows := v.Data.Item.GetCmissionsAndProgress(ctx, userID)
	missions := []any{}

	// itertools.groupby over consecutive rows with equal missionId
	var cur *jsonx.Obj
	var curKey any
	var progress []any
	flush := func() {
		if cur != nil {
			cur.Set("userCMissionProgressList", progress)
			missions = append(missions, cur)
		}
	}
	for i, row := range rows {
		key := rowGet(row, "missionId")
		if i == 0 || !pyEq(key, curKey) {
			flush()
			curKey = key
			progress = []any{}
			cur = jsonx.O(
				"userId", userID,
				"missionId", key,
				"point", 0,
				"userCMissionProgressList", progress,
			)
		}
		cur.Set("point", rowGet(row, "point"))
		progress = append(progress, jsonx.O(
			"order", rowGet(row, "order"),
			"stage", rowGet(row, "stage"),
			"progress", rowGet(row, "progress"),
		))
	}
	flush()

	return jsonx.O("userId", userID, "userCMissionList", missions)
}

func (v *ChuniXVerse) HandleGetGameMapAreaConditionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	if events == nil {
		return jsonx.O("length", 0, "gameMapAreaConditionList", []any{})
	}
	m := newMystic(eventsByID(events), v.DateTimeFormat, 3239201)
	m.add(17021, 3020803, 3239202)
	m.add(17104, 3020804, 3239203)
	m.add(17208, 3020805, 3239204)
	m.add(17304, 3020806, 3239205)
	m.add(17407, 3020807, 3239206)
	m.add(17483, 3020808, 3239207)
	return jsonx.O("length", len(m.conditions), "gameMapAreaConditionList", m.conditions)
}

// xverseCourseLevels is the X-VERSE Linked GATE course schedule.
var xverseCourseLevels = []struct {
	event   int64
	courses []int64
}{
	{17042, []int64{500001, 500002, 500003, 500004, 500005}},
	{17106, []int64{500101, 500102, 500103, 500104, 500105}},
	{17210, []int64{500201, 500202, 500203, 500204, 500205}},
	{17306, []int64{500301, 500302, 500303, 500304, 500305}},
	{17409, []int64{500401, 500402, 500403, 500404, 500405}},
	{17485, []int64{500501, 500502, 500503, 500504, 500505}},
}

func (v *ChuniXVerse) HandleGetGameCourseLevelApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	if events == nil {
		return jsonx.O("length", 0, "gameCourseLevelList", []any{})
	}
	byID := eventsByID(events)
	list := []any{}
	for _, c := range xverseCourseLevels {
		if e, ok := byID[c.event]; ok && e != nil {
			list = append(list, generateLinkedCourseLevels(midnight(eventStart(e)), c.courses, v.DateTimeFormat))
		}
	}
	return jsonx.O("length", len(list), "gameCourseLevelList", list)
}

func (v *ChuniXVerse) HandleGetGameLVConditionOpenApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	if events == nil {
		return jsonx.O("length", 0, "gameLinkedVerseConditionOpenList", []any{})
	}
	byID := eventsByID(events)
	f := v.DateTimeFormat
	conditions := []any{}
	conditions = addLinkedGateOpenedByMap(conditions, byID, 17042, 10001, 3020803, f)
	conditions = addLinkedGateOpenedByMap(conditions, byID, 17106, 10002, 3020804, f)
	conditions = addLinkedGateOpenedByMap(conditions, byID, 17210, 10003, 3020805, f)
	conditions = addLinkedGateOpenedByMap(conditions, byID, 17306, 10004, 3020806, f)
	conditions = addLinkedGateOpenedByMap(conditions, byID, 17409, 10005, 3020807, f)
	conditions = addLinkedGateOpenedByMap(conditions, byID, 17485, 10006, 3020808, f)
	return jsonx.O("length", len(conditions), "gameLinkedVerseConditionOpenList", conditions)
}

// lvUnlock is one Linked VERSE unlock condition (event, linkedVerseId, type,
// conditionList).
type lvUnlock struct {
	event, linkedVerseID, typ int64
	conditionList             string
}

var xverseLVUnlocks = []lvUnlock{
	{17042, 10001, chuniconst.LinkedVerseUnlockConditionTypePlaySongs, "59;79;148;71;75;140;163;80;51;64;65;74;95;67;53;100;108;107;105;82;76;141;63;147;69;151;70;101;152;180"},
	{17106, 10002, chuniconst.LinkedVerseUnlockConditionTypeCourseClearAndClassEmblem, "1_2_3_4_5_6"},
	{17210, 10003, chuniconst.LinkedVerseUnlockConditionTypeTrophyObtained, "9718"},
	{17306, 10004, chuniconst.LinkedVerseUnlockConditionTypePlaySongsInFavorite, "712;777"},
	{17409, 10005, chuniconst.LinkedVerseUnlockConditionTypeClearTeamCourseWithCharacterOfMinimumRank, "26"},
	{17485, 10006, chuniconst.LinkedVerseUnlockConditionTypePlaySongs, "180_384_2355;407_2353;788_629_600;2704;2050_2354"},
}

// lvUnlockCondition is one gameLinkedVerseConditionUnlockList entry.
func lvUnlockCondition(linkedVerseID, typ int64, condList, start string) *jsonx.Obj {
	return jsonx.O(
		"linkedVerseId", linkedVerseID,
		"length", 1,
		"conditionList", []any{jsonx.O(
			"type", typ,
			"conditionList", condList,
			"logicalOpe", condAnd,
			"startDate", start,
			"endDate", "2099-12-31 00:00:00",
		)},
	)
}

func (v *ChuniXVerse) HandleGetGameLVConditionUnlockApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	if events == nil {
		return jsonx.O("length", 0, "gameLinkedVerseConditionUnlockList", []any{})
	}
	byID := eventsByID(events)
	conditions := []any{}
	for _, u := range xverseLVUnlocks {
		if e, ok := byID[u.event]; ok && e != nil {
			conditions = append(conditions, lvUnlockCondition(u.linkedVerseID, u.typ, u.conditionList,
				jsonx.Strftime(eventStart(e), v.DateTimeFormat)))
		}
	}
	return jsonx.O("length", len(conditions), "gameLinkedVerseConditionUnlockList", conditions)
}

func (v *ChuniXVerse) HandleGetUserLVApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	rows := v.Data.Profile.GetLinkedVerse(ctx, userID)
	list := []any{}
	if rows != nil {
		list = stripRows(rows, "id", "user")
	}
	return jsonx.O("userId", userID, "userLinkedVerseList", list)
}

func (v *ChuniXVerse) HandleBeginRaidMatchingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.ChuniVerse.HandleBeginMatchingApiRequest(ctx, data)
}

func (v *ChuniXVerse) HandleEndRaidMatchingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.ChuniVerse.HandleEndMatchingApiRequest(ctx, data)
}

func (v *ChuniXVerse) HandleGetRaidMatchingStateApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.ChuniVerse.HandleGetMatchingStateApiRequest(ctx, data)
}
