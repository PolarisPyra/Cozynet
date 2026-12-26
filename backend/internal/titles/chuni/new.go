package chuni

import (
	"context"
	"encoding/json"
	"math/rand"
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

// ChuniNew is titles/chuni/new.py ChuniNew (CHUNITHM NEW).
type ChuniNew struct {
	*ChuniBase
}

// NewChuniNew is ChuniNew.__init__.
func NewChuniNew(core *config.Core, gameCfg *ChuniConfig, data *chunidb.Data, logger *logging.Logger) *ChuniNew {
	b := NewChuniBase(core, gameCfg, data, logger)
	b.Version = chuniconst.VerChunithmNew
	return &ChuniNew{ChuniBase: b}
}

// versionCfg is self.game_cfg.version.version(self.version)[key].
func (n *ChuniNew) versionCfg(key string) any {
	m := n.GameCfg.Version.Version(n.Version)
	v, ok := m[key]
	if !ok {
		raise("KeyError", "%q", key)
	}
	return v
}

func (n *ChuniNew) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	now := time.Now().In(jst())
	matchStart := jsonx.Strftime(time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, now.Nanosecond(), now.Location()), n.DateTimeFormat)
	matchEnd := jsonx.Strftime(time.Date(now.Year(), now.Month(), now.Day(), 23, 59, 59, now.Nanosecond(), now.Location()), n.DateTimeFormat)
	rebootStart, rebootEnd := n.rebootTimes(n.DateTimeFormat)

	setting := n.Data.Client.GetSetting(ctx, argInt(item(data, "placeId")), jsonx.ToStr(item(data, "clientId")))
	var romVersion, dataVersion any
	if setting == nil {
		romVersion = n.versionCfg("rom")
		dataVersion = n.versionCfg("data")
	} else {
		romVersion = rowGet(setting, "romVersion")
		dataVersion = rowGet(setting, "dataVersion")
	}

	matchingURI := n.GameCfg.Matching.MatchingURI()
	if matchingURI == "" {
		matchingURI = "http://yukiotoko.chara.lol:9004/"
	}
	holePunchURI := n.GameCfg.Matching.UDPHolePunchURI()
	if holePunchURI == "" {
		holePunchURI = "http://yukiotoko.chara.lol:50201/"
	}
	reflectorURI := n.GameCfg.Matching.ReflectorURI()
	if reflectorURI == "" {
		reflectorURI = "http://yukiotoko.chara.lol:50201/"
	}

	return jsonx.O(
		"gameSetting", jsonx.O(
			"isMaintenance", false,
			"requestInterval", 300,
			"rebootStartTime", rebootStart,
			"rebootEndTime", rebootEnd,
			"isBackgroundDistribute", false,
			"maxCountCharacter", 700,
			"maxCountItem", 2200,
			"maxCountMusic", 100,
			"matchStartTime", matchStart,
			"matchEndTime", matchEnd,
			"matchTimeLimit", n.GameCfg.Matching.MatchTimeLimit(),
			"matchErrorLimit", n.GameCfg.Matching.MatchErrorLimit(),
			"romVersion", romVersion,
			"dataVersion", dataVersion,
			"matchingUri", matchingURI,
			"matchingUriX", matchingURI,
			"udpHolePunchUri", holePunchURI,
			"reflectorUri", reflectorURI,
		),
		"isDumpUpload", false,
		"isAou", false,
	)
}

func (n *ChuniNew) HandleRemoveTokenApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", "1")
}

func (n *ChuniNew) HandleDeleteTokenApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", "1")
}

func (n *ChuniNew) HandleCreateTokenApiRequest(ctx context.Context, data *jsonx.Obj) any {
	_ = pyInt(item(data, "userId"))
	_ = pyInt(item(data, "placeId"))
	_ = item(data, "clientId")
	_ = item(data, "romVersion")
	return jsonx.O("returnCode", "1")
}

func (n *ChuniNew) HandleGetUserMapAreaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ids := []int64{}
	for _, a := range itemList(data, "mapAreaIdList") {
		ids = append(ids, pyInt(item(asDict(a), "mapAreaId")))
	}
	rows := iterRows(n.Data.Item.GetMapAreas(ctx, argInt(item(data, "userId")), ids))
	return jsonx.O("userId", item(data, "userId"), "userMapAreaList", stripRows(rows, "id", "user"))
}

func (n *ChuniNew) HandleGetUserSymbolChatSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", item(data, "userId"), "symbolCharInfoList", []any{})
}

