package mai2

import (
	"bytes"
	"context"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// Base is Mai2Base (base.py), the root of the version chain. Later versions
// embed it; methods they redefine override the promoted ones, and code
// that Python wrote as self.handle_xxx(...) goes through self (the
// outermost version object) so the override is honoured.
type Base struct {
	Core           *config.Core
	Cfg            *Config
	Data           *Data
	Log            *logging.Logger
	Version        int
	CanDeliver     bool
	CanUsbdl       bool
	OldServer      string
	DateTimeFormat string

	self any
}

// NewBase is Mai2Base.__init__.
func NewBase(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *Base {
	if log == nil {
		log = logging.Nop()
	}
	b := &Base{
		Core:           core,
		Cfg:            cfg,
		Data:           data,
		Log:            log,
		Version:        VerMaimai,
		DateTimeFormat: "%Y-%m-%d %H:%M:%S",
	}
	if !core.Server.IsUsingProxy() && core.TitlePort() != 80 {
		b.OldServer = fmt.Sprintf("http://%s:%d/SDEY/197/MaimaiServlet/", core.Server.Hostname(), core.TitlePort())
	} else {
		b.OldServer = fmt.Sprintf("http://%s/SDEY/197/MaimaiServlet/", core.Server.Hostname())
	}
	b.self = b
	return b
}

// Self is the outermost version object (Python's self).
func (b *Base) Self() any { return b.self }

// SetSelf sets the object virtual calls dispatch on. Version constructors
// call it with themselves.
func (b *Base) SetSelf(v any) { b.self = v }

func (b *Base) ver() int64 { return int64(b.Version) }

var hmRe = regexp.MustCompile(`^(\d{1,2}):(\d{1,2})$`)

// rebootTimes is the reboot window logic of handle_get_game_setting_api_request.
func (b *Base) rebootTimes() (string, string) {
	if b.Core.Title.RebootStartTime() == "" || b.Core.Title.RebootEndTime() == "" {
		now := time.Now().UTC()
		return jsonx.Strftime(now.Add(6*time.Hour), b.DateTimeFormat), jsonx.Strftime(now.Add(7*time.Hour), b.DateTimeFormat)
	}
	jst, err := time.LoadLocation("Asia/Tokyo")
	if err != nil {
		jst = time.FixedZone("JST", 9*3600)
	}
	today := time.Now().In(jst)
	conv := func(hm string) string {
		m := hmRe.FindStringSubmatch(hm)
		h, _ := strconv.Atoi(safeIdx(m, 1))
		mi, _ := strconv.Atoi(safeIdx(m, 2))
		if m == nil || h > 23 || mi > 59 {
			raise("ValueError", "time data '%s' does not match format '%%H:%%M'", hm)
		}
		d := time.Date(today.Year(), today.Month(), today.Day(), h, mi, 0, 0, jst)
		return jsonx.Strftime(d, b.DateTimeFormat)
	}
	return conv(b.Core.Title.RebootStartTime()), conv(b.Core.Title.RebootEndTime())
}

func safeIdx(m []string, i int) string {
	if i < len(m) {
		return m[i]
	}
	return ""
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (b *Base) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	rebootStart, rebootEnd := b.rebootTimes()
	movie := "movie"
	if b.Cfg.UploadsMovies() {
		movie = b.OldServer + "api/movie"
	}
	deliver := ""
	if b.CanDeliver && b.Cfg.DeliverEnable() {
		deliver = b.OldServer + "deliver/"
	}
	usbdl := ""
	if b.CanDeliver && b.Cfg.DeliverUdbdlEnable() {
		usbdl = b.OldServer + "usbdl/"
	}
	return jsonx.O(
		"isDevelop", false,
		"isAouAccession", false,
		"gameSetting", jsonx.O(
			"isMaintenance", false,
			"requestInterval", 1800,
			"rebootStartTime", rebootStart,
			"rebootEndTime", rebootEnd,
			"movieUploadLimit", 100,
			"movieStatus", 1,
			"movieServerUri", movie,
			"deliverServerUri", deliver,
			"oldServerUri", b.OldServer+"old",
			"usbDlServerUri", usbdl,
		),
	)
}

// HandleGetGameRankingApiRequest is handle_get_game_ranking_api_request.
func (b *Base) HandleGetGameRankingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("length", 0, "gameRankingList", []any{})
}

// HandleGetGameTournamentInfoApiRequest is handle_get_game_tournament_info_api_request.
func (b *Base) HandleGetGameTournamentInfoApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("length", 0, "gameTournamentInfoList", []any{})
}

// HandleGetGameEventApiRequest is handle_get_game_event_api_request.
func (b *Base) HandleGetGameEventApiRequest(ctx context.Context, data *jsonx.Obj) any {
	events := b.Data.Static.GetEnabledEvents(ctx, b.ver())
	if len(events) == 0 {
		b.Log.Warnf("No enabled events, did you run the reader?")
		return jsonx.O("type", need(data, "type"), "length", 0, "gameEventList", []any{})
	}
	lst := []any{}
	for _, ev := range events {
		lst = append(lst, jsonx.O(
			"type", ev.Get("type"),
			"id", ev.Get("eventId"),
			"startDate", pyStrftime(ev.Get("startDate"), DateTimeFormat+".0"),
			"endDate", "2099-12-31 00:00:00.0",
		))
	}
	return jsonx.O("type", need(data, "type"), "length", len(lst), "gameEventList", lst)
}

