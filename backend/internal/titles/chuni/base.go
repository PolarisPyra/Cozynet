package chuni

import (
	"context"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
)

// ChuniBase is titles/chuni/base.py ChuniBase, the handler class of the
// original CHUNITHM and the root of every version class. Version classes
// embed their parent, so a handler a version does not override is the
// parent's (Python inheritance); a Python super() call is an explicit call
// of the parent's method. Version and DateTimeFormat live here and are set
// by the leaf constructor, like self.version in Python.
type ChuniBase struct {
	CoreCfg        *config.Core
	GameCfg        *ChuniConfig
	Data           *chunidb.Data
	Logger         *logging.Logger
	DateTimeFormat string
	Game           string
	Version        int64
}

// NewChuniBase is ChuniBase.__init__.
func NewChuniBase(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniBase {
	return &ChuniBase{
		CoreCfg:        core,
		GameCfg:        gameCfg,
		Data:           data,
		Logger:         logger,
		DateTimeFormat: "%Y-%m-%d %H:%M:%S",
		Game:           chuniconst.GameCode,
		Version:        chuniconst.VerChunithm,
	}
}

// ---------------------------------------------------------------------------
// small helpers shared by the version classes

// argInt converts a raw request value that Python passed straight to a
// database call (where MySQL coerced it). Values that cannot be an integer
// raise TypeError, the closest working behaviour to the failed query.
func argInt(v any) int64 {
	if n, ok := jsonx.IntOK(v); ok {
		return n
	}
	raise("TypeError", "cannot use %T %v as an integer query parameter", v, v)
	return 0
}

// i64p returns a pointer to n (an optional database parameter).
func i64p(n int64) *int64 { return &n }

// floorDiv and floorMod are Python's // and % on ints.
func floorDiv(a, b int64) int64 {
	q := a / b
	if (a%b != 0) && ((a < 0) != (b < 0)) {
		q--
	}
	return q
}

func floorMod(a, b int64) int64 {
	m := a % b
	if m != 0 && ((m < 0) != (b < 0)) {
		m += b
	}
	return m
}

// naive drops the zone of t and keeps its wall clock, so that adding
// durations works like arithmetic on a naive Python datetime.
func naive(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), t.Second(), t.Nanosecond(), time.UTC)
}

// asTime is a datetime value from a row; anything else raises TypeError.
func asTime(v any) time.Time {
	t, ok := v.(time.Time)
	if !ok {
		raise("TypeError", "expected datetime, got %T", v)
	}
	return t
}

// midnight is dt.replace(hour=0, minute=0, second=0, microsecond=0) on a
// naive datetime.
func midnight(t time.Time) time.Time {
	t = naive(t)
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// days is timedelta(days=n).
func days(n int) time.Duration { return time.Duration(n) * 24 * time.Hour }

// jst is pytz.timezone("Asia/Tokyo").
func jst() *time.Location {
	if loc, err := time.LoadLocation("Asia/Tokyo"); err == nil {
		return loc
	}
	return time.FixedZone("JST", 9*3600)
}

// rowsOrNone is a List[Row] put into a response as-is: None stays null.
func rowsOrNone(rows []db.Row) any {
	if rows == nil {
		return nil
	}
	return objList(rows)
}

// optionInt is int(await self.data.cozynet.get_option(user, key) or 0).
func optionInt(v *string) int64 {
	if v == nil || *v == "" {
		return 0
	}
	return pyInt(*v)
}

// objsOf turns a request list into the list of dicts a put_* method takes.
func objsOf(v any) []*jsonx.Obj {
	l := asIter(v)
	out := make([]*jsonx.Obj, len(l))
	for i, e := range l {
		out[i] = asDict(e)
	}
	return out
}

// parseHourMinute is datetime.strptime(s, "%H:%M"): hour and minute with
// one or two digits each, nothing else.
func parseHourMinute(s string) (int, int) {
	parts := strings.Split(s, ":")
	bad := func() {
		raise("ValueError", "time data %q does not match format '%%H:%%M'", s)
	}
	if len(parts) != 2 {
		bad()
	}
	vals := [2]int{}
	for i, p := range parts {
		if len(p) < 1 || len(p) > 2 {
			bad()
		}
		for _, c := range p {
			if c < '0' || c > '9' {
				bad()
			}
		}
		vals[i], _ = strconv.Atoi(p)
	}
	if vals[0] > 23 || vals[1] > 59 {
		bad()
	}
	return vals[0], vals[1]
}

// rebootTimes is the reboot window computation of the game setting
// handlers, formatted with layout.
func (b *ChuniBase) rebootTimes(layout string) (string, string) {
	now := time.Now().In(jst())
	start, end := b.CoreCfg.Title.RebootStartTime(), b.CoreCfg.Title.RebootEndTime()
	if start == "" || end == "" {
		s := now.Add(-3 * time.Hour)
		e := now.Add(-2 * time.Hour)
		s = time.Date(s.Year(), s.Month(), s.Day(), s.Hour(), 0, 0, 0, s.Location())
		e = time.Date(e.Year(), e.Month(), e.Day(), e.Hour(), 0, 0, 0, e.Location())
		return jsonx.Strftime(s, layout), jsonx.Strftime(e, layout)
	}
	sh, sm := parseHourMinute(start)
	eh, em := parseHourMinute(end)
	s := time.Date(now.Year(), now.Month(), now.Day(), sh, sm, 0, 0, now.Location())
	e := time.Date(now.Year(), now.Month(), now.Day(), eh, em, 0, 0, now.Location())
	return jsonx.Strftime(s, layout), jsonx.Strftime(e, layout)
}

// stripRows is [row._asdict() minus keys for row in rows].
func stripRows(rows []db.Row, keys ...string) []any {
	out := make([]any, 0, len(rows))
	for _, r := range rows {
		tmp := asdict(r)
		pop(tmp, keys...)
		out = append(out, tmp)
	}
	return out
}

// iterRows raises TypeError when Python would iterate None.
func iterRows(rows []db.Row) []db.Row {
	if rows == nil {
		raise("TypeError", "'NoneType' object is not iterable")
	}
	return rows
}

// ---------------------------------------------------------------------------
// handlers

// HandleGameLoginApiRequest handles the login bonus and ticket stock logic.
func (b *ChuniBase) HandleGameLoginApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := argInt(item(data, "userId"))

	if st := b.GameCfg.Mods.StockTickets(); st != nil && *st != "" {
		for _, ticket := range strings.Split(*st, ",") {
			b.Data.Item.PutItem(ctx, userID, jsonx.O(
				"itemId", strings.TrimSpace(ticket),
				"itemKind", 5,
				"stock", b.GameCfg.Mods.StockCount(),
				"isValid", true,
			))
		}
	}

	if !b.GameCfg.Mods.UseLoginBonus() {
		return jsonx.O("returnCode", 1)
	}

	presets := iterRows(b.Data.Static.GetLoginBonusPresets(ctx, b.Version, true))
	for _, preset := range presets {
		presetID := argInt(rowGet(preset, "presetId"))
		ulb := b.Data.Item.GetLoginBonus(ctx, userID, b.Version, presetID)
		if ulb == nil {
			b.Data.Item.PutLoginBonus(ctx, userID, b.Version, presetID, nil)
			ulb = b.Data.Item.GetLoginBonus(ctx, userID, b.Version, presetID)
		}

		if jsonx.Truthy(rowGet(ulb, "isFinished")) {
			continue
		}

		last := asTime(rowGet(ulb, "lastUpdateDate"))
		now := time.Now()
		if naive(last).Before(naive(now).Add(-24 * time.Hour)) {
			bonusCount := argInt(rowGet(ulb, "bonusCount")) + 1
			lastUpdate := now

			all := b.Data.Static.GetLoginBonus(ctx, b.Version, presetID)
			if len(all) < 1 {
				b.Logger.Warnf("No bonus entries found for bonus preset %v", rowGet(preset, "presetId"))
				continue
			}

			maxNeeded := argInt(rowGet(all[0], "needLoginDayCount"))
			isFinished := false
			if bonusCount > maxNeeded {
				if presetID < 3000 {
					bonusCount = 1
				} else {
					isFinished = true
				}
			}

			loginItem := b.Data.Static.GetLoginBonusByRequiredDays(ctx, b.Version, presetID, bonusCount)
			if loginItem != nil {
				b.Data.Item.PutItem(ctx, userID, jsonx.O(
					"itemId", rowGet(loginItem, "presentId"),
					"itemKind", 6,
					"stock", rowGet(loginItem, "itemNum"),
					"isValid", true,
				))
			}

			b.Data.Item.PutLoginBonus(ctx, userID, b.Version, presetID, jsonx.O(
				"bonusCount", bonusCount,
				"lastUpdateDate", lastUpdate,
				"isWatched", false,
				"isFinished", isFinished,
			))
		}
	}

	return jsonx.O("returnCode", 1)
}