// preview is the New user_preview response; subTrophies adds the
// trophyIdSub1/2 keys of the Verse override after trophyId.
func (n *ChuniNew) preview(ctx context.Context, data *jsonx.Obj, subTrophies bool) any {
	profile, chara := n.previewCharacter(ctx, data)
	if profile == nil {
		return nil
	}
	out := jsonx.O(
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
		"emoneyBrandId", 0,
		"trophyId", rowGet(profile, "trophyId"),
	)
	if subTrophies {
		for _, k := range []string{"trophyIdSub1", "trophyIdSub2"} {
			v := rowGet(profile, k)
			if v == nil {
				v = -1
			}
			out.Set(k, v)
		}
	}
	out.Set("userCharacter", chara).
		Set("playerLevel", rowGet(profile, "playerLevel")).
		Set("rating", rowGet(profile, "rating")).
		Set("headphone", rowGet(profile, "headphone")).
		Set("chargeState", 1).
		Set("userNameEx", "").
		Set("banState", 0).
		Set("classEmblemMedal", rowGet(profile, "classEmblemMedal")).
		Set("classEmblemBase", rowGet(profile, "classEmblemBase")).
		Set("battleRankId", rowGet(profile, "battleRankId"))
	return out
}

func (n *ChuniNew) HandleGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return n.preview(ctx, data, false)
}

// cmPreview is handle_cm_get_user_preview_api_request with the
// lastDataVersion of the version.
func (n *ChuniNew) cmPreview(ctx context.Context, data *jsonx.Obj, lastDataVersion string) any {
	p := n.Data.Profile.GetProfileData(ctx, argInt(item(data, "userId")), n.Version)
	if p == nil {
		return jsonx.New()
	}
	return jsonx.O(
		"userName", rowGet(p, "userName"),
		"level", rowGet(p, "level"),
		"medal", rowGet(p, "medal"),
		"lastDataVersion", lastDataVersion,
		"isLogin", false,
	)
}

func (n *ChuniNew) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return n.cmPreview(ctx, data, "2.00.00")
}

func (n *ChuniNew) HandlePrinterLoginApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1)
}

func (n *ChuniNew) HandlePrinterLogoutApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1)
}

func (n *ChuniNew) HandleGetGameGachaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rows := iterRows(n.Data.Static.GetGachas(ctx, n.Version))
	list := []any{}
	for _, g := range rows {
		tmp := asdict(g)
		pop(tmp, "id", "version")
		for _, k := range []string{"startDate", "endDate", "noticeStartDate", "noticeEndDate"} {
			tmp.Set(k, strftime(item(tmp, k), "%Y-%m-%d %H:%M:%S"))
		}
		list = append(list, tmp)
	}
	return jsonx.O("length", len(list), "gameGachaList", list, "registIdList", []any{})
}

func (n *ChuniNew) HandleGetGameGachaCardByIdApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rows := iterRows(n.Data.Static.GetGachaCards(ctx, argInt(item(data, "gachaId"))))
	list := stripRows(rows, "id")
	return jsonx.O(
		"gachaId", item(data, "gachaId"),
		"length", len(list),
		"isPickup", false,
		"gameGachaCardList", list,
		"emissionList", []any{},
		"afterCalcList", []any{},
		"ssrBookCalcList", []any{},
	)
}

// cmUserData is handle_cm_get_user_data_api_request with the popped columns
// of the version.
func (n *ChuniNew) cmUserData(ctx context.Context, data *jsonx.Obj, popKeys ...string) any {
	p := n.Data.Profile.GetProfileData(ctx, argInt(item(data, "userId")), n.Version)
	if p == nil {
		return jsonx.New()
	}
	profile := asdict(p)
	pop(profile, popKeys...)
	return jsonx.O(
		"userId", item(data, "userId"),
		"userData", profile,
		"userEmoney", []any{jsonx.O(
			"type", 0,
			"emoneyCredit", 100,
			"emoneyBrand", 1,
			"ext1", 0,
			"ext2", 0,
			"ext3", 0,
		)},
	)
}

func (n *ChuniNew) HandleCmGetUserDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return n.cmUserData(ctx, data, "id", "user", "version", "trophyIdSub1", "trophyIdSub2", "stageId")
}