// HandleGetGameNgMusicIdApiRequest is handle_get_game_ng_music_id_api_request.
func (b *Base) HandleGetGameNgMusicIdApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("length", 0, "musicIdList", []any{})
}

// HandleGetGameChargeApiRequest is handle_get_game_charge_api_request.
func (b *Base) HandleGetGameChargeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	charges := b.Data.Static.GetEnabledTickets(ctx, b.ver(), 1)
	if charges == nil {
		return jsonx.O("length", 0, "gameChargeList", []any{})
	}
	lst := []any{}
	for i, c := range charges {
		lst = append(lst, jsonx.O(
			"orderId", i+1,
			"chargeId", c.Get("ticketId"),
			"price", c.Get("price"),
			"startDate", "2017-12-05 07:00:00.0",
			"endDate", "2099-12-31 00:00:00.0",
		))
	}
	return jsonx.O("length", len(lst), "gameChargeList", lst)
}

// HandleUpsertClientSettingApiRequest is handle_upsert_client_setting_api_request.
func (b *Base) HandleUpsertClientSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "UpsertClientSettingApi")
}

// HandleUpsertClientUploadApiRequest is handle_upsert_client_upload_api_request.
func (b *Base) HandleUpsertClientUploadApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "UpsertClientUploadApi")
}

// HandleUpsertClientBookkeepingApiRequest is handle_upsert_client_bookkeeping_api_request.
func (b *Base) HandleUpsertClientBookkeepingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "UpsertClientBookkeepingApi")
}

// HandleUpsertClientTestmodeApiRequest is handle_upsert_client_testmode_api_request.
func (b *Base) HandleUpsertClientTestmodeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "UpsertClientTestmodeApi")
}

// HandleGetUserPreviewApiRequest is handle_get_user_preview_api_request.
func (b *Base) HandleGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	p := b.Data.Profile.GetProfileDetail(ctx, uid(data), b.ver(), false)
	w := b.Data.Profile.GetWebOption(ctx, uid(data), b.ver())
	if p == nil || w == nil {
		return jsonx.New()
	}
	return jsonx.O(
		"userId", need(data, "userId"),
		"userName", p.Get("userName"),
		"isLogin", false,
		"lastDataVersion", p.Get("lastDataVersion"),
		"lastLoginDate", p.Get("lastPlayDate"),
		"lastPlayDate", p.Get("lastPlayDate"),
		"playerRating", p.Get("playerRating"),
		"nameplateId", p.Get("nameplateId"),
		"frameId", p.Get("frameId"),
		"iconId", p.Get("iconId"),
		"trophyId", p.Get("trophyId"),
		"dispRate", w.Get("dispRate"),
		"dispRank", w.Get("dispRank"),
		"dispHomeRanker", w.Get("dispHomeRanker"),
		"dispTotalLv", w.Get("dispTotalLv"),
		"totalLv", p.Get("totalLv"),
	)
}

// HandleUserLoginApiRequest is handle_user_login_api_request.
func (b *Base) HandleUserLoginApiRequest(ctx context.Context, data *jsonx.Obj) any {
	profile := b.Data.Profile.GetProfileDetail(ctx, uid(data), b.ver(), true)
	consec := b.Data.Profile.GetConsecLogin(ctx, uid(data), b.ver())

	var lastLoginDate, loginCt any
	if profile != nil {
		lastLoginDate = profile.Get("lastLoginDate")
		loginCt = profile.Get("playCount")
		if data.Has("regionId") {
			b.Data.Profile.PutProfileRegion(ctx, uid(data), need(data, "regionId"))
		}
	} else {
		loginCt = 0
		lastLoginDate = "2017-12-05 07:00:00.0"
	}

	var consecCt any
	if consec == nil || consec.Len() == 0 {
		consecCt = 1
	} else {
		if profile == nil {
			raise("TypeError", "'NoneType' object is not subscriptable")
		}
		last := strptimeDT(profile.Get("lastLoginDate"), ".%f").Unix()
		now := time.Now()
		todayMidnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.Local).Unix()
		yesterdayMidnight := todayMidnight - 86400
		switch {
		case last < todayMidnight:
			consecCt = pyInt(consec.Get("logins")) + 1
			b.Data.Profile.AddConsecLogin(ctx, uid(data), b.ver())
		case last < yesterdayMidnight:
			consecCt = 1
			b.Data.Profile.ResetConsecLogin(ctx, uid(data), b.ver())
		default:
			consecCt = consec.Get("logins")
		}
	}

	return jsonx.O(
		"returnCode", 1,
		"lastLoginDate", lastLoginDate,
		"loginCount", loginCt,
		"consecutiveLoginCount", consecCt,
	)
}

// HandleUploadUserPlaylogApiRequest is handle_upload_user_playlog_api_request.
func (b *Base) HandleUploadUserPlaylogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	playlog := needObj(data, "userPlaylog")
	b.Data.Score.PutPlaylog(ctx, userID, playlog, true)
	return jsonx.O("returnCode", 1, "apiName", "UploadUserPlaylogApi")
}

