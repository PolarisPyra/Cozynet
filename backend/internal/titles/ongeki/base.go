package ongeki

import (
	"context"
	"fmt"
	"regexp"
	"strconv"
	"time"
	_ "time/tzdata" // Asia/Tokyo for get_game_setting

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// OngekiBattleGrade is the OngekiBattleGrade enum.
const (
	BattleGradeFailed              = 0
	BattleGradeDraw                = 1
	BattleGradeUsually             = 2
	BattleGradeGood                = 3
	BattleGradeGreat               = 4
	BattleGradeExcellent           = 5
	BattleGradeUnbelievableGold    = 6
	BattleGradeUnbelievableRainbow = 7
)

// OngekiBattlePointGrade is the OngekiBattlePointGrade enum.
const (
	BattlePointGradeFreshman = 0
	BattlePointGradeKyu10    = 1
	BattlePointGradeKyu9     = 2
	BattlePointGradeKyu8     = 3
	BattlePointGradeKyu7     = 4
	BattlePointGradeKyu6     = 5
	BattlePointGradeKyu5     = 6
	BattlePointGradeKyu4     = 7
	BattlePointGradeKyu3     = 8
	BattlePointGradeKyu2     = 9
	BattlePointGradeKyu1     = 10
	BattlePointGradeDan1     = 11
	BattlePointGradeDan2     = 12
	BattlePointGradeDan3     = 13
	BattlePointGradeDan4     = 14
	BattlePointGradeDan5     = 15
	BattlePointGradeDan6     = 16
	BattlePointGradeDan7     = 17
	BattlePointGradeDan8     = 18
	BattlePointGradeDan9     = 19
	BattlePointGradeDan10    = 20
	BattlePointGradeSoden    = 21
)

// OngekiTechnicalGrade is the OngekiTechnicalGrade enum.
const (
	TechnicalGradeD    = 0
	TechnicalGradeC    = 1
	TechnicalGradeB    = 2
	TechnicalGradeBB   = 3
	TechnicalGradeBBB  = 4
	TechnicalGradeA    = 5
	TechnicalGradeAA   = 6
	TechnicalGradeAAA  = 7
	TechnicalGradeS    = 8
	TechnicalGradeSS   = 9
	TechnicalGradeSSS  = 10
	TechnicalGradeSSSp = 11
)

// OngekiDifficulty is the OngekiDifficulty enum.
const (
	DifficultyBasic    = 0
	DifficultyAdvanced = 1
	DifficultyExpert   = 2
	DifficultyMaster   = 3
	DifficultyLunatic  = 10
)

// OngekiGPLogKind is the OngekiGPLogKind enum.
const (
	GPLogKindNone         = 0
	GPLogKindBuy1Start    = 1
	GPLogKindBuy2Start    = 2
	GPLogKindBuy3Start    = 3
	GPLogKindBuy1Add      = 4
	GPLogKindBuy2Add      = 5
	GPLogKindBuy3Add      = 6
	GPLogKindFirstPlay    = 7
	GPLogKindCompensation = 8
	GPLogKindPayPlay      = 11
	GPLogKindPayTime      = 12
	GPLogKindPayMasUnlock = 13
	GPLogKindPayMoney     = 14
)

// guestMask: a guest's user ID is or(0x1000000000001, (placeId & 65535) << 32).
const guestMask = 0x1000000000001

// selfHandlers are the handlers a base method calls through self, so a
// version that overrides them is used (Python virtual dispatch).
type selfHandlers interface {
	HandleGetUserItemApiRequest(ctx context.Context, data *jsonx.Obj) any
}

// OngekiBase is base.py OngekiBase. The version classes embed it.
type OngekiBase struct {
	CoreCfg             *config.Core
	GameCfg             *Config
	Data                *Data
	Logger              *logging.Logger
	DateTimeFormat      string
	DateTimeFormatExt   string
	DateTimeFormatShort string
	Game                string
	Version             int64

	self selfHandlers
}

// NewOngekiBase is OngekiBase(core_cfg, game_cfg).
func NewOngekiBase(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiBase {
	b := &OngekiBase{
		CoreCfg:             core,
		GameCfg:             gameCfg,
		Data:                data,
		Logger:              logger,
		DateTimeFormat:      "%Y-%m-%d %H:%M:%S",
		DateTimeFormatExt:   "%Y-%m-%d %H:%M:%S.%f",
		DateTimeFormatShort: "%Y-%m-%d",
		Game:                GameCode,
		Version:             VerOngeki,
	}
	b.self = b
	return b
}

// mustRows is "for x in rows" where rows may be None (TypeError).
func mustRows(rows []db.Row) []db.Row {
	if rows == nil {
		panic(typeError("'NoneType' object is not iterable"))
	}
	return rows
}

// userID is data["userId"] as the int the queries use.
func userID(data *jsonx.Obj) (raw any, id int64) {
	raw = mustGet(data, "userId")
	return raw, jsonx.ToInt(raw)
}

var hmRe = regexp.MustCompile(`^(\d{1,2}):(\d{1,2})$`)

// parseHM is datetime.strptime(s, "%H:%M"): hour and minute, ValueError
// (panic) on anything else.
func parseHM(s string) (int, int) {
	m := hmRe.FindStringSubmatch(s)
	if m != nil {
		h, _ := strconv.Atoi(m[1])
		mi, _ := strconv.Atoi(m[2])
		if h < 24 && mi < 60 {
			return h, mi
		}
	}
	panic(fmt.Errorf("time data '%s' does not match format '%%H:%%M'", s))
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (b *OngekiBase) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	var rebootStart, rebootEnd string
	st, et := b.CoreCfg.Title.RebootStartTime(), b.CoreCfg.Title.RebootEndTime()
	if st == "" || et == "" {
		// if reboot start/end time is not defined use the default behavior of being a few hours ago
		now := time.Now().UTC()
		rebootStart = jsonx.Strftime(now.Add(6*time.Hour), b.DateTimeFormat)
		rebootEnd = jsonx.Strftime(now.Add(7*time.Hour), b.DateTimeFormat)
	} else {
		tokyo, err := time.LoadLocation("Asia/Tokyo")
		if err != nil {
			panic(err)
		}
		jst := time.Now().In(tokyo)
		sh, sm := parseHM(st)
		eh, em := parseHM(et)
		rebootStart = jsonx.Strftime(time.Date(jst.Year(), jst.Month(), jst.Day(), sh, sm, 0, 0, tokyo), b.DateTimeFormat)
		rebootEnd = jsonx.Strftime(time.Date(jst.Year(), jst.Month(), jst.Day(), eh, em, 0, 0, tokyo), b.DateTimeFormat)
	}
	return jsonx.O(
		"gameSetting", jsonx.O(
			"dataVersion", "1.00.00",
			"onlineDataVersion", "1.00.00",
			"isMaintenance", "false",
			"requestInterval", 10,
			"rebootStartTime", rebootStart,
			"rebootEndTime", rebootEnd,
			"isBackgroundDistribute", "false",
			"maxCountCharacter", 50,
			"maxCountCard", 300,
			"maxCountItem", 300,
			"maxCountMusic", 50,
			"maxCountMusicItem", 300,
			"macCountRivalMusic", 300,
		),
		"isDumpUpload", "false",
		"isAou", "true",
	)
}

// HandleGetGameIdlistApiRequest is handle_get_game_idlist_api_request.
func (b *OngekiBase) HandleGetGameIdlistApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("type", mustGet(data, "type"), "length", 0, "gameIdlistList", []any{})
}

// HandleGetGameRankingApiRequest is handle_get_game_ranking_api_request.
func (b *OngekiBase) HandleGetGameRankingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rows := mustRows(b.Data.Static.GetRankingList(ctx, b.Version))
	list := rowList(rows)
	return jsonx.O("type", mustGet(data, "type"), "gameRankingList", list)
}

