package mai2

import (
	"context"
	"fmt"
	"math/rand/v2"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// DX is Mai2DX (dx.py).
type DX struct {
	*Base
}

// NewDX is Mai2DX.__init__.
func NewDX(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *DX {
	d := &DX{Base: NewBase(core, cfg, data, log)}
	d.Version = VerMaimaiDX
	// The game appends MaimaiServlet itself, so the DX old server stops at
	// the version.
	if !core.Server.IsUsingProxy() && core.TitlePort() != 80 {
		d.OldServer = fmt.Sprintf("http://%s:%d/SDEY/197/", core.Server.Hostname(), core.TitlePort())
	} else {
		d.OldServer = fmt.Sprintf("http://%s/SDEY/197/", core.Server.Hostname())
	}
	d.SetSelf(d)
	return d
}

// HandleGetGameSettingApiRequest is Mai2DX.handle_get_game_setting_api_request.
func (d *DX) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rebootStart, rebootEnd := d.rebootTimes()
	return jsonx.O(
		"gameSetting", jsonx.O(
			"isMaintenance", false,
			"requestInterval", 1800,
			"rebootStartTime", rebootStart,
			"rebootEndTime", rebootEnd,
			"movieUploadLimit", 100,
			"movieStatus", 1,
			"movieServerUri", "",
			"deliverServerUri", "",
			"oldServerUri", d.OldServer,
			"usbDlServerUri", "",
			"rebootInterval", 0,
		),
		"isAouAccession", false,
	)
}

// HandleGetUserPreviewApiRequest is Mai2DX.handle_get_user_preview_api_request.
func (d *DX) HandleGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	p := d.Data.Profile.GetProfileDetail(ctx, uid(data), d.ver(), true)
	o := d.Data.Profile.GetProfileOption(ctx, uid(data), d.ver(), true)
	if p == nil || o == nil {
		return jsonx.New()
	}
	ban := p.Get("banState")
	if ban == nil {
		ban = 0
	}
	return jsonx.O(
		"userId", need(data, "userId"),
		"userName", p.Get("userName"),
		"isLogin", false,
		"lastGameId", p.Get("lastGameId"),
		"lastDataVersion", p.Get("lastDataVersion"),
		"lastRomVersion", p.Get("lastRomVersion"),
		"lastLoginDate", p.Get("lastLoginDate"),
		"lastPlayDate", p.Get("lastPlayDate"),
		"playerRating", p.Get("playerRating"),
		"nameplateId", 0,
		"iconId", p.Get("iconId"),
		"trophyId", 0,
		"partnerId", p.Get("partnerId"),
		"frameId", p.Get("frameId"),
		"dispRate", o.Get("dispRate"),
		"totalAwake", p.Get("totalAwake"),
		"isNetMember", p.Get("isNetMember"),
		"dailyBonusDate", p.Get("dailyBonusDate"),
		"headPhoneVolume", o.Get("headPhoneVolume"),
		"isInherit", false,
		"banState", ban,
	)
}

// HandleUploadUserPlaylogApiRequest is Mai2DX.handle_upload_user_playlog_api_request.
func (d *DX) HandleUploadUserPlaylogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	d.Data.Score.PutPlaylog(ctx, userID, needObj(data, "userPlaylog"), true)
	return jsonx.O("returnCode", 1, "apiName", "UploadUserPlaylogApi")
}

// dxChargeDate is datetime.strptime(v, DATE_TIME_FORMAT) bound to a
// VARCHAR column, which MySQL stored as str(datetime).
func dxChargeDate(v any) string {
	return jsonx.Strftime(strptimeDT(v, ""), DateTimeFormat)
}