// HandleUpsertUserChargelogApiRequest is handle_upsert_user_chargelog_api_request.
func (b *Base) HandleUpsertUserChargelogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	charge := needObj(data, "userCharge")
	charge.Set("purchaseDate", strReplace(need(charge, "purchaseDate"), ".0", ""))
	b.Data.Item.PutCharge(ctx, userID, need(charge, "chargeId"), need(charge, "stock"),
		need(charge, "purchaseDate"), need(charge, "validDate"))
	return jsonx.O("returnCode", 1, "apiName", "UpsertUserChargelogApi")
}

// strReplace is str.replace(old, new) (every occurrence).
func strReplace(v any, old, new string) string {
	s := pyStr(v)
	out := ""
	for {
		i := indexOf(s, old)
		if i < 0 {
			return out + s
		}
		out += s[:i] + new
		s = s[i+len(old):]
	}
}

func indexOf(s, sub string) int {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}

// isGuest is the guest-play check of the upsert_user_all handlers.
func (b *Base) isGuest(userID int64) bool {
	if userID&0x1000000000001 == 0x1000000000001 {
		b.Log.Infof("Guest play from place ID %d, ignoring.", userID&0xFFFC00000000)
		return true
	}
	return false
}

// nonEmpty is `key in upsert and len(upsert[key]) > 0`.
func nonEmpty(o *jsonx.Obj, k string) bool {
	return o.Has(k) && pyLen(o.Get(k)) > 0
}

// objs is the list at o[k] with each element used as a dict.
func objs(o *jsonx.Obj, k string) []*jsonx.Obj {
	l := needList(o, k)
	out := make([]*jsonx.Obj, len(l))
	for i, v := range l {
		out[i] = asObj(v)
	}
	return out
}

// HandleUpsertUserAllApiRequest is handle_upsert_user_all_api_request.
func (b *Base) HandleUpsertUserAllApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	upsert := needObj(data, "upsertUserAll")

	if b.isGuest(userID) {
		return jsonx.O("returnCode", 1, "apiName", "UpsertUserAllApi")
	}

	if nonEmpty(upsert, "userData") {
		d := first(needList(upsert, "userData"))
		popKey(d, "accessCode", "userId")
		b.Data.Profile.PutProfileDetail(ctx, userID, b.ver(), d, false)
	}
	if nonEmpty(upsert, "userWebOption") {
		w := first(needList(upsert, "userWebOption"))
		w.Set("isNetMember", true)
		b.Data.Profile.PutWebOption(ctx, userID, b.ver(), w)
	}
	if nonEmpty(upsert, "userGradeStatusList") {
		b.Data.Profile.PutGradeStatus(ctx, userID, first(needList(upsert, "userGradeStatusList")))
	}
	if nonEmpty(upsert, "userBossList") {
		b.Data.Profile.PutBossList(ctx, userID, first(needList(upsert, "userBossList")))
	}
	if nonEmpty(upsert, "userPlaylogList") {
		for _, pl := range objs(upsert, "userPlaylogList") {
			b.Data.Score.PutPlaylog(ctx, userID, pl, false)
		}
	}
	if nonEmpty(upsert, "userExtend") {
		b.Data.Profile.PutProfileExtend(ctx, userID, b.ver(), first(needList(upsert, "userExtend")))
	}
	if upsert.Has("userGhost") {
		for _, g := range objs(upsert, "userGhost") {
			b.Data.Profile.PutProfileGhost(ctx, userID, b.ver(), g)
		}
	}
	if upsert.Has("userRecentRatingList") {
		b.Data.Profile.PutRecentRating(ctx, userID, upsert.Get("userRecentRatingList"))
	}
	if nonEmpty(upsert, "userOption") {
		o := first(needList(upsert, "userOption"))
		popKey(o, "userId")
		b.Data.Profile.PutProfileOption(ctx, userID, b.ver(), o, false)
	}
	if nonEmpty(upsert, "userRatingList") {
		b.Data.Profile.PutProfileRating(ctx, userID, b.ver(), first(needList(upsert, "userRatingList")))
	}
	if nonEmpty(upsert, "userActivityList") {
		for _, act := range objs(upsert, "userActivityList") {
			b.Data.Profile.PutProfileActivity(ctx, userID, act)
		}
	}
	if nonEmpty(upsert, "userChargeList") {
		for _, c := range objs(upsert, "userChargeList") {
			c.Set("purchaseDate", strReplace(need(c, "purchaseDate"), ".0", ""))
			b.Data.Item.PutCharge(ctx, userID, need(c, "chargeId"), need(c, "stock"), need(c, "purchaseDate"), need(c, "validDate"))
		}
	}
	if nonEmpty(upsert, "userCharacterList") {
		for _, c := range objs(upsert, "userCharacterList") {
			b.Data.Item.PutCharacter_(ctx, userID, c)
		}
	}
	if nonEmpty(upsert, "userItemList") {
		for _, it := range objs(upsert, "userItemList") {
			b.Data.Item.PutItem(ctx, userID, needInt(it, "itemKind"), needInt(it, "itemId"), need(it, "stock"), true)
		}
	}
	if nonEmpty(upsert, "userLoginBonusList") {
		for _, lb := range objs(upsert, "userLoginBonusList") {
			b.Data.Item.PutLoginBonus(ctx, userID, need(lb, "bonusId"), need(lb, "point"), need(lb, "isCurrent"), need(lb, "isComplete"))
		}
	}
	if nonEmpty(upsert, "userMapList") {
		for _, m := range objs(upsert, "userMapList") {
			b.Data.Item.PutMap(ctx, userID, need(m, "mapId"), need(m, "distance"), need(m, "isLock"), need(m, "isClear"), need(m, "isComplete"))
		}
	}
	if nonEmpty(upsert, "userMusicDetailList") {
		for _, m := range objs(upsert, "userMusicDetailList") {
			b.Data.Score.PutBestScore(ctx, userID, m, false)
		}
	}
	if nonEmpty(upsert, "userCourseList") {
		for _, c := range objs(upsert, "userCourseList") {
			b.Data.Score.PutCourse(ctx, userID, c)
		}
	}
	if nonEmpty(upsert, "userFavoriteList") {
		for _, f := range objs(upsert, "userFavoriteList") {
			b.Data.Item.PutFavorite(ctx, userID, need(f, "kind"), need(f, "itemIdList"))
		}
	}
	if nonEmpty(upsert, "userFriendSeasonRankingList") {
		for _, fsr := range objs(upsert, "userFriendSeasonRankingList") {
			// Python stored a one-element tuple, which MySQL reads as the
			// datetime itself.
			fsr.Set("recordDate", strptimeDT(need(fsr, "recordDate"), ".0"))
			b.Data.Item.PutFriendSeasonRanking(ctx, userID, fsr)
		}
	}
	return jsonx.O("returnCode", 1, "apiName", "UpsertUserAllApi")
}