// HandleGetGamePointApiRequest is handle_get_game_point_api_request.
func (b *OngekiBase) HandleGetGamePointApiRequest(ctx context.Context, data *jsonx.Obj) any {
	gp := b.Data.Static.GetStaticGamePoint(ctx)
	if len(gp) == 0 {
		b.Logger.Infof("GP table is empty, inserting defaults")
		b.Data.Static.PutStaticGamePointDefaults(ctx)
		gp = b.Data.Static.GetStaticGamePoint(ctx)
	}
	list := rowList(mustRows(gp))
	return jsonx.O("length", len(list), "gamePointList", list)
}

// HandleGameLoginApiRequest is handle_game_login_api_request.
func (b *OngekiBase) HandleGameLoginApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "gameLogin")
}

// HandleGameLogoutApiRequest is handle_game_logout_api_request.
func (b *OngekiBase) HandleGameLogoutApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "gameLogout")
}

// HandleExtendLockTimeApiRequest is handle_extend_lock_time_api_request.
func (b *OngekiBase) HandleExtendLockTimeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "ExtendLockTimeApi")
}

// HandleGetGameRewardApiRequest is handle_get_game_reward_api_request.
func (b *OngekiBase) HandleGetGameRewardApiRequest(ctx context.Context, data *jsonx.Obj) any {
	list := rowList(mustRows(b.Data.Static.GetRewardList(ctx, b.Version)), "id", "version", "rewardname")
	return jsonx.O("length", len(list), "gameRewardList", list)
}

// HandleGetGamePresentApiRequest is handle_get_game_present_api_request.
func (b *OngekiBase) HandleGetGamePresentApiRequest(ctx context.Context, data *jsonx.Obj) any {
	list := rowList(mustRows(b.Data.Static.GetPresentList(ctx, b.Version)), "id", "version")
	return jsonx.O("length", len(list), "gamePresentList", list)
}

// HandleGetGameMessageApiRequest is handle_get_game_message_api_request.
func (b *OngekiBase) HandleGetGameMessageApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("length", 0, "gameMessageList", []any{})
}

// HandleGetGameSaleApiRequest is handle_get_game_sale_api_request.
func (b *OngekiBase) HandleGetGameSaleApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("length", 0, "gameSaleList", []any{})
}

// HandleGetGameTechMusicApiRequest is handle_get_game_tech_music_api_request.
func (b *OngekiBase) HandleGetGameTechMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	list := rowList(mustRows(b.Data.Static.GetTechMusic(ctx, b.Version)), "id", "version")
	return jsonx.O("length", len(list), "gameTechMusicList", list)
}