func (b *ChuniBase) HandleGameLogoutApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1)
}

func (b *ChuniBase) HandleGetGameChargeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	list := b.Data.Static.GetEnabledCharges(ctx, b.Version)
	if len(list) == 0 {
		return jsonx.O("length", 0, "gameChargeList", []any{})
	}
	charges := []any{}
	for x, c := range list {
		charges = append(charges, jsonx.O(
			"orderId", x,
			"chargeId", rowGet(c, "chargeId"),
			"price", 1,
			"startDate", "2017-12-05 07:00:00.0",
			"endDate", "2099-12-31 00:00:00.0",
			"salePrice", 1,
			"saleStartDate", "2017-12-05 07:00:00.0",
			"saleEndDate", "2099-12-31 00:00:00.0",
		))
	}
	return jsonx.O("length", len(charges), "gameChargeList", charges)
}

func (b *ChuniBase) HandleGetGameEventApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := b.Data.Static.GetEnabledEvents(ctx, b.Version)
	if len(events) == 0 {
		b.Logger.Warnf("No enabled events, did you run the reader?")
		return jsonx.O("type", item(data, "type"), "length", 0, "gameEventList", []any{})
	}
	list := []any{}
	for _, e := range events {
		list = append(list, jsonx.O(
			"id", rowGet(e, "eventId"),
			"type", rowGet(e, "type"),
			"startDate", strftime(rowGet(e, "startDate"), "%Y-%m-%d %H:%M:%S"),
			"endDate", "2099-12-31 00:00:00",
		))
	}
	return jsonx.O("type", item(data, "type"), "length", len(list), "gameEventList", list)
}

func (b *ChuniBase) HandleGetGameIdlistApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("type", item(data, "type"), "length", 0, "gameIdlistList", []any{})
}

func (b *ChuniBase) HandleGetGameMessageApiRequest(ctx context.Context, data *jsonx.Obj) any {
	msg := b.GameCfg.Server.NewsMsg()
	if msg == "" {
		msg = "Welcome to " + b.CoreCfg.Server.Name() + " network!"
	}
	return jsonx.O(
		"type", item(data, "type"),
		"length", 1,
		"gameMessageList", []any{jsonx.O(
			"id", 1,
			"type", 1,
			"message", msg,
			"startDate", "2017-12-05 07:00:00.0",
			"endDate", "2099-12-31 00:00:00.0",
		)},
	)
}

func (b *ChuniBase) HandleGetGameRankingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rankings := b.Data.Score.GetRankings(ctx, b.Version)
	return jsonx.O("type", item(data, "type"), "gameRankingList", rowsOrNone(rankings))
}