// HandleUserLogoutApiRequest is handle_user_logout_api_request.
func (b *Base) HandleUserLogoutApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1)
}

// HandleGetUserDataApiRequest is handle_get_user_data_api_request.
func (b *Base) HandleGetUserDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	p := b.Data.Profile.GetProfileDetail(ctx, uid(data), b.ver(), false)
	if p == nil {
		return nil
	}
	return jsonx.O("userId", need(data, "userId"), "userData", asdict(p, "id", "user", "version"))
}

// HandleGetUserExtendApiRequest is handle_get_user_extend_api_request.
func (b *Base) HandleGetUserExtendApiRequest(ctx context.Context, data *jsonx.Obj) any {
	e := b.Data.Profile.GetProfileExtend(ctx, uid(data), b.ver())
	if e == nil {
		return nil
	}
	return jsonx.O("userId", need(data, "userId"), "userExtend", asdict(e, "id", "user", "version"))
}

// HandleGetUserOptionApiRequest is handle_get_user_option_api_request.
func (b *Base) HandleGetUserOptionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	o := b.Data.Profile.GetProfileOption(ctx, uid(data), b.ver(), false)
	if o == nil {
		return nil
	}
	return jsonx.O("userId", need(data, "userId"), "userOption", asdict(o, "id", "user", "version"))
}

// HandleGetUserCardApiRequest is handle_get_user_card_api_request.
func (b *Base) HandleGetUserCardApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := needInt(data, "userId")
	nextIdx := needInt(data, "nextIndex")
	maxCt := needInt(data, "maxCount")

	cards := b.Data.Item.GetCards(ctx, userID, nil, i64(maxCt+1), i64(nextIdx))
	if len(cards) == 0 {
		return jsonx.O("userId", userID, "nextIndex", 0, "userCardList", []any{})
	}
	lst := []any{}
	for _, c := range head(cards, maxCt) {
		tmp := asdict(c, "id", "user")
		tmp.Set("startDate", pyStrftime(tmp.Get("startDate"), DateTimeFormat))
		tmp.Set("endDate", pyStrftime(tmp.Get("endDate"), DateTimeFormat))
		lst = append(lst, tmp)
	}
	if int64(len(cards)) > maxCt {
		nextIdx += maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", userID, "nextIndex", nextIdx, "userCardList", lst)
}

// HandleGetUserChargeApiRequest is handle_get_user_charge_api_request.
func (b *Base) HandleGetUserChargeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	charges := b.Data.Item.GetCharges(ctx, uid(data))
	if charges == nil {
		return jsonx.O("userId", need(data, "userId"), "length", 0, "userChargeList", []any{})
	}
	lst := []any{}
	for _, c := range charges {
		lst = append(lst, asdict(c, "id", "user"))
	}
	return jsonx.O("userId", need(data, "userId"), "length", len(lst), "userChargeList", lst)
}

