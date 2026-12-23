package chuni

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
)

// ChuniXVerseX is titles/chuni/xversex.py ChuniXVerseX.
type ChuniXVerseX struct {
	*ChuniXVerse
}

// NewChuniXVerseX is ChuniXVerseX.__init__.
func NewChuniXVerseX(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniXVerseX {
	p := NewChuniXVerse(core, gameCfg, data, logger)
	p.Version = chuniconst.VerChunithmXVerseX
	return &ChuniXVerseX{ChuniXVerse: p}
}

func (v *ChuniXVerseX) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return cmPreviewAs(v.ChuniXVerse.HandleCmGetUserPreviewApiRequest(ctx, data), "2.45.00")
}

func (v *ChuniXVerseX) HandleGetGameMapAreaConditionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	if events == nil {
		return jsonx.O("length", 0, "gameMapAreaConditionList", []any{})
	}
	byID := eventsByID(events)
	m := newMystic(byID, v.DateTimeFormat, 3232001)
	m.add(18080, 3020810, 3232002)
	m.add(18405, 3020811, 3232003)
	m.add(18552, 3020812, 3232004)
	m.add(18682, 3020813, 3232005)

	if e, ok := byID[18559]; ok && e != nil {
		sd := jsonx.Strftime(replaceHMS(eventStart(e)), v.DateTimeFormat)
		cond := mapCond(chuniconst.MapAreaConditionTypeTrophyObtained, 10122, condAnd, sd, "2099-12-31 00:00:00")
		// Python uses the key "condition" here (not "mapAreaConditionList").
		for _, id := range []int64{3232101, 3232102} {
			m.conditions = append(m.conditions, jsonx.O("mapAreaId", id, "length", 1, "condition", []any{cond}))
		}
	}
	return jsonx.O("length", len(m.conditions), "gameMapAreaConditionList", m.conditions)
}

// xversexCourseLevels extends the X-VERSE schedule; 18686 adds two courses.
var xversexCourseLevels = append(append([]struct {
	event   int64
	courses []int64
}{}, xverseCourseLevels...), []struct {
	event   int64
	courses []int64
}{
	{18081, []int64{500601, 500602, 500603, 500604, 500605}},
	{18406, []int64{500701, 500702, 500703, 500704, 500705}},
	{18553, []int64{500801, 500802, 500803, 500804, 500805}},
	{18683, []int64{500901, 500902, 500903, 500904, 500905}},
	{18685, []int64{501001, 501002, 501003, 501004, 501005}},
	{18684, []int64{501101, 501102, 501103, 501104, 501105, 501106}},
	{18686, []int64{501201, 501202, 501203, 501204, 501205, 501206}},
	{18686, []int64{501301, 501302, 501303, 501304, 501305, 501306}},
}...)

func (v *ChuniXVerseX) HandleGetGameCourseLevelApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	if events == nil {
		return jsonx.O("length", 0, "gameCourseLevelList", []any{})
	}
	byID := eventsByID(events)
	list := []any{}
	for _, c := range xversexCourseLevels {
		if e, ok := byID[c.event]; ok && e != nil {
			list = append(list, generateLinkedCourseLevels(midnight(eventStart(e)), c.courses, v.DateTimeFormat))
		}
	}
	return jsonx.O("length", len(list), "gameCourseLevelList", list)
}

// gateCleared is a type-31 condition list over conditionIds [from, to).
func gateCleared(from, to int64, start string) []any {
	out := []any{}
	for id := from; id < to; id++ {
		out = append(out, mapCond(31, id, condAnd, start, "2099-12-31 23:59:59"))
	}
	return out
}