func (b *ChuniBase) HandleGetGameSaleApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("type", item(data, "type"), "length", 0, "gameSaleList", []any{})
}

// gameSetting is the base handle_get_game_setting_api_request response with
// the dataVersion the Plus..Paradise overrides changed.
func (b *ChuniBase) gameSetting(dataVersion string) *jsonx.Obj {
	start, end := b.rebootTimes(b.DateTimeFormat)
	return jsonx.O(
		"gameSetting", jsonx.O(
			"dataVersion", dataVersion,
			"isMaintenance", "false",
			"requestInterval", 300,
			"rebootStartTime", start,
			"rebootEndTime", end,
			"isBackgroundDistribute", "false",
			"maxCountCharacter", 700,
			"maxCountItem", 2200,
			"maxCountMusic", 100,
		),
		"isDumpUpload", "false",
		"isAou", "false",
	)
}

func (b *ChuniBase) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return b.gameSetting("1.00.00")
}

func (b *ChuniBase) HandleGetUserActivityApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rows := iterRows(b.Data.Profile.GetProfileActivity(ctx, argInt(item(data, "userId")), argInt(item(data, "kind")), i64p(25)))
	list := []any{}
	for _, a := range rows {
		tmp := asdict(a)
		pop(tmp, "user")
		tmp.Set("id", item(tmp, "activityId"))
		pop(tmp, "activityId")
		list = append(list, tmp)
	}
	return jsonx.O(
		"userId", item(data, "userId"),
		"length", len(list),
		"kind", pyInt(item(data, "kind")),
		"userActivityList", list,
	)
}

// pagedRows is the shared get_user_character / get_user_course paging.
func pagedNext(rowCount int, nextIdx, maxCt int64) int64 {
	if int64(rowCount) > maxCt {
		return nextIdx + maxCt
	}
	return -1
}

// headRows is rows[:n] with Python slice semantics (n may be negative).
func headRows(rows []db.Row, n int64) []db.Row {
	l := int64(len(rows))
	if n < 0 {
		n += l
		if n < 0 {
			n = 0
		}
	}
	if n > l {
		n = l
	}
	return rows[:n]
}

func (b *ChuniBase) HandleGetUserCharacterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	nextIdx := pyInt(item(data, "nextIndex"))
	maxCt := pyInt(item(data, "maxCount"))

	rows := b.Data.Item.GetCharacters(ctx, userID, i64p(maxCt+1), i64p(nextIdx))
	if len(rows) == 0 {
		return jsonx.O("userId", userID, "length", 0, "nextIndex", -1, "userCharacterList", []any{})
	}
	list := stripRows(headRows(rows, maxCt), "id", "user")
	return jsonx.O(
		"userId", userID,
		"length", len(list),
		"nextIndex", pagedNext(len(rows), nextIdx, maxCt),
		"userCharacterList", list,
	)
}

func (b *ChuniBase) HandleGetUserMateApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	rows := b.Data.Item.GetAllMates(ctx, userID)
	list := []any{}
	for _, row := range rows {
		tmp := asdict(row)
		pop(tmp, "id", "user", "version")
		for _, k := range []string{"mateId", "playCount", "enterGardenCount", "friendshipLevel", "totalFriendshipExp", "totalUsePoint"} {
			tmp.Set(k, pyInt(item(tmp, k)))
		}
		tmp.Set("isValid", jsonx.Truthy(item(tmp, "isValid")))
		list = append(list, tmp)
	}
	return jsonx.O("userId", userID, "length", len(list), "userMateList", list)
}

func (b *ChuniBase) HandleGetUserChargeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rows := iterRows(b.Data.Profile.GetProfileCharge(ctx, argInt(item(data, "userId"))))
	list := stripRows(rows, "id", "user")
	return jsonx.O("userId", item(data, "userId"), "length", len(list), "userChargeList", list)
}

func (b *ChuniBase) HandleGetUserRecentPlayerApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", item(data, "userId"), "length", 0, "userRecentPlayerList", []any{})
}

func (b *ChuniBase) HandleGetUserCourseApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	nextIdx := pyInt(item(data, "nextIndex"))
	maxCt := pyInt(item(data, "maxCount"))

	rows := b.Data.Score.GetCourses(ctx, userID, i64p(maxCt+1), i64p(nextIdx))
	if len(rows) == 0 {
		return jsonx.O("userId", userID, "length", 0, "nextIndex", -1, "userCourseList", []any{})
	}
	list := stripRows(headRows(rows, maxCt), "user", "id")
	return jsonx.O(
		"userId", item(data, "userId"),
		"length", len(list),
		"nextIndex", pagedNext(len(rows), nextIdx, maxCt),
		"userCourseList", list,
	)
}

// userData is handle_get_user_data_api_request with the popped columns of
// the version (the Verse and X-Verse overrides pop fewer).
func (b *ChuniBase) userData(ctx context.Context, data *jsonx.Obj, popKeys ...string) any {
	p := b.Data.Profile.GetProfileData(ctx, argInt(item(data, "userId")), b.Version)
	if p == nil {
		return jsonx.New()
	}
	profile := asdict(p)
	pop(profile, popKeys...)
	return jsonx.O("userId", item(data, "userId"), "userData", profile)
}

func (b *ChuniBase) HandleGetUserDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return b.userData(ctx, data, "id", "user", "version", "trophyIdSub1", "trophyIdSub2", "stageId")
}

func (b *ChuniBase) HandleGetUserDataExApiRequest(ctx context.Context, data *jsonx.Obj) any {
	p := b.Data.Profile.GetProfileDataEx(ctx, argInt(item(data, "userId")), b.Version)
	if p == nil {
		return jsonx.New()
	}
	profile := asdict(p)
	pop(profile, "id", "user", "version")
	return jsonx.O("userId", item(data, "userId"), "userDataEx", profile)
}