// HandleGetUserPresentApiRequest is handle_get_user_present_api_request.
func (b *Base) HandleGetUserPresentApiRequest(ctx context.Context, data *jsonx.Obj) any {
	items := []any{}
	presents := b.Data.Item.GetPresentsByVersionUser(ctx, b.ver(), uid(data), false, false, nil, nil)
	if len(presents) > 0 {
		b.Log.Debugf("Found %d possible presents", len(presents))
		for _, p := range presents {
			if t, ok := p.Get("startDate").(time.Time); ok && t.Unix() > time.Now().Unix() {
				b.Log.Debugf("Present %v distribution hasn't started yet (begins %s)", p.Get("id"), jsonx.PyTimeStr(t))
				continue
			}
			if t, ok := p.Get("endDate").(time.Time); ok && t.Unix() < time.Now().Unix() {
				b.Log.Warnf("Present %v ended on %s and should be removed", p.Get("id"), jsonx.PyTimeStr(t))
				continue
			}
			test := b.Data.Item.GetItem(ctx, uid(data), pyInt(p.Get("itemKind")), pyInt(p.Get("itemId")))
			if test == nil || test.Len() == 0 {
				presID := pyInt(p.Get("itemKind"))*1000000 + pyInt(p.Get("itemId"))
				items = append(items, jsonx.O("itemId", presID, "itemKind", 4, "stock", p.Get("stock"), "isValid", true))
				b.Log.Infof("Give user %s %sx item %s (kind %s) as present", jsonx.ToStr(need(data, "userId")),
					jsonx.ToStr(p.Get("stock")), jsonx.ToStr(p.Get("itemId")), jsonx.ToStr(p.Get("itemKind")))
			}
		}
	}
	return jsonx.O("userId", getDef(data, "userId", 0), "length", len(items), "userPresentList", items)
}

// HandleGetTransferFriendApiRequest is handle_get_transfer_friend_api_request.
func (b *Base) HandleGetTransferFriendApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.New()
}

// HandleGetUserPresentEventApiRequest is handle_get_user_present_event_api_request.
func (b *Base) HandleGetUserPresentEventApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", getDef(data, "userId", 0), "length", 0, "userPresentEventList", []any{})
}

// HandleGetUserBossApiRequest is handle_get_user_boss_api_request.
func (b *Base) HandleGetUserBossApiRequest(ctx context.Context, data *jsonx.Obj) any {
	bl := b.Data.Profile.GetBossList(ctx, uid(data))
	if bl == nil {
		return jsonx.O("userId", getDef(data, "userId", 0), "userBossData", jsonx.New())
	}
	return jsonx.O("userId", getDef(data, "userId", 0), "userBossData", asdict(bl, "id", "user"))
}

// HandleGetUserItemApiRequest is handle_get_user_item_api_request.
func (b *Base) HandleGetUserItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := need(data, "userId")
	ni := needInt(data, "nextIndex")
	kind := floorDiv(ni, 10000000000)
	nextIdx := floorMod(ni, 10000000000)
	maxCt := needInt(data, "maxCount")
	rows := b.Data.Item.GetItems(ctx, pyInt(userID), &kind, i64(maxCt), i64(nextIdx))
	if len(rows) == 0 {
		return jsonx.O("userId", userID, "nextIndex", 0, "itemKind", kind, "userItemList", []any{})
	}
	items := []any{}
	for _, r := range head(rows, maxCt) {
		items = append(items, asdict(r, "user", "id"))
	}
	if int64(len(rows)) > maxCt {
		nextIdx = kind*10000000000 + nextIdx + maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", userID, "nextIndex", nextIdx, "itemKind", kind, "userItemList", items)
}

// HandleGetUserCharacterApiRequest is handle_get_user_character_api_request.
func (b *Base) HandleGetUserCharacterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	chars := b.Data.Item.GetCharacters(ctx, uid(data))
	if chars == nil {
		raise("TypeError", "'NoneType' object is not iterable")
	}
	lst := []any{}
	for _, c := range chars {
		lst = append(lst, asdict(c, "id", "user", "awakening", "useCount"))
	}
	return jsonx.O("userId", need(data, "userId"), "userCharacterList", lst)
}

// HandleGetUserFavoriteApiRequest is handle_get_user_favorite_api_request.
func (b *Base) HandleGetUserFavoriteApiRequest(ctx context.Context, data *jsonx.Obj) any {
	favs := b.Data.Item.GetFavorites(ctx, uid(data), need(data, "itemKind"))
	if favs == nil {
		return nil
	}
	lst := []any{}
	for _, f := range favs {
		lst = append(lst, jsonx.O("userId", need(data, "userId"), "itemKind", f.Get("itemKind"), "itemIdList", f.Get("itemIdList")))
	}
	return jsonx.O("userId", need(data, "userId"), "userFavoriteData", lst)
}

// HandleGetUserGhostApiRequest is handle_get_user_ghost_api_request.
func (b *Base) HandleGetUserGhostApiRequest(ctx context.Context, data *jsonx.Obj) any {
	g := b.Data.Profile.GetProfileGhost(ctx, uid(data), b.ver())
	if g == nil {
		return nil
	}
	return jsonx.O("userId", need(data, "userId"), "userGhost", asdict(g, "user", "id", "version_int"))
}

// HandleGetUserRecentRatingApiRequest is handle_get_user_recent_rating_api_request.
func (b *Base) HandleGetUserRecentRatingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	r := b.Data.Profile.GetRecentRating(ctx, uid(data))
	if r == nil {
		return nil
	}
	lst, ok := r.Lookup("userRecentRatingList")
	if !ok {
		lst = []any{}
	}
	return jsonx.O("userId", need(data, "userId"), "length", pyLen(lst), "userRecentRatingList", lst)
}