// HandleUpsertUserChargelogApiRequest is Mai2DX.handle_upsert_user_chargelog_api_request.
func (d *DX) HandleUpsertUserChargelogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	charge := needObj(data, "userCharge")
	charge.Set("purchaseDate", strReplace(need(charge, "purchaseDate"), ".0", ""))
	d.Data.Item.PutCharge(ctx, userID, need(charge, "chargeId"), need(charge, "stock"),
		dxChargeDate(need(charge, "purchaseDate")), dxChargeDate(need(charge, "validDate")))
	return jsonx.O("returnCode", 1, "apiName", "UpsertUserChargelogApi")
}

// HandleUpsertUserAllApiRequest is Mai2DX.handle_upsert_user_all_api_request.
func (d *DX) HandleUpsertUserAllApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	upsert := needObj(data, "upsertUserAll")

	if d.isGuest(userID) {
		return jsonx.O("returnCode", 1, "apiName", "UpsertUserAllApi")
	}
	v := d.ver()

	if nonEmpty(upsert, "userData") {
		u := first(needList(upsert, "userData"))
		u.Set("isNetMember", 1)
		popKey(u, "accessCode")
		d.Data.Profile.PutProfileDetail(ctx, userID, v, u, true)
	}
	if nonEmpty(upsert, "userExtend") {
		d.Data.Profile.PutProfileExtend(ctx, userID, v, first(needList(upsert, "userExtend")))
	}
	if upsert.Has("userGhost") {
		for _, g := range objs(upsert, "userGhost") {
			d.Data.Profile.PutProfileGhost(ctx, userID, v, g)
		}
	}
	if nonEmpty(upsert, "userOption") {
		d.Data.Profile.PutProfileOption(ctx, userID, v, first(needList(upsert, "userOption")), true)
	}
	if nonEmpty(upsert, "userRatingList") {
		d.Data.Profile.PutProfileRating(ctx, userID, v, first(needList(upsert, "userRatingList")))
	}
	if nonEmpty(upsert, "userActivityList") {
		acts := first(needList(upsert, "userActivityList"))
		acts.Range(func(_ string, val any) bool {
			l, ok := val.([]any)
			if !ok {
				raise("TypeError", "activity list is not iterable")
			}
			for _, a := range l {
				d.Data.Profile.PutProfileActivity(ctx, userID, asObj(a))
			}
			return true
		})
	}
	if nonEmpty(upsert, "userChargeList") {
		for _, c := range objs(upsert, "userChargeList") {
			c.Set("purchaseDate", strReplace(need(c, "purchaseDate"), ".0", ""))
			d.Data.Item.PutCharge(ctx, userID, need(c, "chargeId"), need(c, "stock"),
				dxChargeDate(need(c, "purchaseDate")), dxChargeDate(need(c, "validDate")))
		}
	}
	if nonEmpty(upsert, "userCharacterList") {
		for _, c := range objs(upsert, "userCharacterList") {
			d.Data.Item.PutCharacter(ctx, userID, need(c, "characterId"), need(c, "level"), need(c, "awakening"), need(c, "useCount"))
		}
	}
	if nonEmpty(upsert, "userItemList") {
		for _, it := range objs(upsert, "userItemList") {
			var itemID, itemKind int64
			if pyEq(need(it, "itemKind"), 4) {
				id := pyInt(need(it, "itemId"))
				itemID = floorMod(id, 1000000)
				itemKind = floorDiv(id, 1000000)
			} else {
				itemID = pyInt(need(it, "itemId"))
				itemKind = pyInt(need(it, "itemKind"))
			}
			d.Data.Item.PutItem(ctx, userID, itemKind, itemID, need(it, "stock"), need(it, "isValid"))
		}
	}
	if nonEmpty(upsert, "userLoginBonusList") {
		for _, lb := range objs(upsert, "userLoginBonusList") {
			d.Data.Item.PutLoginBonus(ctx, userID, need(lb, "bonusId"), need(lb, "point"), need(lb, "isCurrent"), need(lb, "isComplete"))
		}
	}
	if nonEmpty(upsert, "userMapList") {
		for _, m := range objs(upsert, "userMapList") {
			d.Data.Item.PutMap(ctx, userID, need(m, "mapId"), need(m, "distance"), need(m, "isLock"), need(m, "isClear"), need(m, "isComplete"))
		}
	}
	if nonEmpty(upsert, "userMusicDetailList") {
		for _, m := range objs(upsert, "userMusicDetailList") {
			d.Data.Score.PutBestScore(ctx, userID, m, true)
		}
	}
	if nonEmpty(upsert, "userCourseList") {
		for _, c := range objs(upsert, "userCourseList") {
			d.Data.Score.PutCourse(ctx, userID, c)
		}
	}
	if nonEmpty(upsert, "userFavoriteList") {
		for _, f := range objs(upsert, "userFavoriteList") {
			kind := getDef(f, "kind", getDef(f, "itemKind", nil))
			if kind != nil {
				d.Data.Item.PutFavorite(ctx, userID, kind, need(f, "itemIdList"))
			}
		}
	}
	if nonEmpty(upsert, "userFavoritemusicList") {
		for _, f := range objs(upsert, "userFavoritemusicList") {
			d.Data.Item.AddFavMusic(ctx, userID, need(f, "id"), need(f, "orderId"))
		}
	}
	if nonEmpty(upsert, "userFriendSeasonRankingList") {
		for _, fsr := range objs(upsert, "userFriendSeasonRankingList") {
			// A one-element tuple in the Python, which MySQL reads as the
			// datetime itself.
			fsr.Set("recordDate", strptimeDT(need(fsr, "recordDate"), ".0"))
			d.Data.Item.PutFriendSeasonRanking(ctx, userID, fsr)
		}
	}
	if upsert.Has("user2pPlaylog") {
		d.Data.Score.PutPlaylog2p(ctx, userID, asObj(upsert.Get("user2pPlaylog")))
	}
	if nonEmpty(upsert, "userIntimateList") {
		for _, in := range objs(upsert, "userIntimateList") {
			d.Data.Profile.PutIntimacy(ctx, userID, need(in, "partnerId"), need(in, "intimateLevel"), need(in, "intimateCountRewarded"))
		}
	}
	if nonEmpty(upsert, "userKaleidxScopeList") {
		for _, k := range objs(upsert, "userKaleidxScopeList") {
			d.Data.Score.PutUserKaleidxscope(ctx, userID, k)
		}
	}
	return jsonx.O("returnCode", 1, "apiName", "UpsertUserAllApi")
}