func (b *ChuniBase) HandleGetUserDuelApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rows := b.Data.Item.GetDuels(ctx, argInt(item(data, "userId")))
	if rows == nil {
		return jsonx.New()
	}
	list := stripRows(rows, "id", "user")
	return jsonx.O("userId", item(data, "userId"), "length", len(list), "userDuelList", list)
}

func (b *ChuniBase) HandleGetUserRivalDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	p := b.Data.Profile.GetRival(ctx, argInt(item(data, "rivalId")))
	if p == nil {
		return jsonx.New()
	}
	rival := jsonx.O("rivalId", rowGet(p, "user"), "rivalName", rowGet(p, "userName"))
	return jsonx.O("userId", item(data, "userId"), "userRivalData", rival)
}

// groupByMusic is itertools.groupby(rows, key=musicId) over the asdict'ed
// rows, stopping once maxCt groups were built (the break in the loop).
// It returns the groups and the number of rows they hold.
func groupByMusic(rows []db.Row, maxCt int64) ([][]*jsonx.Obj, int) {
	var groups [][]*jsonx.Obj
	count := 0
	for i := 0; i < len(rows); {
		key := rowGet(rows[i], "musicId")
		var g []*jsonx.Obj
		j := i
		for ; j < len(rows) && pyEq(rowGet(rows[j], "musicId"), key); j++ {
			g = append(g, asdict(rows[j]))
		}
		i = j
		groups = append(groups, g)
		count += len(g)
		if int64(len(groups)) >= maxCt {
			break
		}
	}
	return groups, count
}

func (b *ChuniBase) HandleGetUserRivalMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	rivalID := pyInt(item(data, "rivalId"))
	nextIdx := pyInt(item(data, "nextIndex"))
	maxCt := pyInt(item(data, "maxCount"))
	levels := []int64{}
	for _, x := range itemList(data, "userRivalMusicLevelList") {
		levels = append(levels, pyInt(item(asDict(x), "level")))
	}

	rows := b.Data.Score.GetScores(ctx, rivalID, levels, i64p(maxCt+1), i64p(nextIdx))
	if len(rows) == 0 {
		return jsonx.O("userId", userID, "rivalId", rivalID, "nextIndex", -1, "userRivalMusicList", []any{})
	}

	groups, count := groupByMusic(rows, maxCt)
	list := []any{}
	for _, g := range groups {
		details := []any{}
		for _, d := range g {
			details = append(details, jsonx.O("level", item(d, "level"), "scoreMax", item(d, "scoreMax")))
		}
		list = append(list, jsonx.O(
			"musicId", item(g[0], "musicId"),
			"length", len(details),
			"userRivalMusicDetailList", details,
		))
	}
	if count < len(rows) {
		nextIdx += maxCt
	} else {
		nextIdx = -1
	}
	return jsonx.O(
		"userId", userID,
		"rivalId", rivalID,
		"length", len(list),
		"nextIndex", nextIdx,
		"userRivalMusicList", list,
	)
}

func (b *ChuniBase) HandleGetUserFavoriteItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	nextIdx := pyInt(item(data, "nextIndex"))
	maxCt := pyInt(item(data, "maxCount"))
	kind := pyInt(item(data, "kind"))
	_ = item(data, "isAllFavoriteItem") // str(...) == "true", unused

	rows := b.Data.Item.GetAllFavorites(ctx, userID, b.Version, kind, i64p(maxCt+1), i64p(nextIdx))
	list := []any{}
	if rows != nil {
		for _, fav := range headRows(rows, maxCt) {
			list = append(list, jsonx.O("id", rowGet(fav, "favId")))
		}
	}
	if rows == nil || int64(len(rows)) <= maxCt {
		nextIdx = -1
	} else {
		nextIdx += maxCt
	}
	return jsonx.O(
		"userId", userID,
		"length", len(list),
		"kind", kind,
		"nextIndex", nextIdx,
		"userFavoriteItemList", list,
	)
}

func (b *ChuniBase) HandleGetUserFavoriteCollectionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	if data == nil {
		raise("AttributeError", "'NoneType' object has no attribute 'get'")
	}
	userID := pyInt(item(data, "userId"))
	var kindRaw any = 1
	if v, ok := data.Lookup("itemKind"); ok {
		kindRaw = v
	}
	itemKind := pyInt(kindRaw)

	rows := b.Data.Item.GetAllFavorites(ctx, userID, b.Version, itemKind, nil, nil)
	list := []any{}
	for idx, fav := range rows {
		list = append(list, jsonx.O("id", pyInt(rowGet(fav, "favId")), "orderId", idx+1))
	}
	return jsonx.O(
		"userId", userID,
		"itemKind", itemKind,
		"length", len(list),
		"userFavoriteItemList", list,
	)
}

func (b *ChuniBase) HandleGetUserFavoriteMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", item(data, "userId"), "length", 0, "userFavoriteMusicList", []any{})
}