// HandleGetUserRatingApiRequest is handle_get_user_rating_api_request.
func (b *Base) HandleGetUserRatingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	r := b.Data.Profile.GetProfileRating(ctx, uid(data), b.ver())
	if r == nil {
		return nil
	}
	return jsonx.O("userId", need(data, "userId"), "userRating", asdict(r, "user", "id", "version"))
}

// activityList is the row loop of handle_get_user_activity_api_request:
// "id" (kept in its place) takes the activityId value.
func activityList(rows []db.Row) []any {
	out := []any{}
	for _, r := range rows {
		tmp := r.Clone()
		tmp.Set("id", need(tmp, "activityId"))
		popKey(tmp, "activityId", "user")
		out = append(out, tmp)
	}
	return out
}

// HandleGetUserActivityApiRequest is handle_get_user_activity_api_request.
func (b *Base) HandleGetUserActivityApiRequest(ctx context.Context, data *jsonx.Obj) any {
	playlist := b.Data.Profile.GetProfileActivity(ctx, uid(data), 1)
	musiclist := b.Data.Profile.GetProfileActivity(ctx, uid(data), 2)
	if playlist == nil || musiclist == nil {
		return nil
	}
	return jsonx.O("userActivity", jsonx.O("playList", activityList(playlist), "musicList", activityList(musiclist)))
}

// HandleGetUserCourseApiRequest is handle_get_user_course_api_request.
func (b *Base) HandleGetUserCourseApiRequest(ctx context.Context, data *jsonx.Obj) any {
	courses := b.Data.Score.GetCourses(ctx, uid(data))
	if courses == nil {
		return jsonx.O("userId", need(data, "userId"), "nextIndex", 0, "userCourseList", []any{})
	}
	lst := []any{}
	for _, c := range courses {
		lst = append(lst, asdict(c, "user", "id"))
	}
	return jsonx.O("userId", need(data, "userId"), "nextIndex", 0, "userCourseList", lst)
}

// HandleGetUserPortraitApiRequest is handle_get_user_portrait_api_request.
func (b *Base) HandleGetUserPortraitApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("length", 0, "userPortraitList", []any{})
}

// pageArgs reads userId, nextIndex and maxCount (data["..."], no int()).
func pageArgs(data *jsonx.Obj) (userID any, nextIdx, maxCt int64) {
	userID = need(data, "userId")
	return userID, needInt(data, "nextIndex"), needInt(data, "maxCount")
}

// HandleGetUserFriendSeasonRankingApiRequest is handle_get_user_friend_season_ranking_api_request.
func (b *Base) HandleGetUserFriendSeasonRankingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID, nextIdx, maxCt := pageArgs(data)
	rows := b.Data.Item.GetFriendSeasonRanking(ctx, pyInt(userID), i64(maxCt+1), i64(nextIdx))
	if rows == nil {
		return jsonx.O("userId", userID, "nextIndex", 0, "userFriendSeasonRankingList", []any{})
	}
	lst := []any{}
	for _, r := range head(rows, maxCt) {
		tmp := asdict(r, "id", "user")
		tmp.Set("recordDate", pyStrftime(tmp.Get("recordDate"), DateTimeFormat+".0"))
		lst = append(lst, tmp)
	}
	if int64(len(rows)) > maxCt {
		nextIdx += maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", userID, "nextIndex", nextIdx, "userFriendSeasonRankingList", lst)
}

// HandleGetUserMapApiRequest is handle_get_user_map_api_request.
func (b *Base) HandleGetUserMapApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID, nextIdx, maxCt := pageArgs(data)
	rows := b.Data.Item.GetMaps(ctx, pyInt(userID), i64(maxCt+1), i64(nextIdx))
	if rows == nil {
		return jsonx.O("userId", userID, "nextIndex", 0, "userMapList", []any{})
	}
	lst := []any{}
	for _, r := range head(rows, maxCt) {
		lst = append(lst, asdict(r, "user", "id"))
	}
	if int64(len(rows)) > maxCt {
		nextIdx += maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", userID, "nextIndex", nextIdx, "userMapList", lst)
}

// HandleGetUserLoginBonusApiRequest is handle_get_user_login_bonus_api_request.
func (b *Base) HandleGetUserLoginBonusApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID, nextIdx, maxCt := pageArgs(data)
	rows := b.Data.Item.GetLoginBonuses(ctx, pyInt(userID), i64(maxCt+1), i64(nextIdx))
	if rows == nil {
		return jsonx.O("userId", need(data, "userId"), "nextIndex", 0, "userLoginBonusList", []any{})
	}
	lst := []any{}
	for _, r := range head(rows, maxCt) {
		lst = append(lst, asdict(r, "user", "id"))
	}
	if int64(len(rows)) > maxCt {
		nextIdx += maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", userID, "nextIndex", nextIdx, "userLoginBonusList", lst)
}

// HandleGetUserRegionApiRequest is handle_get_user_region_api_request.
func (b *Base) HandleGetUserRegionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", need(data, "userId"), "length", 0, "userRegionList", []any{})
}

// HandleGetUserWebOptionApiRequest is handle_get_user_web_option_api_request.
func (b *Base) HandleGetUserWebOptionApiRequest(ctx context.Context, data *jsonx.Obj) any {
	w := b.Data.Profile.GetWebOption(ctx, uid(data), b.ver())
	if w == nil {
		return jsonx.O("userId", need(data, "userId"), "userWebOption", jsonx.New())
	}
	return jsonx.O("userId", need(data, "userId"), "userWebOption", asdict(w, "id", "user", "version"))
}