// HandleGetUserDataApiRequest is Mai2DX.handle_get_user_data_api_request.
func (d *DX) HandleGetUserDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	p := d.Data.Profile.GetProfileDetail(ctx, uid(data), d.ver(), true)
	if p == nil {
		return nil
	}
	return jsonx.O("userId", need(data, "userId"), "userData", asdict(p, "id", "user", "version"))
}

// HandleGetUserExtendApiRequest is Mai2DX.handle_get_user_extend_api_request.
func (d *DX) HandleGetUserExtendApiRequest(ctx context.Context, data *jsonx.Obj) any {
	e := d.Data.Profile.GetProfileExtend(ctx, uid(data), d.ver())
	if e == nil {
		return nil
	}
	return jsonx.O("userId", need(data, "userId"), "userExtend", asdict(e, "id", "user", "version"))
}

// HandleGetUserOptionApiRequest is Mai2DX.handle_get_user_option_api_request.
func (d *DX) HandleGetUserOptionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	o := d.Data.Profile.GetProfileOption(ctx, uid(data), d.ver(), true)
	if o == nil {
		return nil
	}
	return jsonx.O("userId", need(data, "userId"), "userOption", asdict(o, "id", "user", "version"))
}

// cardList is the card loop shared by the DX get_user_card handlers.
func cardList(rows []db.Row, maxCt int64) []any {
	lst := []any{}
	for _, r := range head(rows, maxCt) {
		c := asdict(r, "id", "user")
		c.Set("startDate", pyStrftime(c.Get("startDate"), DateTimeFormat))
		c.Set("endDate", pyStrftime(c.Get("endDate"), DateTimeFormat))
		lst = append(lst, c)
	}
	return lst
}