// HandleUpsertClientSettingApiRequest is handle_upsert_client_setting_api_request.
func (b *OngekiBase) HandleUpsertClientSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	if b.CoreCfg.Server.IsDevelop() {
		return jsonx.O("returnCode", 1, "apiName", "UpsertClientSettingApi")
	}
	clientID := mustGet(data, "clientId")
	mustGet(data, "clientSetting")
	b.Data.Arcade.GetMachine(ctx, jsonx.ToStr(clientID), 0)
	// if cab is not None:
	//     await self.data.static.put_client_setting_data(cab['id'], client_setting_data)
	return jsonx.O("returnCode", 1, "apiName", "UpsertClientSettingApi")
}

// HandleUpsertClientTestmodeApiRequest is handle_upsert_client_testmode_api_request.
func (b *OngekiBase) HandleUpsertClientTestmodeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	if b.CoreCfg.Server.IsDevelop() {
		return jsonx.O("returnCode", 1, "apiName", "UpsertClientTestmodeApi")
	}
	regionID := mustGet(data, "regionId")
	testmode := mustGet(data, "clientTestmode")
	b.Data.Static.PutClientTestmodeData(ctx, regionID, asDict(testmode))
	return jsonx.O("returnCode", 1, "apiName", "UpsertClientTestmodeApi")
}

// HandleUpsertClientBookkeepingApiRequest is handle_upsert_client_bookkeeping_api_request.
func (b *OngekiBase) HandleUpsertClientBookkeepingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "upsertClientBookkeeping")
}

// HandleUpsertClientDevelopApiRequest is handle_upsert_client_develop_api_request.
func (b *OngekiBase) HandleUpsertClientDevelopApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "upsertClientDevelop")
}

// HandleUpsertClientErrorApiRequest is handle_upsert_client_error_api_request.
func (b *OngekiBase) HandleUpsertClientErrorApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "upsertClientError")
}

// HandleUpsertUserGplogApiRequest is handle_upsert_user_gplog_api_request.
func (b *OngekiBase) HandleUpsertUserGplogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	user := mustGet(data, "userId")
	u := pyInt(user, "&")
	// If playing as guest, the user ID is or(0x1000000000001, (placeId & 65535) << 32)
	if u&guestMask == guestMask {
		user = nil
	}
	usedCredit := mustGet(data, "usedCredit")
	placeName := mustGet(data, "placeName")
	trxnDate := pyItem(mustGet(data, "userGplog"), "trxnDate")
	placeID := pyItem(mustGet(data, "userGplog"), "placeId")
	kind := pyItem(mustGet(data, "userGplog"), "kind")
	pattern := pyItem(mustGet(data, "userGplog"), "pattern")
	currentGP := pyItem(mustGet(data, "userGplog"), "currentGP")
	b.Data.Log.PutGpLog(ctx, user, usedCredit, placeName, trxnDate, placeID, kind, pattern, currentGP)
	return jsonx.O("returnCode", 1, "apiName", "UpsertUserGplogApi")
}

// HandleGetGameEventApiRequest is handle_get_game_event_api_request.
func (b *OngekiBase) HandleGetGameEventApiRequest(ctx context.Context, data *jsonx.Obj) any {
	// there's data["type"] but it seems to be unrelated to the client-side
	// event type, so we just return everything
	evts := b.Data.Static.GetEnabledEvents(ctx, b.Version)
	if evts == nil {
		return jsonx.O("type", mustGet(data, "type"), "length", 0, "gameEventList", []any{})
	}
	list := []any{}
	for _, e := range evts {
		list = append(list, jsonx.O(
			"type", mustGet(e, "type"),
			"id", mustGet(e, "eventId"),
			// actually use the startDate from the import so it
			// properly shows all the events when new ones are imported
			"startDate", jsonx.Strftime(rowTime(mustGet(e, "startDate")), "%Y-%m-%d %H:%M:%S.0"),
			"endDate", jsonx.Strftime(rowTime(mustGet(e, "endDate")), "%Y-%m-%d %H:%M:%S.0"),
		))
	}
	return jsonx.O("type", mustGet(data, "type"), "length", len(list), "gameEventList", list)
}

// HandleGetGameIdListApiRequest is handle_get_game_id_list_api_request.
// Types other than 1 and 2 return None.
func (b *OngekiBase) HandleGetGameIdListApiRequest(ctx context.Context, data *jsonx.Obj) any {
	typ := mustGet(data, "type")
	var lo, hi, kind int
	switch {
	case pyEq(typ, int64(1)):
		lo, hi, kind = 1, 231, 1
	case pyEq(typ, int64(2)):
		lo, hi, kind = 8000, 8051, 2
	default:
		return nil
	}
	list := make([]any, 0, hi-lo)
	for i := lo; i < hi; i++ {
		list = append(list, jsonx.O("type", kind, "id", i))
	}
	return jsonx.O("type", typ, "length", len(list), "gameIdlistList", list)
}

// HandleGetUserRegionApiRequest is handle_get_user_region_api_request.
func (b *OngekiBase) HandleGetUserRegionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", mustGet(data, "userId"), "length", 0, "userRegionList", []any{})
}