// HandleGetUserSurvivalApiRequest is handle_get_user_survival_api_request.
func (b *Base) HandleGetUserSurvivalApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", need(data, "userId"), "length", 0, "userSurvivalList", []any{})
}

// HandleGetUserGradeApiRequest is handle_get_user_grade_api_request.
func (b *Base) HandleGetUserGradeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	g := b.Data.Profile.GetGradeStatus(ctx, uid(data))
	if g == nil {
		return jsonx.O("userId", need(data, "userId"), "userGradeStatus", jsonx.New(), "length", 0, "userGradeList", []any{})
	}
	return jsonx.O("userId", need(data, "userId"), "userGradeStatus", asdict(g, "id", "user"), "length", 0, "userGradeList", []any{})
}

// numLE is a <= b for JSON numbers (a str/int comparison raises).
func numLE(a any, b int64) bool {
	f, ok := numVal(a)
	if !ok {
		raise("TypeError", "'<=' not supported between instances of '%T' and 'int'", a)
	}
	return f <= float64(b)
}

// HandleGetUserMusicApiRequest is handle_get_user_music_api_request.
func (b *Base) HandleGetUserMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := getDef(data, "userId", 0)
	nextIdx := pyInt(getDef(data, "nextIndex", 0))
	maxCt := pyInt(getDef(data, "maxCount", 50))

	if numLE(userID, 0) {
		b.Log.Warnf("handle_get_user_music_api_request: Could not find userid in data, or userId is 0")
		return jsonx.New()
	}

	rows := b.Data.Score.GetBestScores(ctx, pyInt(userID), nil, false, i64(maxCt+1), i64(nextIdx), nil)
	if rows == nil {
		b.Log.Debugf("handle_get_user_music_api_request: get_best_scores returned None!")
		return jsonx.O("userId", userID, "nextIndex", 0, "userMusicList", []any{})
	}
	musicList, returned := groupMusic(rows, maxCt)
	if int64(returned) < int64(len(rows)) {
		nextIdx += maxCt
	} else {
		nextIdx = 0
	}
	return jsonx.O("userId", userID, "nextIndex", nextIdx, "userMusicList", musicList)
}

// groupMusic is the itertools.groupby(musicId) loop shared by the
// get_user_music handlers: consecutive rows with the same musicId become
// one {"userMusicDetailList": [...]} entry, stopping after maxCt entries.
func groupMusic(rows []db.Row, maxCt int64) ([]any, int) {
	musicList := []any{}
	returned := 0
	for i := 0; i < len(rows); {
		key := rows[i].Get("musicId")
		details := []any{}
		for i < len(rows) && pyEq(rows[i].Get("musicId"), key) {
			details = append(details, asdict(rows[i], "id", "user"))
			i++
		}
		musicList = append(musicList, jsonx.O("userMusicDetailList", details))
		returned += len(details)
		if int64(len(musicList)) >= maxCt {
			break
		}
	}
	return musicList, returned
}

// HandleUploadUserPortraitApiRequest is handle_upload_user_portrait_api_request.
func (b *Base) HandleUploadUserPortraitApiRequest(ctx context.Context, data *jsonx.Obj) any {
	b.Log.Warnf("Portrait uploading not supported at this time.")
	return jsonx.O("returnCode", 0, "apiName", "UploadUserPortraitApi")
}

func hasValidPhotoMagic(b []byte) bool {
	if len(b) >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF {
		return true
	}
	if len(b) >= 8 && bytes.Equal(b[:8], []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}) {
		return true
	}
	return false
}