// HandleGetUserCardApiRequest is Mai2DX.handle_get_user_card_api_request.
func (d *DX) HandleGetUserCardApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID, nextIdx, maxCt := pageArgs(data)
	rows := d.Data.Item.GetCards(ctx, pyInt(userID), nil, i64(maxCt+1), i64(nextIdx))
	if rows == nil {
		return jsonx.O("userId", userID, "nextIndex", 0, "userCardList", []any{})
	}
	lst := cardList(rows, maxCt)
	if int64(len(rows)) > maxCt {
		nextIdx += maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", need(data, "userId"), "nextIndex", nextIdx, "userCardList", lst)
}

// HandleGetUserItemApiRequest is Mai2DX.handle_get_user_item_api_request.
func (d *DX) HandleGetUserItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID, ni, maxCt := pageArgs(data)
	kind := floorDiv(ni, 10000000000)
	nextIdx := floorMod(ni, 10000000000)
	items := []any{}
	var rows []db.Row
	if kind == 4 {
		rows = d.Data.Item.GetPresentsByVersionUser(ctx, d.ver(), pyInt(userID), true, true, i64(maxCt+1), i64(nextIdx))
		if rows == nil {
			return jsonx.O("userId", userID, "nextIndex", 0, "itemKind", kind, "userItemList", []any{})
		}
		for _, r := range head(rows, maxCt) {
			d.Log.Infof("Give user %s %sx item %s (kind %s) as present", jsonx.ToStr(userID), jsonx.ToStr(r.Get("stock")),
				jsonx.ToStr(r.Get("itemId")), jsonx.ToStr(r.Get("itemKind")))
			items = append(items, jsonx.O(
				"itemId", pyInt(r.Get("itemKind"))*1000000+pyInt(r.Get("itemId")),
				"itemKind", kind,
				"stock", r.Get("stock"),
				"isValid", true,
			))
		}
	} else {
		rows = d.Data.Item.GetItems(ctx, pyInt(userID), &kind, i64(maxCt+1), i64(nextIdx))
		if rows == nil {
			return jsonx.O("userId", userID, "nextIndex", 0, "itemKind", kind, "userItemList", []any{})
		}
		for _, r := range head(rows, maxCt) {
			items = append(items, asdict(r, "id", "user"))
		}
	}
	if int64(len(rows)) > maxCt {
		nextIdx = kind*10000000000 + nextIdx + maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", userID, "nextIndex", nextIdx, "itemKind", kind, "userItemList", items)
}

// HandleGetUserCharacterApiRequest is Mai2DX.handle_get_user_character_api_request.
func (d *DX) HandleGetUserCharacterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	chars := d.Data.Item.GetCharacters(ctx, uid(data))
	if chars == nil {
		raise("TypeError", "'NoneType' object is not iterable")
	}
	lst := []any{}
	for _, c := range chars {
		lst = append(lst, asdict(c, "id", "user"))
	}
	return jsonx.O("userId", need(data, "userId"), "userCharacterList", lst)
}

// HandleGetUserRivalDataApiRequest is handle_get_user_rival_data_api_request.
func (d *DX) HandleGetUserRivalDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := getDef(data, "userId", 0)
	rivalID := getDef(data, "rivalId", 0)
	if !jsonx.Truthy(userID) || !jsonx.Truthy(rivalID) {
		return jsonx.New()
	}
	pf := d.Data.Profile.GetProfileDetail(ctx, pyInt(rivalID), d.ver(), true)
	if pf == nil || pf.Len() == 0 {
		return jsonx.New()
	}
	return jsonx.O("userId", userID, "userRivalData", jsonx.O("rivalId", rivalID, "rivalName", pf.Get("userName")))
}