func (n *ChuniNew) HandleGetUserGachaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rows := n.Data.Item.GetUserGachas(ctx, argInt(item(data, "userId")))
	if rows == nil {
		return jsonx.O("userId", item(data, "userId"), "length", 0, "userGachaList", []any{})
	}
	list := []any{}
	for _, g := range rows {
		tmp := asdict(g)
		pop(tmp, "id", "user")
		tmp.Set("dailyGachaDate", strftime(item(tmp, "dailyGachaDate"), "%Y-%m-%d"))
		list = append(list, tmp)
	}
	return jsonx.O("userId", item(data, "userId"), "length", len(list), "userGachaList", list)
}

func (n *ChuniNew) HandleGetUserPrintedCardApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := pyInt(item(data, "userId"))
	nextIdx := pyInt(item(data, "nextIndex"))
	maxCt := pyInt(item(data, "maxCount"))

	rows := n.Data.Item.GetUserPrintStates(ctx, userID, true, i64p(maxCt+1), i64p(nextIdx))
	if len(rows) == 0 {
		return jsonx.O("userId", userID, "length", 0, "nextIndex", -1, "userPrintedCardList", []any{})
	}
	list := []any{}
	for _, r := range headRows(rows, maxCt) {
		list = append(list, item(asdict(r), "cardId"))
	}
	return jsonx.O(
		"userId", userID,
		"length", len(list),
		"nextIndex", pagedNext(len(rows), nextIdx, maxCt),
		"userPrintedCardList", list,
	)
}

// printStates formats user print state rows like the print error and
// gacha upsert handlers.
func printStates(rows []db.Row) []any {
	list := []any{}
	for _, c := range iterRows(rows) {
		tmp := asdict(c)
		tmp.Set("orderId", item(tmp, "id"))
		pop(tmp, "user")
		tmp.Set("limitDate", strftime(item(tmp, "limitDate"), "%Y-%m-%d"))
		list = append(list, tmp)
	}
	return list
}

func (n *ChuniNew) HandleGetUserCardPrintErrorApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := item(data, "userId")
	list := printStates(n.Data.Item.GetUserPrintStates(ctx, argInt(userID), false, nil, nil))
	return jsonx.O("userId", userID, "length", len(list), "userCardPrintStateList", list)
}

func (n *ChuniNew) HandleCmGetUserCharacterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return n.ChuniBase.HandleGetUserCharacterApiRequest(ctx, data)
}

func (n *ChuniNew) HandleCmGetUserItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return n.ChuniBase.HandleGetUserItemApiRequest(ctx, data)
}

// rangeCount is the int range() accepts: ints (and bools), not floats or
// strings.
func rangeCount(v any) int64 {
	switch x := v.(type) {
	case bool, int, int64, int32:
		return pyInt(x)
	case json.Number:
		if n, err := strconv.ParseInt(string(x), 10, 64); err == nil {
			return n
		}
	}
	raise("TypeError", "%T object cannot be interpreted as an integer", v)
	return 0
}

func (n *ChuniNew) HandleRollGachaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	gachaID := item(data, "gachaId")
	numRolls := item(data, "times")
	charaID := item(data, "characterId")

	rolled := []any{}
	if !pyEq(charaID, -1) {
		card := n.Data.Static.GetGachaCardByCharacter(ctx, argInt(gachaID), argInt(charaID))
		tmp := asdict(card)
		pop(tmp, "id")
		rolled = append(rolled, tmp)
	} else {
		cards := n.Data.Static.GetGachaCards(ctx, argInt(gachaID))
		if cards == nil {
			raise("TypeError", "object of type 'NoneType' has no len()")
		}
		for i, cnt := int64(0), rangeCount(numRolls); i < cnt; i++ {
			if len(cards) == 0 {
				raise("ValueError", "empty range in randrange(0, 0)")
			}
			idx := rand.Intn(len(cards))
			card := cards[idx]
			cards = append(cards[:idx:idx], cards[idx+1:]...)
			tmp := asdict(card)
			pop(tmp, "id")
			rolled = append(rolled, tmp)
		}
	}
	return jsonx.O("length", len(rolled), "gameGachaCardList", rolled)
}