// HandleUploadUserPhotoApiRequest is handle_upload_user_photo_api_request.
func (b *Base) HandleUploadUserPhotoApiRequest(ctx context.Context, data *jsonx.Obj) any {
	fail := jsonx.O("returnCode", 0, "apiName", "UploadUserPhotoApi")
	if !b.Cfg.UploadsPhotos() || b.Cfg.UploadsPhotosDir() == "" {
		return fail
	}
	pv := getDef(data, "userPhoto", jsonx.New())
	if pv == nil || !jsonx.Truthy(pv) {
		return fail
	}
	photo := asObj(pv)
	orderID := pyInt(getDef(photo, "orderId", -1))
	userID := pyInt(getDef(photo, "userId", -1))
	divNum := pyInt(getDef(photo, "divNumber", -1))
	divLen := pyInt(getDef(photo, "divLength", -1))
	divData := getDef(photo, "divData", "")
	playlogID := pyInt(getDef(photo, "playlogId", -1))
	trackNum := pyInt(getDef(photo, "trackNo", -1))
	uploadDate := getDef(photo, "uploadDate", "")

	if orderID < 0 || userID <= 0 || divNum < 0 || divLen <= 0 || !jsonx.Truthy(divData) ||
		playlogID < 0 || trackNum <= 0 || !jsonx.Truthy(uploadDate) {
		b.Log.Warnf("Malformed photo upload request")
		return fail
	}
	if orderID == 0 && divNum > 0 {
		b.Log.Warnf("Failed to set orderId properly (still 0 after first chunk)")
		return fail
	}
	if divNum == 0 && orderID > 0 {
		b.Log.Warnf("First chuck re-send, Ignore")
		return fail
	}
	if divNum >= divLen {
		b.Log.Warnf("Sent extra chunks (%d >= %d)", divNum, divLen)
		return fail
	}
	if divLen >= 100 {
		b.Log.Warnf("Photo too large (%d * 10240 = %d bytes)", divLen, divLen*10240)
		return fail
	}
	if len(b.Data.Profile.GetAllProfileVersions(ctx, userID)) == 0 {
		b.Log.Warnf("Rejected photo upload for unknown user %d", userID)
		return fail
	}
	retCode := orderID + 1
	chunk := b64decode(divData)
	if len(chunk) > 10240 || (len(chunk) < 10240 && divNum+1 != divLen) {
		b.Log.Warnf("Incorrect data size after decoding (Expected 10240, got %d)", len(chunk))
		return fail
	}
	if divNum == 0 && !hasValidPhotoMagic(chunk) {
		b.Log.Warnf("Rejected photo upload with invalid image header for user %d", userID)
		return fail
	}
	outName := filepath.Join(b.Cfg.UploadsPhotosDir(), fmt.Sprintf("%d_%d_%d", userID, playlogID, trackNum))
	binPath := outName + ".bin"
	st, statErr := os.Stat(binPath)
	fileExists := statErr == nil

	if !fileExists && divNum != 0 {
		b.Log.Warnf("Out of order photo upload (div_num %d)", divNum)
		return fail
	}
	if fileExists && divNum == 0 {
		b.Log.Warnf("Duplicate file upload")
		return fail
	}
	if fileExists && st.Size() != divNum*10240 {
		b.Log.Warnf("Unexpected partial photo size %d for chunk %d", st.Size(), divNum)
		_ = os.Remove(binPath)
		return fail
	}

	f, err := os.OpenFile(binPath, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o640)
	if err == nil {
		_, err = f.Write(chunk)
		if cerr := f.Close(); err == nil {
			err = cerr
		}
	}
	if err != nil {
		_ = os.Remove(binPath)
		b.Log.Errorf("Failed writing to %s", binPath)
		return fail
	}
	if divNum+1 == divLen {
		rf, err := os.Open(binPath)
		valid := false
		if err == nil {
			_, _, decErr := image.DecodeConfig(rf)
			_ = rf.Close()
			valid = decErr == nil
		}
		if !valid {
			b.Log.Errorf("File %s failed image validation, removing", binPath)
			_ = os.Remove(binPath)
			return fail
		}
	}
	return jsonx.O("returnCode", retCode, "apiName", "UploadUserPhotoApi")
}

// HandleGetUserFavoriteItemApiRequest is handle_get_user_favorite_item_api_request.
func (b *Base) HandleGetUserFavoriteItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := getDef(data, "userId", 0)
	kind := getDef(data, "kind", 0)
	nextIdx := pyInt(getDef(data, "nextIndex", 0))
	maxCt := pyInt(getDef(data, "maxCount", 100))
	_ = getDef(data, "isAllFavoriteItem", false)

	empty := jsonx.O("userId", userID, "kind", kind, "nextIndex", 0, "userFavoriteItemList", []any{})
	if !jsonx.Truthy(userID) || !(pyEq(kind, 1) || pyEq(kind, 2)) {
		return empty
	}
	idList := []any{}
	var rows []db.Row
	if pyEq(kind, 1) {
		rows = b.Data.Item.GetFavMusic(ctx, pyInt(userID), i64(maxCt+1), i64(nextIdx))
		if rows == nil {
			return empty
		}
		for _, r := range head(rows, maxCt) {
			oid := r.Get("orderId")
			if !jsonx.Truthy(oid) {
				oid = 0
			}
			idList = append(idList, jsonx.O("orderId", oid, "id", r.Get("musicId")))
		}
	} else {
		rows = b.Data.Profile.GetRivalsGame(ctx, pyInt(userID), i64(maxCt+1), i64(nextIdx))
		if rows == nil {
			return empty
		}
		for _, r := range head(rows, maxCt) {
			idList = append(idList, jsonx.O("orderId", 0, "id", r.Get("rival")))
		}
	}
	if rows == nil || int64(len(rows)) <= maxCt {
		nextIdx = 0
	} else {
		nextIdx += maxCt
	}
	return jsonx.O("userId", userID, "kind", kind, "nextIndex", nextIdx, "userFavoriteItemList", idList)
}

// HandleGetUserRecommendRateMusicApiRequest is handle_get_user_recommend_rate_music_api_request.
func (b *Base) HandleGetUserRecommendRateMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", need(data, "userId"), "userRecommendRateMusicIdList", []any{})
}

// HandleGetUserRecommendSelectMusicApiRequest is handle_get_user_recommend_select_music_api_request.
func (b *Base) HandleGetUserRecommendSelectMusicApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", need(data, "userId"), "userRecommendSelectionMusicIdList", []any{})
}

// HandleGetUserScoreRankingApiRequest is handle_get_user_score_ranking_api_request.
func (b *Base) HandleGetUserScoreRankingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", need(data, "userId"), "userScoreRanking", []any{})
}