// HandleGetUserPreviewApiRequest is handle_get_user_preview_api_request.
func (b *OngekiBase) HandleGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	profile := b.Data.Profile.GetProfilePreview(ctx, uid, b.Version)
	if profile == nil {
		return jsonx.O(
			"userId", raw,
			"isLogin", false,
			"lastLoginDate", "0000-00-00 00:00:00",
			"userName", "",
			"reincarnationNum", 0,
			"level", 0,
			"exp", 0,
			"playerRating", 0,
			"lastGameId", "",
			"lastRomVersion", "",
			"lastDataVersion", "",
			"lastPlayDate", "",
			"nameplateId", 0,
			"trophyId", 0,
			"cardId", 0,
			"dispPlayerLv", 0,
			"dispRating", 0,
			"dispBP", 0,
			"headphone", 0,
			"banStatus", 0,
			"isWarningConfirmed", true,
		)
	}
	p := func(k string) any { return mustGet(profile, k) }
	return jsonx.O(
		"userId", raw,
		"isLogin", false,
		"lastLoginDate", p("lastPlayDate"),
		"userName", p("userName"),
		"reincarnationNum", p("reincarnationNum"),
		"level", p("level"),
		"exp", p("exp"),
		"playerRating", p("playerRating"),
		"lastGameId", p("lastGameId"),
		"lastRomVersion", p("lastRomVersion"),
		"lastDataVersion", p("lastDataVersion"),
		"lastPlayDate", p("lastPlayDate"),
		"nameplateId", p("nameplateId"),
		"trophyId", p("trophyId"),
		"cardId", p("cardId"),
		"dispPlayerLv", p("dispPlayerLv"),
		"dispRating", p("dispRating"),
		"dispBP", p("dispBP"),
		"headphone", p("headphone"),
		"banStatus", p("banStatus"),
		"isWarningConfirmed", true,
	)
}

// HandleGetUserTechCountApiRequest is handle_get_user_tech_count_api_request.
// Gets the number of AB and ABPs a player has per-difficulty (7, 7+, 8, etc).
// The game sends this in upsert so we don't have to calculate it all out.
func (b *OngekiBase) HandleGetUserTechCountApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	list := rowList(mustRows(b.Data.Score.GetTechCount(ctx, uid)), "id", "user")
	return jsonx.O("userId", raw, "length", len(list), "userTechCountList", list)
}

// HandleGetUserTechEventApiRequest is handle_get_user_tech_event_api_request.
func (b *OngekiBase) HandleGetUserTechEventApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	rows := b.Data.Item.GetTechEvent(ctx, b.Version, uid)
	if rows == nil {
		return jsonx.New()
	}
	list := rowList(rows, "id", "user", "version")
	return jsonx.O("userId", raw, "length", len(list), "userTechEventList", list)
}

// ownRanks keeps the ranking rows of the requesting user (the whole table
// is read to preserve proper ranking), without id and user.
func ownRanks(rows []db.Row, user any) []any {
	out := []any{}
	for _, r := range rows {
		if !pyEq(mustGet(r, "user"), user) {
			continue
		}
		out = append(out, stripRow(r, "id", "user"))
	}
	return out
}

// HandleGetUserTechEventRankingApiRequest is handle_get_user_tech_event_ranking_api_request.
func (b *OngekiBase) HandleGetUserTechEventRankingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	rows := b.Data.Item.GetTechEventRanking(ctx, b.Version, uid)
	if rows == nil {
		return jsonx.O("userId", raw, "length", 0, "userTechEventRankingList", []any{})
	}
	// collect the whole table and clear other players, to preserve proper ranking
	list := ownRanks(rows, mustGet(data, "userId"))
	return jsonx.O("userId", raw, "length", len(list), "userTechEventRankingList", list)
}

// HandleGetUserKopApiRequest is handle_get_user_kop_api_request. Python
// called pop on the result rows, which they do not have: any KOP row
// raises AttributeError.
func (b *OngekiBase) HandleGetUserKopApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	rows := b.Data.Profile.GetKop(ctx, uid)
	if rows == nil {
		return jsonx.New()
	}
	if len(rows) > 0 {
		panic(typeError("'Row' object has no attribute 'pop'"))
	}
	return jsonx.O("userId", raw, "length", 0, "userKopList", []any{})
}

// musicGroups is the itertools.groupby over consecutive musicId values of
// get_user_music / get_user_rival_music: one {"length", listKey} entry per
// song, stopping once maxCt songs were collected.
func musicGroups(rows []db.Row, maxCt int64, listKey string, pop ...string) (list []any, returned int) {
	list = []any{}
	for i := 0; i < len(rows); {
		key := mustGet(rows[i], "musicId")
		details := []any{}
		j := i
		for j < len(rows) && pyEq(mustGet(rows[j], "musicId"), key) {
			details = append(details, stripRow(rows[j], pop...))
			j++
		}
		i = j
		list = append(list, jsonx.O("length", len(details), listKey, details))
		returned += len(details)
		if int64(len(list)) >= maxCt {
			break
		}
	}
	return list, returned
}