func (n *ChuniNew) HandleCmUpsertUserGachaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	upsert := itemObj(data, "cmUpsertUserGacha")
	userID := argInt(item(data, "userId"))
	placeID := item(data, "placeId")

	userData := itemObj(upsert, "userData")
	pop(userData, "rankUpChallengeResults", "userEmoney")
	n.Data.Profile.PutProfileData(ctx, userID, n.Version, userData)

	userGacha := itemObj(upsert, "userGacha")
	gachaID := item(userGacha, "gachaId")
	pop(userGacha, "gachaId", "dailyGachaDate")
	n.Data.Item.PutUserGacha(ctx, userID, argInt(gachaID), userGacha)

	if upsert.Has("userItemList") {
		for _, it := range itemList(upsert, "userItemList") {
			n.Data.Item.PutItem(ctx, userID, asDict(it))
		}
	}

	for _, raw := range itemList(upsert, "gameGachaCardList") {
		card := asDict(raw)
		n.Data.Item.PutUserPrintState(ctx, userID, jsonx.O(
			"hasCompleted", false,
			"placeId", placeID,
			"cardId", item(card, "cardId"),
			"gachaId", item(card, "gachaId"),
		))
	}

	list := printStates(n.Data.Item.GetUserPrintStatesByGacha(ctx, userID, argInt(gachaID), false))
	return jsonx.O(
		"returnCode", "1",
		"apiName", "CMUpsertUserGachaApi",
		"userCardPrintStateList", list,
	)
}

func (n *ChuniNew) HandleCmUpsertUserPrintlogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O(
		"returnCode", 1,
		"orderId", 0,
		"serialId", "11111111111111111111",
		"apiName", "CMUpsertUserPrintlogApi",
	)
}

func (n *ChuniNew) HandleCmUpsertUserPrintApiRequest(ctx context.Context, data *jsonx.Obj) any {
	detail := itemObj(data, "userPrintDetail")
	userID := item(data, "userId")

	var sb strings.Builder
	for i := 0; i < 20; i++ {
		sb.WriteString(strconv.Itoa(rand.Intn(10)))
	}
	serialID := sb.String()

	pop(detail, "orderId", "printNumber", "serialId")
	pd, ok := item(detail, "printDate").(string)
	if !ok {
		raise("TypeError", "strptime() argument 1 must be str")
	}
	t, err := jsonx.Strptime(pd, "%Y-%m-%d")
	if err != nil {
		raise("ValueError", "time data %q does not match format '%%Y-%%m-%%d'", pd)
	}
	detail.Set("printDate", t)

	n.Data.Item.PutUserPrintDetail(ctx, argInt(userID), serialID, detail)

	return jsonx.O(
		"returnCode", 1,
		"orderId", 0,
		"serialId", serialID,
		"apiName", "CMUpsertUserPrintApi",
	)
}

func (n *ChuniNew) HandleCmUpsertUserPrintSubtractApiRequest(ctx context.Context, data *jsonx.Obj) any {
	upsert := item(data, "userCardPrintState")
	userID := argInt(item(data, "userId"))
	_ = item(data, "placeId")

	if data.Has("userItemList") {
		for _, it := range itemList(data, "userItemList") {
			n.Data.Item.PutItem(ctx, userID, asDict(it))
		}
	}

	n.Data.Item.PutUserPrintState(ctx, userID, jsonx.O("id", item(asDict(upsert), "orderId"), "hasCompleted", true))
	return jsonx.O("returnCode", "1", "apiName", "CMUpsertUserPrintSubtractApi")
}

func (n *ChuniNew) HandleCmUpsertUserPrintCancelApiRequest(ctx context.Context, data *jsonx.Obj) any {
	orderIDs := itemList(data, "orderIdList")
	userID := argInt(item(data, "userId"))
	for _, id := range orderIDs {
		n.Data.Item.PutUserPrintState(ctx, userID, jsonx.O("id", id, "hasCompleted", true))
	}
	return jsonx.O("returnCode", "1", "apiName", "CMUpsertUserPrintCancelApi")
}

func (n *ChuniNew) HandlePingRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", "1")
}

// optUser is a user_id= argument of put_matching: None stays None.
func optUser(v any) *int64 {
	if v == nil {
		return nil
	}
	return i64p(argInt(v))
}

// memberList is a matching room's matchingMemberInfoList as a list.
func memberList(room db.Row) []any {
	v := rowGet(room, "matchingMemberInfoList")
	if v == nil {
		raise("AttributeError", "'NoneType' object has no attribute 'append'")
	}
	return asIter(v)
}