func (v *ChuniXVerseX) HandleGetGameLVConditionOpenApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	if events == nil {
		return jsonx.O("length", 0, "gameLinkedVerseConditionOpenList", []any{})
	}
	byID := eventsByID(events)
	f := v.DateTimeFormat
	conditions := []any{}
	for _, g := range []struct{ event, lv, mapID int64 }{
		{17042, 10001, 3020803},
		{17106, 10002, 3020804},
		{17210, 10003, 3020805},
		{17306, 10004, 3020806},
		{17409, 10005, 3020807},
		{17485, 10006, 3020808},
		{18081, 10007, 3020810},
		{18406, 10008, 3020811},
		{18553, 10009, 3020812},
		{18683, 10010, 3020813},
	} {
		conditions = addLinkedGateOpenedByMap(conditions, byID, g.event, g.lv, g.mapID, f)
	}

	if e, ok := byID[18685]; ok && e != nil {
		conditions = append(conditions, jsonx.O(
			"linkedVerseId", 10011,
			"length", 10,
			"conditionList", gateCleared(10001, 10011, jsonx.Strftime(eventStart(e), f)),
		))
	}
	if e, ok := byID[18684]; ok && e != nil {
		list := gateCleared(10001, 10012, jsonx.Strftime(eventStart(e), f))
		conditions = append(conditions, jsonx.O(
			"linkedVerseId", 10012,
			"length", len(list),
			"conditionList", list,
		))
	}
	if e, ok := byID[18686]; ok && e != nil {
		sd := jsonx.Strftime(eventStart(e), f)
		conditions = append(conditions,
			jsonx.O("linkedVerseId", 10013, "length", 1, "conditionList", gateCleared(10012, 10013, sd)),
			jsonx.O("linkedVerseId", 10014, "length", 1, "conditionList", gateCleared(10013, 10014, sd)),
		)
	}
	return jsonx.O("length", len(conditions), "gameLinkedVerseConditionOpenList", conditions)
}

var xversexLVUnlocks = append(append([]lvUnlock{}, xverseLVUnlocks...), []lvUnlock{
	{18081, 10007, chuniconst.LinkedVerseUnlockConditionTypeAvatarAccessoryEquipped, "6104401;6204401;6704401"},
	// I'm so Happy, U&iVERSE, RELOAD, Mutation, Stardust:RAY
	{18406, 10008, chuniconst.LinkedVerseUnlockConditionTypePlaySongsInOnlineBattle, "2597;2556;2326;2327;2266"},
	// Secret AREA: LUMINOUS
	{18553, 10009, chuniconst.LinkedVerseUnlockConditionTypeMapCleared, "3020815"},
	// Lock-on Rush, Theatore Creatore, Crossmythos Rhapsodia
	{18683, 10010, chuniconst.LinkedVerseUnlockConditionTypePlaySongsInRecommendedFolder, "2802;2705;2712"},
	{18685, 10011, 31, "10001;10002;10003;10004;10005;10006;10007;10008;10009;10010"},
	{18684, 10012, chuniconst.LinkedVerseUnlockConditionTypePlaySongs, "2968;2969;2970;2971;2972;2973;2974;2975;2976;2977;2978"},
	{18686, 10013, chuniconst.LinkedVerseUnlockConditionTypeLinkedGateClearedSpecial, "10012"},
	{18686, 10014, chuniconst.LinkedVerseUnlockConditionTypeLinkedGateClearedSpecial, "10013"},
}...)

func (v *ChuniXVerseX) HandleGetGameLVConditionUnlockApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := v.Data.Static.GetEnabledEvents(ctx, v.Version)
	if events == nil {
		return jsonx.O("length", 0, "gameLinkedVerseConditionUnlockList", []any{})
	}
	byID := eventsByID(events)
	conditions := []any{}
	for _, u := range xversexLVUnlocks {
		if e, ok := byID[u.event]; ok && e != nil {
			conditions = append(conditions, lvUnlockCondition(u.linkedVerseID, u.typ, u.conditionList,
				jsonx.Strftime(eventStart(e), v.DateTimeFormat)))
		}
	}
	return jsonx.O("length", len(conditions), "gameLinkedVerseConditionUnlockList", conditions)
}