// HandleGetUserMusicApiRequest is handle_get_user_music_api_request.
func (b *OngekiBase) HandleGetUserMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	nextRaw := mustGet(data, "nextIndex")
	maxCt := pyInt(mustGet(data, "maxCount"), "+")
	limit := maxCt + 1
	next := jsonx.ToInt(nextRaw)
	rows := b.Data.Score.GetBestScores(ctx, uid, &limit, &next)
	if rows == nil {
		return jsonx.O("userId", raw, "length", 0, "nextIndex", 0, "userMusicList", []any{})
	}
	list, returned := musicGroups(rows, maxCt, "userMusicDetailList", "id", "user")
	var nextIdx any = int64(0)
	if returned < len(rows) {
		nextIdx = pyAdd(nextRaw, maxCt)
	}
	return jsonx.O("userId", raw, "length", len(list), "nextIndex", nextIdx, "userMusicList", list)
}

// floorDivMod is Python's divmod for ints.
func floorDivMod(a, b int64) (int64, int64) {
	q, r := a/b, a%b
	if r != 0 && (r < 0) != (b < 0) {
		q--
		r += b
	}
	return q, r
}

// HandleGetUserItemApiRequest is handle_get_user_item_api_request.
func (b *OngekiBase) HandleGetUserItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	next := pyInt(mustGet(data, "nextIndex"), "//")
	maxCt := pyInt(mustGet(data, "maxCount"), "+")
	kind, next := floorDivMod(next, 10000000000)
	limit := maxCt + 1
	rows := b.Data.Item.GetItems(ctx, uid, &kind, &limit, &next)
	if rows == nil {
		return jsonx.O("userId", raw, "nextIndex", 0, "itemKind", kind, "length", 0, "userItemList", []any{})
	}
	items := rowList(pyHead(rows, maxCt), "id", "user")
	if int64(len(rows)) > maxCt {
		next = kind*10000000000 + next + maxCt
	} else {
		next = 0
	}
	return jsonx.O("userId", raw, "nextIndex", next, "itemKind", kind, "length", len(items), "userItemList", items)
}

// HandleGetUserOptionApiRequest is handle_get_user_option_api_request.
func (b *OngekiBase) HandleGetUserOptionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	o := b.Data.Profile.GetProfileOptions(ctx, uid)
	if o == nil {
		return jsonx.New()
	}
	// remove the values the game doesn't want
	return jsonx.O("userId", raw, "userOption", stripRow(o, "id", "user"))
}

// userDataWithAccessCode is the shared body of get_user_data and
// cm_get_user_data: the profile without id/user/version plus the access
// code of the user's first card. nil = return {}.
func (b *OngekiBase) userDataWithAccessCode(ctx context.Context, data *jsonx.Obj) *jsonx.Obj {
	raw, uid := userID(data)
	p := b.Data.Profile.GetProfileData(ctx, uid, b.Version)
	if p == nil {
		return nil
	}
	cards := b.Data.Card.GetUserCards(ctx, jsonx.ToInt(mustGet(data, "userId")))
	if len(cards) == 0 {
		// This should never happen
		b.Logger.Errorf("handle_get_user_data_api_request: Internal error - No cards found for user id %s", jsonx.ToStr(raw))
		return nil
	}
	userData := stripRow(p, "id", "user", "version")
	// add access code that we don't store
	userData.Set("accessCode", mustGet(cards[0], "access_code"))
	return userData
}

// HandleGetUserDataApiRequest is handle_get_user_data_api_request.
func (b *OngekiBase) HandleGetUserDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userData := b.userDataWithAccessCode(ctx, data)
	if userData == nil {
		return jsonx.New()
	}
	return jsonx.O("userId", mustGet(data, "userId"), "userData", userData)
}

// HandleGetUserEventRankingApiRequest is handle_get_user_event_ranking_api_request.
func (b *OngekiBase) HandleGetUserEventRankingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	rows := b.Data.Item.GetRankingEventRanks(ctx, b.Version, uid)
	if rows == nil {
		return jsonx.New()
	}
	// We collect the whole ranking table, and clear out any not needed data,
	// this way we preserve the proper ranking
	list := ownRanks(rows, mustGet(data, "userId"))
	return jsonx.O("userId", raw, "length", len(list), "userEventRankingList", list)
}

// userRows is the common "get rows, {} on None, strip keys, wrap in
// {userId, length, key}" handler shape.
func userRows(data *jsonx.Obj, get func(uid int64) []db.Row, key string, pop ...string) any {
	raw, uid := userID(data)
	rows := get(uid)
	if rows == nil {
		return jsonx.New()
	}
	list := rowList(rows, pop...)
	return jsonx.O("userId", raw, "length", len(list), key, list)
}

// HandleGetUserLoginBonusApiRequest is handle_get_user_login_bonus_api_request.
func (b *OngekiBase) HandleGetUserLoginBonusApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetLoginBonuses(ctx, uid) }, "userLoginBonusList", "id", "user")
}

// HandleGetUserBpBaseRequest is handle_get_user_bp_base_request. Python
// called self.data.profile.get_profile, which does not exist: it always
// raised AttributeError.
func (b *OngekiBase) HandleGetUserBpBaseRequest(ctx context.Context, data *jsonx.Obj) any {
	panic(typeError("'OngekiProfileData' object has no attribute 'get_profile'"))
}