func (b *ChuniBase) HandleGetUserItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	nextIdx := pyInt(item(data, "nextIndex"))
	maxCt := pyInt(item(data, "maxCount"))

	kind := floorDiv(nextIdx, 10000000000)
	nextIdx = floorMod(nextIdx, 10000000000)

	empty := func() any {
		return jsonx.O("userId", userID, "nextIndex", -1, "itemKind", kind, "length", 0, "userItemList", []any{})
	}

	items := []any{}
	var rows []db.Row

	switch {
	case (kind == chuniconst.ItemKindMusicUnlock || kind == chuniconst.ItemKindUltimaUnlock) &&
		optionInt(b.Data.Cozynet.GetOption(ctx, userID, "unlock_all_songs")) != 0:
		ultima := kind == chuniconst.ItemKindUltimaUnlock
		worldsEnd := false
		rows = b.Data.Static.GetMusic(ctx, b.Version, i64p(maxCt+1), i64p(nextIdx), true, &ultima, &worldsEnd)
		if len(rows) == 0 {
			return empty()
		}
		for _, row := range headRows(rows, maxCt) {
			items = append(items, jsonx.O(
				"itemId", rowGet(row, "songId"),
				"itemKind", kind,
				"stock", 1,
				"isValid", true,
			))
		}
	case kind == chuniconst.ItemKindTicket &&
		optionInt(b.Data.Cozynet.GetOption(ctx, userID, "max_tickets")) != 0:
		canStock := true
		tickets := b.Data.Cozynet.GetTicket(ctx, b.Version, []int64{0, 1, 2, 3, 5}, &canStock)
		rows = b.Data.Item.GetItems(ctx, userID, i64p(chuniconst.ItemKindTicket), i64p(maxCt+1), i64p(nextIdx))
		if len(tickets) == 0 && len(rows) == 0 {
			return empty()
		}
		ticketIDs := []any{}
		for _, t := range tickets {
			ticketIDs = append(ticketIDs, rowGet(t, "ticketId"))
		}
		kept := []db.Row{}
		for _, r := range rows {
			if !pyIn(rowGet(r, "itemId"), ticketIDs) {
				kept = append(kept, r)
			}
		}
		rows = kept
		for _, t := range tickets {
			items = append(items, jsonx.O(
				"itemId", rowGet(t, "ticketId"),
				"itemKind", kind,
				"stock", rowGet(t, "stockMaxNum"),
				"isValid", true,
			))
		}
		items = append(items, stripRows(headRows(rows, maxCt), "user", "id")...)
	default:
		rows = b.Data.Item.GetItems(ctx, userID, i64p(kind), i64p(maxCt+1), i64p(nextIdx))
		if len(rows) == 0 {
			return empty()
		}
		items = append(items, stripRows(headRows(rows, maxCt), "user", "id")...)
	}

	if int64(len(rows)) > maxCt {
		nextIdx = kind*10000000000 + nextIdx + maxCt
	} else {
		nextIdx = -1
	}
	return jsonx.O(
		"userId", userID,
		"nextIndex", nextIdx,
		"itemKind", kind,
		"length", len(items),
		"userItemList", items,
	)
}

func (b *ChuniBase) HandleGetUserLoginBonusApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userIDRaw := item(data, "userId")
	rows := b.Data.Item.GetAllLoginBonus(ctx, argInt(userIDRaw), b.Version, false)
	if rows == nil || !b.GameCfg.Mods.UseLoginBonus() {
		return jsonx.O("userId", userIDRaw, "length", 0, "userLoginBonusList", []any{})
	}
	list := []any{}
	for _, bonus := range rows {
		list = append(list, jsonx.O(
			"presetId", rowGet(bonus, "presetId"),
			"bonusCount", rowGet(bonus, "bonusCount"),
			"lastUpdateDate", strftime(rowGet(bonus, "lastUpdateDate"), "%Y-%m-%d %H:%M:%S"),
			"isWatched", rowGet(bonus, "isWatched"),
		))
	}
	return jsonx.O("userId", userIDRaw, "length", len(list), "userLoginBonusList", list)
}

func (b *ChuniBase) HandleGetUserMapApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rows := b.Data.Item.GetMaps(ctx, argInt(item(data, "userId")))
	if rows == nil {
		return jsonx.New()
	}
	list := stripRows(rows, "id", "user")
	return jsonx.O("userId", item(data, "userId"), "length", len(list), "userMapList", list)
}

func (b *ChuniBase) HandleGetUserMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	nextIdx := pyInt(item(data, "nextIndex"))
	maxCt := pyInt(item(data, "maxCount"))

	rows := b.Data.Score.GetScores(ctx, userID, nil, i64p(maxCt+1), i64p(nextIdx))
	if len(rows) == 0 {
		return jsonx.O("userId", userID, "length", 0, "nextIndex", -1, "userMusicList", []any{})
	}

	groups, count := groupByMusic(rows, maxCt)
	list := []any{}
	for _, g := range groups {
		details := []any{}
		for _, d := range g {
			pop(d, "id", "user")
			details = append(details, d)
		}
		list = append(list, jsonx.O("length", len(details), "userMusicDetailList", details))
	}
	if count < len(rows) {
		nextIdx += maxCt
	} else {
		nextIdx = -1
	}
	return jsonx.O(
		"userId", userID,
		"length", len(list),
		"nextIndex", nextIdx,
		"userMusicList", list,
	)
}

func (b *ChuniBase) HandleGetUserOptionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	option := asdict(b.Data.Profile.GetProfileOption(ctx, argInt(item(data, "userId"))))
	pop(option, "id", "user")
	return jsonx.O("userId", item(data, "userId"), "userGameOption", option)
}

func (b *ChuniBase) HandleGetUserOptionExApiRequest(ctx context.Context, data *jsonx.Obj) any {
	option := asdict(b.Data.Profile.GetProfileOptionEx(ctx, argInt(item(data, "userId"))))
	pop(option, "id", "user")
	return jsonx.O("userId", item(data, "userId"), "userGameOptionEx", option)
}

// previewCharacter is the shared start of the preview handlers: the profile
// preview (nil = None) and the selected character dict.
func (b *ChuniBase) previewCharacter(ctx context.Context, data *jsonx.Obj) (db.Row, *jsonx.Obj) {
	profile := b.Data.Profile.GetProfilePreview(ctx, argInt(item(data, "userId")), b.Version)
	if profile == nil {
		return nil, nil
	}
	pc := b.Data.Item.GetCharacter(ctx, argInt(item(data, "userId")), argInt(rowGet(profile, "characterId")))
	chara := jsonx.New()
	if pc != nil {
		chara = asdict(pc)
		pop(chara, "id", "user")
	}
	return profile, chara
}