// HandleGetUserRivalMusicApiRequest is handle_get_user_rival_music_api_request.
func (d *DX) HandleGetUserRivalMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := need(data, "userId")
	rivalID := need(data, "rivalId")
	nextIdx := needInt(data, "nextIndex")
	maxCt := int64(100)
	levels := []int64{}
	for _, x := range needList(data, "userRivalMusicLevelList") {
		levels = append(levels, pyInt(need(asObj(x), "level")))
	}
	rows := d.Data.Score.GetBestScores(ctx, pyInt(rivalID), nil, true, i64(maxCt+1), i64(nextIdx), levels)
	if rows == nil {
		d.Log.Debugf("handle_get_user_rival_music_api_request: get_best_scores returned None!")
		return jsonx.O("userId", userID, "rivalId", rivalID, "nextIndex", 0, "userRivalMusicList", []any{})
	}
	musicList := []any{}
	returned := 0
	for i := 0; i < len(rows); {
		key := rows[i].Get("musicId")
		details := []any{}
		for i < len(rows) && pyEq(rows[i].Get("musicId"), key) {
			r := rows[i]
			details = append(details, jsonx.O("level", r.Get("level"), "achievement", r.Get("achievement"), "deluxscoreMax", r.Get("deluxscoreMax")))
			i++
		}
		musicList = append(musicList, jsonx.O("musicId", key, "userRivalMusicDetailList", details))
		returned += len(details)
		if int64(len(musicList)) >= maxCt {
			break
		}
	}
	if returned < len(rows) {
		nextIdx += maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", userID, "rivalId", rivalID, "nextIndex", nextIdx, "userRivalMusicList", musicList)
}

// HandleGetUserNewItemApiRequest is handle_get_user_new_item_api_request.
func (d *DX) HandleGetUserNewItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := need(data, "userId")
	getDef(data, "version", 1041000)
	getDef(data, "userPlaylogList", []any{})
	return jsonx.O("userId", userID, "itemKind", -1, "itemId", -1)
}

// HandleGetUserMusicApiRequest is Mai2DX.handle_get_user_music_api_request.
func (d *DX) HandleGetUserMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := getDef(data, "userId", 0)
	nextIdx := pyInt(getDef(data, "nextIndex", 0))
	maxCt := pyInt(getDef(data, "maxCount", 50))

	if numLE(userID, 0) {
		d.Log.Warnf("handle_get_user_music_api_request: Could not find userid in data, or userId is 0")
		return jsonx.New()
	}
	rows := d.Data.Score.GetBestScores(ctx, pyInt(userID), nil, true, i64(maxCt+1), i64(nextIdx), nil)
	if rows == nil {
		d.Log.Debugf("handle_get_user_music_api_request: get_best_scores returned None!")
		return jsonx.O("userId", userID, "nextIndex", 0, "userMusicList", []any{})
	}
	musicList, returned := groupMusic(rows, maxCt)
	if returned < len(rows) {
		nextIdx += maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", userID, "nextIndex", nextIdx, "userMusicList", musicList)
}

// HandleUserLoginApiRequest is Mai2DX.handle_user_login_api_request.
func (d *DX) HandleUserLoginApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret := d.Base.HandleUserLoginApiRequest(ctx, data)
	o, ok := ret.(*jsonx.Obj)
	if ret == nil || !ok || o.Len() == 0 {
		return ret
	}
	o.Set("loginId", getDef(o, "loginCount", 0))
	return o
}

// HandleGetUserIntimateApiRequest is handle_get_user_intimate_api_request.
func (d *DX) HandleGetUserIntimateApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rows := d.Data.Profile.GetIntimacy(ctx, uid(data))
	if rows == nil {
		return jsonx.New()
	}
	lst := []any{}
	for _, i := range rows {
		lst = append(lst, jsonx.O("partnerId", i.Get("partnerId"), "intimateLevel", i.Get("intimateLevel"),
			"intimateCountRewarded", i.Get("intimateCountRewarded")))
	}
	return jsonx.O("userId", need(data, "userId"), "length", len(lst), "userIntimateList", lst)
}