// HandleGetUserRecentRatingApiRequest is handle_get_user_recent_rating_api_request.
func (b *OngekiBase) HandleGetUserRecentRatingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	rr := b.Data.Profile.GetProfileRecentRating(ctx, uid)
	if rr == nil {
		return jsonx.O("userId", raw, "length", 0, "userRecentRatingList", []any{})
	}
	list := mustGet(rr, "recentRating")
	return jsonx.O("userId", raw, "length", pyLen(list), "userRecentRatingList", list)
}

// HandleGetUserActivityApiRequest is handle_get_user_activity_api_request.
func (b *OngekiBase) HandleGetUserActivityApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	kindRaw := mustGet(data, "kind")
	var kind *int64
	if kindRaw != nil {
		kind = Ptr(jsonx.ToInt(kindRaw))
	}
	rows := b.Data.Profile.GetProfileActivity(ctx, uid, kind)
	if rows == nil {
		return jsonx.New()
	}
	list := []any{}
	for _, act := range rows {
		list = append(list, jsonx.O(
			"kind", mustGet(act, "kind"),
			"id", mustGet(act, "activityId"),
			"sortNumber", mustGet(act, "sortNumber"),
			"param1", mustGet(act, "param1"),
			"param2", mustGet(act, "param2"),
			"param3", mustGet(act, "param3"),
			"param4", mustGet(act, "param4"),
		))
	}
	return jsonx.O("userId", raw, "length", len(list), "kind", mustGet(data, "kind"), "userActivityList", list)
}

// HandleGetUserStoryApiRequest is handle_get_user_story_api_request.
func (b *OngekiBase) HandleGetUserStoryApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetStories(ctx, uid) }, "userStoryList", "id", "user")
}

// HandleGetUserChapterApiRequest is handle_get_user_chapter_api_request.
func (b *OngekiBase) HandleGetUserChapterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetChapters(ctx, uid) }, "userChapterList", "id", "user")
}

// HandleGetUserTrainingRoomByKeyApiRequest is handle_get_user_training_room_by_key_api_request.
func (b *OngekiBase) HandleGetUserTrainingRoomByKeyApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", mustGet(data, "userId"), "length", 0, "userTrainingRoomList", []any{})
}

// HandleGetUserCharacterApiRequest is handle_get_user_character_api_request.
func (b *OngekiBase) HandleGetUserCharacterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetCharacters(ctx, uid, nil, nil) }, "userCharacterList", "id", "user")
}

// HandleGetUserCardApiRequest is handle_get_user_card_api_request.
func (b *OngekiBase) HandleGetUserCardApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetCards(ctx, uid, nil, nil) }, "userCardList", "id", "user")
}

// HandleGetUserDeckByKeyApiRequest is handle_get_user_deck_by_key_api_request.
// Auth key doesn't matter, it just wants all the decks.
func (b *OngekiBase) HandleGetUserDeckByKeyApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetDecks(ctx, uid) }, "userDeckList", "user", "id")
}

// HandleGetUserTradeItemApiRequest is handle_get_user_trade_item_api_request.
func (b *OngekiBase) HandleGetUserTradeItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetTradeItems(ctx, uid) }, "userTradeItemList", "id", "user")
}

// HandleGetUserScenarioApiRequest is handle_get_user_scenario_api_request.
func (b *OngekiBase) HandleGetUserScenarioApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetScenerios(ctx, uid) }, "userScenarioList", "id", "user")
}

// HandleGetUserRatinglogApiRequest is handle_get_user_ratinglog_api_request.
func (b *OngekiBase) HandleGetUserRatinglogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Profile.GetProfileRatingLog(ctx, uid) }, "userRatinglogList", "id", "user")
}

// HandleGetUserMissionPointApiRequest is handle_get_user_mission_point_api_request.
func (b *OngekiBase) HandleGetUserMissionPointApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetMissionPoints(ctx, b.Version, uid) }, "userMissionPointList", "id", "user", "version")
}

// HandleGetUserEventPointApiRequest is handle_get_user_event_point_api_request.
func (b *OngekiBase) HandleGetUserEventPointApiRequest(ctx context.Context, data *jsonx.Obj) any {
	// pop other stuff event_point doesn't want
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetEventPoints(ctx, uid) }, "userEventPointList", "id", "user", "rank", "type", "date")
}

// HandleGetUserMusicItemApiRequest is handle_get_user_music_item_api_request.
func (b *OngekiBase) HandleGetUserMusicItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetMusicItems(ctx, uid) }, "userMusicItemList", "id", "user")
}

// HandleGetUserEventMusicApiRequest is handle_get_user_event_music_api_request.
func (b *OngekiBase) HandleGetUserEventMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetEventMusic(ctx, uid) }, "userEventMusicList", "id", "user")
}

// HandleGetUserBossApiRequest is handle_get_user_boss_api_request.
func (b *OngekiBase) HandleGetUserBossApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return userRows(data, func(uid int64) []db.Row { return b.Data.Item.GetBosses(ctx, uid) }, "userBossList", "id", "user")
}