func (n *ChuniNew) HandleBeginMatchingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	roomID := int64(1)
	room := n.Data.Item.GetOldestFreeMatching(ctx, n.Version)

	if room == nil {
		if newest := n.Data.Item.GetNewestMatching(ctx, n.Version); newest != nil {
			roomID = argInt(rowGet(newest, "roomId")) + 1
		}
		member := itemObj(data, "matchingMemberInfo")
		member.Set("userName", readWtf8(item(member, "userName")))
		n.Data.Item.PutMatching(ctx, n.Version, roomID, []any{member}, optUser(item(member, "userId")), 60, false)
		room = n.Data.Item.GetMatching(ctx, n.Version, roomID)
	} else {
		members := memberList(room)
		member := itemObj(data, "matchingMemberInfo")
		member.Set("userName", readWtf8(item(member, "userName")))
		members = append(members, member)
		// list.append mutated the row's list in Python
		room.Set("matchingMemberInfoList", members)
		n.Data.Item.PutMatching(ctx, n.Version, argInt(rowGet(room, "roomId")), members,
			optUser(rowGet(room, "user")), 60, len(members) >= 4)
	}

	wait := jsonx.O(
		"isFinish", false,
		"restMSec", rowGet(room, "restMSec"),
		"pollingInterval", 1,
		"matchingMemberInfoList", rowGet(room, "matchingMemberInfoList"),
	)
	return jsonx.O("roomId", 1, "matchingWaitState", wait)
}

func (n *ChuniNew) HandleEndMatchingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	room := n.Data.Item.GetMatching(ctx, n.Version, argInt(item(data, "roomId")))
	membersRaw := rowGet(room, "matchingMemberInfoList")
	members := asIter(membersRaw)

	roles := []any{}
	for _, m := range members {
		if pyEq(item(asDict(m), "userId"), rowGet(room, "user")) {
			roles = append(roles, jsonx.O("role", 1))
		} else {
			roles = append(roles, jsonx.O("role", 0))
		}
	}

	n.Data.Item.PutMatching(ctx, n.Version, argInt(rowGet(room, "roomId")), members,
		optUser(rowGet(room, "user")), 0, true)

	return jsonx.O(
		"matchingResult", 1,
		"matchingMemberInfoList", membersRaw,
		"matchingMemberRoleList", roles,
		"reflectorUri", n.CoreCfg.Server.TitleHostname(),
	)
}

func (n *ChuniNew) HandleRemoveMatchingMemberApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rooms := n.Data.Item.GetAllMatchings(ctx, n.Version)
	if rooms == nil {
		return jsonx.O("returnCode", "1")
	}
	for _, room := range rooms {
		old := asIter(rowGet(room, "matchingMemberInfoList"))
		kept := []any{}
		for _, m := range old {
			if !pyEq(item(asDict(m), "userId"), item(data, "userId")) {
				kept = append(kept, m)
			}
		}
		if len(old) == len(kept) {
			continue
		}
		if len(kept) <= 0 {
			n.Data.Item.DeleteMatching(ctx, n.Version, argInt(rowGet(room, "roomId")))
		} else {
			n.Data.Item.PutMatching(ctx, n.Version, argInt(rowGet(room, "roomId")), kept,
				optUser(rowGet(room, "user")), argInt(rowGet(room, "restMSec")), false)
		}
	}
	return jsonx.O("returnCode", "1")
}

func (n *ChuniNew) HandleGetMatchingStateApiRequest(ctx context.Context, data *jsonx.Obj) any {
	const pollingInterval = 1
	room := n.Data.Item.GetMatching(ctx, n.Version, argInt(item(data, "roomId")))
	members := asIter(rowGet(room, "matchingMemberInfoList"))
	restSec := rowGet(room, "restMSec")

	current := itemObj(data, "matchingMemberInfo")

	if pyEq(rowGet(room, "user"), pyInt(item(current, "userId"))) {
		if pyCmp(restSec, 0) > 0 {
			restSec = argInt(restSec) - pollingInterval
		} else {
			restSec = 0
		}
	}

	for i, m := range members {
		if pyEq(item(asDict(m), "userId"), item(current, "userId")) {
			current.Set("userName", readWtf8(item(current, "userName")))
			members[i] = current
		}
	}

	n.Data.Item.PutMatching(ctx, n.Version, argInt(item(data, "roomId")), members,
		optUser(rowGet(room, "user")), argInt(restSec), false)

	list := []any{current}
	for _, m := range members {
		if !pyEq(item(asDict(m), "userId"), item(current, "userId")) {
			list = append(list, m)
		}
	}

	wait := jsonx.O(
		"isFinish", pyEq(restSec, 0),
		"restMSec", restSec,
		"pollingInterval", pollingInterval,
		"matchingMemberInfoList", list,
	)
	return jsonx.O("roomId", item(data, "roomId"), "matchingWaitState", wait)
}