func (b *ChuniBase) HandleGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	profile, chara := b.previewCharacter(ctx, data)
	if profile == nil {
		return nil
	}
	return jsonx.O(
		"userId", item(data, "userId"),
		"isLogin", false,
		"lastLoginDate", rowGet(profile, "lastPlayDate"),
		"userName", rowGet(profile, "userName"),
		"reincarnationNum", rowGet(profile, "reincarnationNum"),
		"level", rowGet(profile, "level"),
		"exp", rowGet(profile, "exp"),
		"playerRating", rowGet(profile, "playerRating"),
		"lastGameId", rowGet(profile, "lastGameId"),
		"lastRomVersion", rowGet(profile, "lastRomVersion"),
		"lastDataVersion", rowGet(profile, "lastDataVersion"),
		"lastPlayDate", rowGet(profile, "lastPlayDate"),
		"trophyId", rowGet(profile, "trophyId"),
		"nameplateId", rowGet(profile, "nameplateId"),
		"userCharacter", chara,
		"playerLevel", rowGet(profile, "playerLevel"),
		"rating", rowGet(profile, "rating"),
		"headphone", rowGet(profile, "headphone"),
		"chargeState", 1,
		"userNameEx", rowGet(profile, "userName"),
	)
}

// pyLen is len(v) for the values a row column can hold.
func pyLen(v any) int {
	switch x := v.(type) {
	case []any:
		return len(x)
	case *jsonx.Obj:
		if x != nil {
			return x.Len()
		}
	case string:
		return len([]rune(x))
	}
	raise("TypeError", "object of type %T has no len()", v)
	return 0
}

func (b *ChuniBase) HandleGetUserRecentRatingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rr := b.Data.Profile.GetProfileRecentRating(ctx, argInt(item(data, "userId")))
	if rr == nil {
		return jsonx.O("userId", item(data, "userId"), "length", 0, "userRecentRatingList", []any{})
	}
	list := rowGet(rr, "recentRating")
	return jsonx.O(
		"userId", item(data, "userId"),
		"length", pyLen(list),
		"userRecentRatingList", list,
	)
}

func (b *ChuniBase) HandleGetUserRegionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", item(data, "userId"), "length", 0, "userRegionList", []any{})
}

func (b *ChuniBase) HandleGetUserTeamApiRequest(ctx context.Context, data *jsonx.Obj) any {
	var teamID any = 65535
	teamName := any(b.GameCfg.Team.TeamName())
	var teamRank any = 0
	var teamUserPoint any = 0

	profile := b.Data.Profile.GetProfileData(ctx, argInt(item(data, "userId")), b.Version)
	if profile == nil {
		return jsonx.O("userId", item(data, "userId"), "teamId", 0)
	}

	if jsonx.Truthy(rowGet(profile, "teamId")) {
		team := b.Data.Profile.GetTeamById(ctx, argInt(rowGet(profile, "teamId")))
		if team != nil {
			teamID = rowGet(team, "id")
			teamName = rowGet(team, "teamName")
			teamRank = b.Data.Profile.GetTeamRank(ctx, argInt(rowGet(team, "id")))
			_ = rowGet(team, "teamPoint")
			utp := rowGet(team, "userTeamPoint")
			if utp != nil && !pyEq(utp, "") {
				var parsed any
				switch x := utp.(type) {
				case string:
					v, err := jsonx.Decode([]byte(x))
					if err != nil {
						raise("JSONDecodeError", "%v", err)
					}
					parsed = v
				default:
					raise("TypeError", "the JSON object must be str, bytes or bytearray, not %T", utp)
				}
				for _, upd := range asIter(parsed) {
					u := asDict(upd)
					if pyEq(item(u, "user"), item(data, "userId")) {
						teamUserPoint = pyInt(item(u, "userPoint"))
					}
				}
			}
		}
	}

	if !jsonx.Truthy(rowGet(profile, "teamId")) && pyEq(teamName, "") {
		return jsonx.O("userId", item(data, "userId"), "teamId", 0)
	}

	return jsonx.O(
		"userId", item(data, "userId"),
		"teamId", teamID,
		"teamRank", teamRank,
		"teamName", teamName,
		"assaultTimeRate", 1,
		"userTeamPoint", jsonx.O(
			"userId", item(data, "userId"),
			"teamId", teamID,
			"orderId", 0,
			"teamPoint", teamUserPoint,
			"aggrDate", item(data, "playDate"),
		),
	)
}

func (b *ChuniBase) HandleGetTeamCourseSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", item(data, "userId"), "length", 0, "nextIndex", -1, "teamCourseSettingList", []any{})
}

// HandleGetTeamCourseSettingApiRequestProto is
// handle_get_team_course_setting_api_request_proto. No endpoint name maps to
// it (the servlet looks up names ending in "Request"), but it is hashed like
// in Python.
func (b *ChuniBase) HandleGetTeamCourseSettingApiRequestProto(ctx context.Context, data *jsonx.Obj) any {
	music := func() *jsonx.Obj {
		return jsonx.O("track", 184, "type", 1, "level", 3, "selectLevel", -1)
	}
	return jsonx.O(
		"userId", item(data, "userId"),
		"length", 1,
		"nextIndex", -1,
		"teamCourseSettingList", []any{jsonx.O(
			"orderId", 1,
			"courseId", 1,
			"classId", 1,
			"ruleId", 1,
			"courseName", "Test",
			"teamCourseMusicList", []any{music(), music(), music()},
			"teamCourseRankingInfoList", []any{},
			"recodeDate", "2099-12-31 11:59:99.0",
			"isPlayed", false,
		)},
	)
}

func (b *ChuniBase) HandleGetTeamCourseRuleApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", item(data, "userId"), "length", 0, "nextIndex", -1, "teamCourseRuleList", []any{})
}