// ratingTypesOld and ratingTypesNew are upsert_user_all's rating_types
// sets. Python iterated a set (arbitrary order); every type is written
// independently, so a fixed order gives the same database state.
var (
	ratingTypesOld = []string{
		"userRatingBaseBestList",
		"userRatingBaseBestNewList",
		"userRatingBaseHotList",
		"userRatingBaseNextList",
		"userRatingBaseNextNewList",
		"userRatingBaseHotNextList",
	}
	ratingTypesNew = []string{
		"userNewRatingBasePScoreList",
		"userNewRatingBaseBestList",
		"userNewRatingBaseBestNewList",
		"userNewRatingBaseNextPScoreList",
		"userNewRatingBaseNextBestList",
		"userNewRatingBaseNextBestNewList",
	}
)

// putActivities is the userActivityList loop of upsert_user_all and
// cm_upsert_user_all.
func (b *OngekiBase) putActivities(ctx context.Context, uid int64, list any) {
	for _, a := range pyIter(list) {
		b.Data.Profile.PutProfileActivity(ctx, uid,
			pyItem(a, "kind"), pyItem(a, "id"), pyItem(a, "sortNumber"),
			pyItem(a, "param1"), pyItem(a, "param2"), pyItem(a, "param3"), pyItem(a, "param4"))
	}
}

// eachDict runs put for every element of upsert[key] when the key is
// present ("if key in upsert: for x in upsert[key]: ...").
func eachDict(upsert any, key string, put func(x *jsonx.Obj)) {
	if !pyIn(key, upsert) {
		return
	}
	for _, x := range pyIter(pyItem(upsert, key)) {
		put(asDict(x))
	}
}

// putUserData is the "userData" block shared by the upsert handlers.
func (b *OngekiBase) putUserData(ctx context.Context, uid int64, upsert any) {
	if pyIn("userData", upsert) && pyLen(pyItem(upsert, "userData")) > 0 {
		b.Data.Profile.PutProfileData(ctx, uid, b.Version, asDict(pyFirst(pyItem(upsert, "userData"))))
	}
}

// HandleUpsertUserAllApiRequest is handle_upsert_user_all_api_request.
func (b *OngekiBase) HandleUpsertUserAllApiRequest(ctx context.Context, data *jsonx.Obj) any {
	upsert := mustGet(data, "upsertUserAll")
	uid := pyInt(mustGet(data, "userId"), "&")

	if uid&guestMask == guestMask {
		placeID := uid & 0xFFFC00000000
		b.Logger.Infof("Guest play from place ID %d, ignoring.", placeID)
		return jsonx.O("returnCode", 1, "apiName", "UpsertUserAllApi")
	}

	// The isNew fields are new as of Red and up. We just won't use them for now.
	b.putUserData(ctx, uid, upsert)

	if pyIn("userOption", upsert) && pyLen(pyItem(upsert, "userOption")) > 0 {
		b.Data.Profile.PutProfileOptions(ctx, uid, asDict(pyFirst(pyItem(upsert, "userOption"))))
	}

	eachDict(upsert, "userPlaylogList", func(x *jsonx.Obj) { b.Data.Score.PutPlaylog(ctx, uid, x, Ptr(b.Version)) })

	if pyIn("userActivityList", upsert) {
		b.putActivities(ctx, uid, pyItem(upsert, "userActivityList"))
	}

	if pyIn("userRecentRatingList", upsert) && b.Version < VerOngekiRefresh {
		b.Data.Profile.PutProfileRecentRating(ctx, uid, pyItem(upsert, "userRecentRatingList"))
	}

	if pyIn("userBpBaseList", upsert) {
		// put_profile_bp_list ignores its list (it is a no-op in Python)
		pyItem(upsert, "userBpBaseList")
		b.Data.Profile.PutProfileBpList(ctx, uid, nil)
	}

	eachDict(upsert, "userMusicDetailList", func(x *jsonx.Obj) { b.Data.Score.PutBestScore(ctx, uid, x) })
	eachDict(upsert, "userCharacterList", func(x *jsonx.Obj) { b.Data.Item.PutCharacter(ctx, uid, x) })
	eachDict(upsert, "userCardList", func(x *jsonx.Obj) { b.Data.Item.PutCard(ctx, uid, x) })
	eachDict(upsert, "userDeckList", func(x *jsonx.Obj) { b.Data.Item.PutDeck(ctx, uid, x) })
	eachDict(upsert, "userTrainingRoomList", func(x *jsonx.Obj) { b.Data.Profile.PutTrainingRoom(ctx, uid, x) })
	eachDict(upsert, "userStoryList", func(x *jsonx.Obj) { b.Data.Item.PutStory(ctx, uid, x) })
	eachDict(upsert, "userChapterList", func(x *jsonx.Obj) { b.Data.Item.PutChapter(ctx, uid, x) })
	eachDict(upsert, "userMemoryChapterList", func(x *jsonx.Obj) { b.Data.Item.PutMemorychapter(ctx, uid, x) })
	eachDict(upsert, "userItemList", func(x *jsonx.Obj) { b.Data.Item.PutItem(ctx, uid, x) })
	eachDict(upsert, "userMusicItemList", func(x *jsonx.Obj) { b.Data.Item.PutMusicItem(ctx, uid, x) })
	eachDict(upsert, "userLoginBonusList", func(x *jsonx.Obj) { b.Data.Item.PutLoginBonus(ctx, uid, x) })
	eachDict(upsert, "userEventPointList", func(x *jsonx.Obj) { b.Data.Item.PutEventPoint(ctx, uid, b.Version, x) })
	eachDict(upsert, "userMissionPointList", func(x *jsonx.Obj) { b.Data.Item.PutMissionPoint(ctx, uid, b.Version, x) })

	if pyIn("userRatinglogList", upsert) {
		for _, x := range pyIter(pyItem(upsert, "userRatinglogList")) {
			var newHighest any
			if pyIn("newHighestRating", x) {
				newHighest = pyItem(x, "newHighestRating")
			}
			b.Data.Profile.PutProfileRatingLog(ctx, uid, pyItem(x, "dataVersion"), pyItem(x, "highestRating"), newHighest)
		}
	}

	eachDict(upsert, "userBossList", func(x *jsonx.Obj) { b.Data.Item.PutBoss(ctx, uid, x) })
	eachDict(upsert, "userTechCountList", func(x *jsonx.Obj) { b.Data.Score.PutTechCount(ctx, uid, x) })
	// ARTEMiS looks for "userScenerioList", which no game sends
	eachDict(upsert, "userScenarioList", func(x *jsonx.Obj) { b.Data.Item.PutScenerio(ctx, uid, x) })
	eachDict(upsert, "userTradeItemList", func(x *jsonx.Obj) { b.Data.Item.PutTradeItem(ctx, uid, x) })
	eachDict(upsert, "userEventMusicList", func(x *jsonx.Obj) { b.Data.Item.PutEventMusic(ctx, uid, x) })
	eachDict(upsert, "userTechEventList", func(x *jsonx.Obj) {
		b.Data.Item.PutTechEvent(ctx, uid, b.Version, x)
		// This should be updated once a day in maintenance window, but for
		// time being we will push the update on each upsert
		b.Data.Item.PutTechEventRanking(ctx, uid, b.Version, x)
	})
	eachDict(upsert, "userKopList", func(x *jsonx.Obj) { b.Data.Profile.PutKop(ctx, uid, x) })

	ratingTypes := ratingTypesNew
	if b.Version < VerOngekiRefresh {
		ratingTypes = ratingTypesOld
	}
	for _, rt := range ratingTypes {
		if !pyIn(rt, upsert) {
			continue
		}
		b.Data.Profile.PutProfileRating(ctx, uid, b.Version, rt, asDicts(pyItem(upsert, rt)))
	}

	if pyIn("userEventMap", upsert) {
		b.Data.Item.PutEventMap(ctx, uid, asDict(pyItem(upsert, "userEventMap")))
	}

	return jsonx.O("returnCode", 1, "apiName", "upsertUserAll")
}