// HandleCmGetUserPreviewApiRequest is handle_cm_get_user_preview_api_request.
func (d *DX) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	p := d.Data.Profile.GetProfileDetail(ctx, uid(data), d.ver(), true)
	if p == nil {
		return jsonx.New()
	}
	return jsonx.O(
		"userName", p.Get("userName"),
		"rating", p.Get("playerRating"),
		"lastDataVersion", "1.20.00",
		"isLogin", false,
		"isExistSellingCard", true,
	)
}

// HandleCmGetUserDataApiRequest is handle_cm_get_user_data_api_request.
func (d *DX) HandleCmGetUserDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	p := d.Data.Profile.GetProfileDetail(ctx, uid(data), d.ver(), true)
	cards := d.Data.Card.GetUserCards(ctx, uid(data))
	if len(cards) == 0 {
		d.Log.Errorf("handle_get_user_data_api_request: Internal error - No cards found for user id %s", jsonx.ToStr(need(data, "userId")))
		return jsonx.New()
	}
	if p == nil {
		raise("AttributeError", "'NoneType' object has no attribute '_asdict'")
	}
	return jsonx.O("userId", need(data, "userId"), "userData", asdict(p, "id", "user", "version"))
}

// HandleCmLoginApiRequest is handle_cm_login_api_request.
func (d *DX) HandleCmLoginApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1)
}

// HandleCmLogoutApiRequest is handle_cm_logout_api_request.
func (d *DX) HandleCmLogoutApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1)
}

// HandleCmGetSellingCardApiRequest is handle_cm_get_selling_card_api_request.
func (d *DX) HandleCmGetSellingCardApiRequest(ctx context.Context, data *jsonx.Obj) any {
	cards := d.Data.Static.GetEnabledCards(ctx, d.ver())
	if cards == nil {
		return jsonx.O("length", 0, "sellingCardList", []any{})
	}
	lst := []any{}
	for _, c := range cards {
		tmp := asdict(c, "id", "version", "cardName", "enabled")
		for _, k := range []string{"startDate", "endDate", "noticeStartDate", "noticeEndDate"} {
			tmp.Set(k, pyStrftime(tmp.Get(k), DateTimeFormat))
		}
		lst = append(lst, tmp)
	}
	return jsonx.O("length", len(lst), "sellingCardList", lst)
}

// HandleCmGetUserCardApiRequest is handle_cm_get_user_card_api_request.
func (d *DX) HandleCmGetUserCardApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID, nextIdx, maxCt := pageArgs(data)
	rows := d.Data.Item.GetCards(ctx, pyInt(userID), nil, i64(maxCt+1), i64(nextIdx))
	if rows == nil {
		return jsonx.O("returnCode", 1, "length", 0, "nextIndex", 0, "userCardList", []any{})
	}
	lst := cardList(rows, maxCt)
	if int64(len(rows)) > maxCt {
		nextIdx += maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("returnCode", 1, "length", len(lst), "nextIndex", nextIdx, "userCardList", lst)
}

// HandleCmGetUserItemApiRequest is handle_cm_get_user_item_api_request. The
// Python awaited self.handle_get_user_item_api_request and dropped the
// result, so the answer is None ({"returnCode": 1} on the wire).
func (d *DX) HandleCmGetUserItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	selfCall(ctx, d.Self(), "HandleGetUserItemApiRequest", data)
	return nil
}

// HandleCmGetUserCharacterApiRequest is handle_cm_get_user_character_api_request.
func (d *DX) HandleCmGetUserCharacterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	chars := d.Data.Item.GetCharacters(ctx, uid(data))
	if chars == nil {
		raise("TypeError", "'NoneType' object is not iterable")
	}
	lst := []any{}
	for _, c := range chars {
		lst = append(lst, jsonx.O(
			"characterId", c.Get("characterId"),
			"point", 0,
			"count", 0,
			"level", c.Get("level"),
			"nextAwake", 0,
			"nextAwakePercent", 0,
			"favorite", false,
			"awakening", c.Get("awakening"),
			"useCount", c.Get("useCount"),
		))
	}
	return jsonx.O("returnCode", 1, "length", len(lst), "userCharacterList", lst)
}