// HandleGetTeamCourseRuleApiRequestProto is
// handle_get_team_course_rule_api_request_proto.
func (b *ChuniBase) HandleGetTeamCourseRuleApiRequestProto(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O(
		"userId", item(data, "userId"),
		"length", 1,
		"nextIndex", -1,
		"teamCourseRuleList", []any{jsonx.O(
			"recoveryLife", 0,
			"clearLife", 100,
			"damageMiss", 1,
			"damageAttack", 1,
			"damageJustice", 1,
			"damageJusticeC", 1,
		)},
	)
}

// ratingTypes is the rating list set of upsert_user_all. Python iterated a
// set of strings, whose order changes per process; the order here is the
// one written in the source.
var ratingTypes = []string{
	"userRatingBaseList",
	"userRatingBaseHotList",
	"userRatingBaseNextList",
	"userRatingBaseNewList",
	"userRatingBaseNewNextList",
}

func (b *ChuniBase) HandleUpsertUserAllApiRequest(ctx context.Context, data *jsonx.Obj) any {
	upsert := itemObj(data, "upsertUserAll")
	userIDRaw := item(data, "userId")

	if pyInt(userIDRaw)&0x1000000000001 == 0x1000000000001 {
		placeID := pyInt(userIDRaw) & 0xFFFC00000000
		b.Logger.Infof("Guest play from place ID %d, ignoring.", placeID)
		return jsonx.O("returnCode", "1")
	}
	userID := argInt(userIDRaw)
	first := func(k string) *jsonx.Obj { return asDict(index(item(upsert, k), 0)) }

	if upsert.Has("userData") {
		func() {
			defer func() { _ = recover() }()
			ud := first("userData")
			ud.Set("userName", readWtf8(item(ud, "userName")))
		}()
		b.Data.Profile.PutProfileData(ctx, userID, b.Version, first("userData"))
	}

	if upsert.Has("userDataEx") {
		b.Data.Profile.PutProfileDataEx(ctx, userID, b.Version, first("userDataEx"))
	}

	if upsert.Has("userGameOption") {
		b.Data.Profile.PutProfileOption(ctx, userID, first("userGameOption"))
	}

	if upsert.Has("userGameOptionEx") {
		b.Data.Profile.PutProfileOptionEx(ctx, userID, first("userGameOptionEx"))
	}
	if upsert.Has("userRecentRatingList") && b.Version < chuniconst.VerChunithmVerse {
		b.Data.Profile.PutProfileRecentRating(ctx, userID, objsOf(item(upsert, "userRecentRatingList")))
	}

	if upsert.Has("userCharacterList") {
		for _, c := range itemList(upsert, "userCharacterList") {
			b.Data.Item.PutCharacter(ctx, userID, asDict(c))
		}
	}

	if upsert.Has("userMapList") {
		for _, m := range itemList(upsert, "userMapList") {
			b.Data.Item.PutMap(ctx, userID, asDict(m))
		}
	}

	if upsert.Has("userCourseList") {
		for _, c := range itemList(upsert, "userCourseList") {
			b.Data.Score.PutCourse(ctx, userID, asDict(c))
		}
	}

	if upsert.Has("userDuelList") {
		for _, d := range itemList(upsert, "userDuelList") {
			b.Data.Item.PutDuel(ctx, userID, asDict(d))
		}
	}

	if upsert.Has("userItemList") {
		unlockedAllSongs := optionInt(b.Data.Cozynet.GetOption(ctx, userID, "unlock_all_songs"))
		maxTickets := optionInt(b.Data.Cozynet.GetOption(ctx, userID, "max_tickets"))

		// Python passed user_id as the version here; kept as-is.
		canStock := true
		notSaved := b.Data.Cozynet.GetTicket(ctx, userID, []int64{0, 1, 2, 3, 5}, &canStock)
		notSavedIDs := []any{}
		for _, t := range notSaved {
			notSavedIDs = append(notSavedIDs, rowGet(t, "ticketId"))
		}

		for _, raw := range itemList(upsert, "userItemList") {
			it := asDict(raw)
			kind := item(it, "itemKind")
			if pyIn(kind, []any{chuniconst.ItemKindMusicUnlock, chuniconst.ItemKindUltimaUnlock}) && unlockedAllSongs != 0 {
				continue
			}
			if pyEq(kind, chuniconst.ItemKindTicket) && maxTickets != 0 && pyIn(item(it, "itemId"), notSavedIDs) {
				continue
			}
			b.Data.Item.PutItem(ctx, userID, it)
		}
	}

	if upsert.Has("userActivityList") {
		for _, a := range itemList(upsert, "userActivityList") {
			b.Data.Profile.PutProfileActivity(ctx, userID, asDict(a))
		}
	}

	if upsert.Has("userChargeList") {
		for _, c := range itemList(upsert, "userChargeList") {
			b.Data.Profile.PutProfileCharge(ctx, userID, asDict(c))
		}
	}

	if upsert.Has("userMusicDetailList") {
		for _, s := range itemList(upsert, "userMusicDetailList") {
			b.Data.Score.PutScore(ctx, userID, asDict(s))
		}
	}

	if upsert.Has("userPlaylogList") {
		for _, raw := range itemList(upsert, "userPlaylogList") {
			pl := asDict(raw)
			for _, k := range []string{"playedUserName1", "playedUserName2", "playedUserName3"} {
				if v := item(pl, k); v != nil {
					pl.Set(k, readWtf8(v))
				}
			}
			b.Data.Score.PutPlaylog(ctx, userID, pl, b.Version)
		}
	}

	// userTeamPoint: Python looked the team up and then called update_team
	// with two of its four arguments, a TypeError the bare except swallowed
	// on the first entry whose teamId != "65535". Nothing was ever written,
	// so nothing is done here.

	if upsert.Has("userMapAreaList") {
		for _, m := range itemList(upsert, "userMapAreaList") {
			b.Data.Item.PutMapArea(ctx, userID, asDict(m))
		}
	}

	if upsert.Has("userOverPowerList") {
		for _, o := range itemList(upsert, "userOverPowerList") {
			b.Data.Profile.PutProfileOverpower(ctx, userID, asDict(o))
		}
	}

	if upsert.Has("userEmoneyList") {
		for _, e := range itemList(upsert, "userEmoneyList") {
			b.Data.Profile.PutProfileEmoney(ctx, userID, asDict(e))
		}
	}

	if upsert.Has("userLoginBonusList") {
		for _, l := range itemList(upsert, "userLoginBonusList") {
			presetID := argInt(item(asDict(l), "presetId"))
			b.Data.Item.PutLoginBonus(ctx, userID, b.Version, presetID, jsonx.O("isWatched", true))
		}
	}

	if upsert.Has("userRecentPlayerList") {
		_ = itemList(upsert, "userRecentPlayerList")
	}

	for _, rt := range ratingTypes {
		if !upsert.Has(rt) {
			continue
		}
		if rt == "userRatingBaseHotList" && b.Version >= chuniconst.VerChunithmVerse {
			continue
		}
		b.Data.Profile.PutProfileRating(ctx, userID, b.Version, rt, objsOf(item(upsert, rt)))
	}

	if upsert.Has("userCMissionList") {
		for _, raw := range itemList(upsert, "userCMissionList") {
			cm := asDict(raw)
			missionID := item(cm, "missionId")
			b.Data.Item.PutCmission(ctx, userID, jsonx.O("missionId", missionID, "point", item(cm, "point")))
			for _, p := range itemList(cm, "userCMissionProgressList") {
				b.Data.Item.PutCmissionProgress(ctx, userID, argInt(missionID), asDict(p))
			}
		}
	}

	if upsert.Has("userNetBattleData") {
		nb := first("userNetBattleData")
		nb.Set("isRankUpChallengeFailed", !pyEq(item(nb, "isRankUpChallengeFailed"), "false"))
		b.Data.Profile.PutNetBattle(ctx, userID, nb)
	}

	if upsert.Has("userFavoriteMusicList") {
		musicIDs := map[int64]bool{}
		for _, m := range itemList(upsert, "userFavoriteMusicList") {
			musicIDs[pyInt(item(asDict(m), "musicId"))] = true
		}
		current := b.Data.Item.GetAllFavorites(ctx, userID, b.Version, chuniconst.FavoriteItemKindMusic, nil, nil)
		currentIDs := map[int64]bool{}
		for _, x := range current {
			currentIDs[argInt(rowGet(x, "favId"))] = true
		}
		var deleted, added []int64
		for id := range currentIDs {
			if !musicIDs[id] {
				deleted = append(deleted, id)
			}
		}
		for id := range musicIDs {
			if !currentIDs[id] {
				added = append(added, id)
			}
		}
		sort.Slice(deleted, func(i, j int) bool { return deleted[i] < deleted[j] })
		sort.Slice(added, func(i, j int) bool { return added[i] < added[j] })
		for _, id := range deleted {
			b.Data.Item.DeleteFavoriteMusic(ctx, userID, b.Version, id)
		}
		for _, id := range added {
			b.Data.Item.PutFavoriteMusic(ctx, userID, b.Version, id)
		}
	}

	if upsert.Has("userUnlockChallengeList") {
		for _, u := range itemList(upsert, "userUnlockChallengeList") {
			b.Data.Profile.PutUnlockChallenge(ctx, userID, asDict(u))
		}
	}

	if upsert.Has("userLinkedVerseList") {
		for _, l := range itemList(upsert, "userLinkedVerseList") {
			b.Data.Profile.PutLinkedVerse(ctx, userID, asDict(l))
		}
	}

	if upsert.Has("userMateList") {
		for _, m := range itemList(upsert, "userMateList") {
			b.Data.Item.PutMate(ctx, userID, b.Version, asDict(m))
		}
	}

	return jsonx.O("returnCode", "1")
}