// HandleGetUserRivalApiRequest is handle_get_user_rival_api_request (added in Bright).
func (b *OngekiBase) HandleGetUserRivalApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	rows := mustRows(b.Data.Profile.GetRivals(ctx, uid))
	list := []any{}
	for _, r := range rows {
		list = append(list, jsonx.O("rivalUserId", r.Get(r.Keys()[0])))
	}
	if len(list) < 1 {
		return jsonx.O("userId", raw, "length", 0, "userRivalList", []any{})
	}
	return jsonx.O("userId", raw, "length", len(list), "userRivalList", list)
}

// HandleGetUserRivalDataApiRequest is handle_get_user_rival_data_api_request (added in Bright).
func (b *OngekiBase) HandleGetUserRivalDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rivals := []any{}
	for _, rival := range pyIter(mustGet(data, "userRivalList")) {
		rid := pyItem(rival, "rivalUserId")
		name := b.Data.Profile.GetProfileName(ctx, jsonx.ToInt(rid), b.Version)
		if name == nil {
			continue
		}
		rivals = append(rivals, jsonx.O("rivalUserId", pyItem(rival, "rivalUserId"), "rivalUserName", *name))
	}
	return jsonx.O("userId", mustGet(data, "userId"), "length", len(rivals), "userRivalDataList", rivals)
}

// HandleGetUserRivalMusicApiRequest is handle_get_user_rival_music_api_request (added in Bright).
func (b *OngekiBase) HandleGetUserRivalMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw := mustGet(data, "userId")
	rivalRaw := mustGet(data, "rivalUserId")
	nextRaw := mustGet(data, "nextIndex")
	maxCt := pyInt(mustGet(data, "maxCount"), "+")
	limit := maxCt + 1
	next := jsonx.ToInt(nextRaw)
	rows := b.Data.Score.GetBestScores(ctx, jsonx.ToInt(rivalRaw), &limit, &next)
	if rows == nil {
		return jsonx.O("userId", raw, "rivalUserId", rivalRaw, "nextIndex", 0, "length", 0, "userRivalMusicList", []any{})
	}
	list, returned := musicGroups(rows, maxCt, "userRivalMusicDetailList",
		"id", "user", "playCount", "isLock", "clearStatus", "isStoryWatched")
	var nextIdx any = int64(0)
	if returned < len(rows) {
		nextIdx = pyAdd(nextRaw, maxCt)
	}
	return jsonx.O("userId", raw, "rivalUserId", rivalRaw, "nextIndex", nextIdx, "length", len(list), "userRivalMusicList", list)
}