// HandleCmGetUserCardPrintErrorApiRequest is handle_cm_get_user_card_print_error_api_request.
func (d *DX) HandleCmGetUserCardPrintErrorApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("length", 0, "userPrintDetailList", []any{})
}

var dateRe = regexp.MustCompile(`^(\d{4})-(\d{1,2})-(\d{1,2})$`)

// strptimeDate is datetime.strptime(v, "%Y-%m-%d").
func strptimeDate(v any) time.Time {
	s, _ := v.(string)
	m := dateRe.FindStringSubmatch(s)
	if m == nil {
		raise("ValueError", "time data %s does not match format '%%Y-%%m-%%d'", jsonx.ToStr(v))
	}
	y, _ := strconv.Atoi(m[1])
	mo, _ := strconv.Atoi(m[2])
	dd, _ := strconv.Atoi(m[3])
	t := time.Date(y, time.Month(mo), dd, 0, 0, 0, 0, time.Local)
	if mo < 1 || mo > 12 || t.Day() != dd {
		raise("ValueError", "day is out of range for month")
	}
	return t
}

// HandleCmUpsertUserPrintApiRequest is handle_cm_upsert_user_print_api_request.
func (d *DX) HandleCmUpsertUserPrintApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	upsert := needObj(data, "userPrintDetail")

	var sb strings.Builder
	for range 20 {
		sb.WriteString(strconv.Itoa(rand.IntN(10)))
	}
	serialID := sb.String()

	start := time.Now().UTC()
	end := time.Now().UTC().Add(15 * 24 * time.Hour)
	startN := time.Date(start.Year(), start.Month(), start.Day(), start.Hour(), start.Minute(), start.Second(), start.Nanosecond(), time.Local)
	endN := time.Date(end.Year(), end.Month(), end.Day(), end.Hour(), end.Minute(), end.Second(), end.Nanosecond(), time.Local)

	card := needObj(upsert, "userCard")
	d.Data.Item.PutCard(ctx, userID, need(card, "cardId"), need(card, "cardTypeId"), need(card, "charaId"), need(card, "mapId"), startN, endN)

	if ext := d.Data.Profile.GetProfileExtend(ctx, userID, d.ver()); ext != nil && ext.Len() > 0 {
		e := ext.Clone()
		sel, ok := need(e, "selectedCardList").([]any)
		if !ok {
			raise("TypeError", "argument of type 'NoneType' is not iterable")
		}
		typ := need(card, "cardTypeId")
		found := false
		for _, s := range sel {
			if pyEq(s, typ) {
				found = true
				break
			}
		}
		if !found {
			sel = append([]any{typ}, sel...)
		}
		e.Set("selectedCardList", sel)
		d.Data.Profile.PutProfileExtend(ctx, userID, d.ver(), e)
	}

	popKey(upsert, "userCard", "serialId")
	upsert.Set("printDate", strptimeDate(need(upsert, "printDate")))
	d.Data.Item.PutUserPrintDetail(ctx, userID, serialID, upsert)

	return jsonx.O(
		"returnCode", 1,
		"orderId", 0,
		"serialId", serialID,
		"startDate", jsonx.Strftime(start, DateTimeFormat),
		"endDate", jsonx.Strftime(end, DateTimeFormat),
	)
}

// HandleCmUpsertUserPrintlogApiRequest is handle_cm_upsert_user_printlog_api_request.
func (d *DX) HandleCmUpsertUserPrintlogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "orderId", 0, "serialId", need(needObj(data, "userPrintlog"), "serialId"))
}

// HandleCmUpsertBuyCardApiRequest is handle_cm_upsert_buy_card_api_request.
func (d *DX) HandleCmUpsertBuyCardApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1)
}