func (b *ChuniBase) HandleUpsertUserChargelogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	b.Data.Profile.PutProfileCharge(ctx, argInt(item(data, "userId")), itemObj(data, "userCharge"))
	return jsonx.O("returnCode", "1")
}

func (b *ChuniBase) HandleUpsertClientBookkeepingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	b.Data.Client.PutBookkeeping(ctx, itemObj(data, "clientBookkeeping"))
	return jsonx.O("returnCode", "1")
}

func (b *ChuniBase) HandleUpsertClientDevelopApiRequest(ctx context.Context, data *jsonx.Obj) any {
	b.Data.Client.PutDevelop(ctx, itemObj(data, "clientDevelop"))
	return jsonx.O("returnCode", "1")
}

func (b *ChuniBase) HandleUpsertClientErrorApiRequest(ctx context.Context, data *jsonx.Obj) any {
	b.Data.Client.PutError(ctx, itemObj(data, "clientError"))
	return jsonx.O("returnCode", "1")
}

func (b *ChuniBase) HandleUpsertClientSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	b.Data.Client.PutSetting(ctx, itemObj(data, "clientSetting"))
	return jsonx.O("returnCode", "1")
}

func (b *ChuniBase) HandleUpsertClientTestmodeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	tm := itemObj(data, "clientTestmode")
	tm.Set("isDelivery", pyEq(item(tm, "isDelivery"), "true"))
	b.Data.Client.PutTestmode(ctx, tm)
	return jsonx.O("returnCode", "1")
}

func (b *ChuniBase) HandleGetUserNetBattleDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O(
		"userId", item(data, "userId"),
		"userNetBattleData", jsonx.O("recentNBSelectMusicList", []any{}),
	)
}
