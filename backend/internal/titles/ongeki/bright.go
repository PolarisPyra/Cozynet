package ongeki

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

// OngekiBright is bright.py.
type OngekiBright struct{ *OngekiBase }

// NewOngekiBright is OngekiBright(core_cfg, game_cfg).
func NewOngekiBright(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiBright {
	v := &OngekiBright{NewOngekiBase(core, gameCfg, data, logger)}
	v.Version = VerOngekiBright
	v.self = v
	return v
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (v *OngekiBright) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret, gs := gameSetting(v.OngekiBase.HandleGetGameSettingApiRequest(ctx, data))
	setDataVersion(gs, "1.30.00")
	return ret
}

// HandleCmGetUserDataApiRequest is handle_cm_get_user_data_api_request.
func (v *OngekiBright) HandleCmGetUserDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	// check for a bright profile
	userData := v.userDataWithAccessCode(ctx, data)
	if userData == nil {
		return jsonx.New()
	}
	// add the compatible card maker version from config
	if cmVer := v.GameCfg.Version(int(v.Version)); len(cmVer) > 0 {
		if cm := cmVer["card_maker"]; jsonx.Truthy(cm) {
			// Card Maker 1.30 = 1.30.01+
			// Card Maker 1.35 = 1.35.03+
			userData.Set("compatibleCmVersion", cm)
		}
	}
	return jsonx.O("userId", mustGet(data, "userId"), "userData", userData)
}

// HandlePrinterLoginApiRequest is handle_printer_login_api_request.
func (v *OngekiBright) HandlePrinterLoginApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1)
}

// HandlePrinterLogoutApiRequest is handle_printer_logout_api_request.
func (v *OngekiBright) HandlePrinterLogoutApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1)
}

// pagedRows is the "rows = get_x(user_id, limit=max_ct + 1,
// offset=next_idx)" paging of the cm_get_user_card/character handlers:
// it returns the first maxCount rows stripped of id/user and the next index.
func pagedRows(rows []db.Row, maxCt int64, nextRaw any) ([]any, any) {
	list := rowList(pyHead(rows, maxCt), "id", "user")
	var next any = int64(0)
	if int64(len(rows)) > maxCt {
		next = pyAdd(nextRaw, maxCt)
	}
	return list, next
}

// HandleCmGetUserCardApiRequest is handle_cm_get_user_card_api_request.
func (v *OngekiBright) HandleCmGetUserCardApiRequest(ctx context.Context, data *jsonx.Obj) any {
	_, uid := userID(data)
	maxCt := pyInt(mustGet(data, "maxCount"), "+")
	nextRaw := mustGet(data, "nextIndex")
	limit, next := maxCt+1, jsonx.ToInt(nextRaw)
	rows := v.Data.Item.GetCards(ctx, uid, &limit, &next)
	if rows == nil {
		return jsonx.New()
	}
	list, nextIdx := pagedRows(rows, maxCt, nextRaw)
	return jsonx.O("userId", mustGet(data, "userId"), "length", len(list), "nextIndex", nextIdx, "userCardList", list)
}

// HandleCmGetUserCharacterApiRequest is handle_cm_get_user_character_api_request.
func (v *OngekiBright) HandleCmGetUserCharacterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	maxCt := pyInt(mustGet(data, "maxCount"), "+")
	nextRaw := mustGet(data, "nextIndex")
	limit, next := maxCt+1, jsonx.ToInt(nextRaw)
	rows := v.Data.Item.GetCharacters(ctx, uid, &limit, &next)
	if rows == nil {
		return jsonx.O("userId", raw, "length", 0, "nextIndex", 0, "userCharacterList", []any{})
	}
	list, nextIdx := pagedRows(rows, maxCt, nextRaw)
	return jsonx.O("userId", mustGet(data, "userId"), "length", len(list), "nextIndex", nextIdx, "userCharacterList", list)
}

// HandleGetUserGachaApiRequest is handle_get_user_gacha_api_request.
func (v *OngekiBright) HandleGetUserGachaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	rows := v.Data.Item.GetUserGachas(ctx, uid)
	if rows == nil {
		return jsonx.O("userId", raw, "length", 0, "userGachaList", []any{})
	}
	list := []any{}
	for _, g := range rows {
		tmp := stripRow(g, "id", "user")
		tmp.Set("dailyGachaDate", jsonx.Strftime(rowTime(mustGet(tmp, "dailyGachaDate")), "%Y-%m-%d"))
		list = append(list, tmp)
	}
	return jsonx.O("userId", raw, "length", len(list), "userGachaList", list)
}

// HandleCmGetUserItemApiRequest is handle_cm_get_user_item_api_request.
func (v *OngekiBright) HandleCmGetUserItemApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return v.self.HandleGetUserItemApiRequest(ctx, data)
}

// HandleCmGetUserGachaSupplyApiRequest is handle_cm_get_user_gacha_supply_api_request.
func (v *OngekiBright) HandleCmGetUserGachaSupplyApiRequest(ctx context.Context, data *jsonx.Obj) any {
	// not used for now? not sure what it even does
	rows := v.Data.Item.GetUserGachaSupplies(ctx, jsonx.ToInt(mustGet(data, "userId")))
	if rows == nil {
		return jsonx.O("supplyId", 1, "length", 0, "supplyCardList", []any{})
	}
	list := []any{}
	for _, g := range rows {
		list = append(list, mustGet(g, "cardId"))
	}
	return jsonx.O("supplyId", 1, "length", len(list), "supplyCardList", list)
}

// HandleGetGameGachaApiRequest is handle_get_game_gacha_api_request:
// returns all current active banners (gachas). "Select Gacha" requires
// maxSelectPoint set and isCeiling set to 1.
func (v *OngekiBright) HandleGetGameGachaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	// for every gacha_id in the OngekiConfig, grab the banner from the db
	var gachas []db.Row
	for _, id := range v.GameCfg.GachasEnabledGachas() {
		g := v.Data.Static.GetGacha(ctx, v.Version, jsonx.ToInt(id))
		if g != nil && g.Len() > 0 {
			gachas = append(gachas, g)
		}
	}
	// clean the database rows
	list := []any{}
	for _, g := range gachas {
		tmp := stripRow(g, "id", "version")
		for _, k := range []string{"startDate", "endDate", "noticeStartDate", "noticeEndDate", "convertEndDate"} {
			tmp.Set(k, jsonx.Strftime(rowTime(mustGet(tmp, k)), "%Y-%m-%d %H:%M:%S"))
		}
		// make sure to only show gachas for the current version
		// so only up to bright, 1140 is the first bright memory gacha
		if v.Version == VerOngekiBrightMemory {
			list = append(list, tmp)
		} else if v.Version == VerOngekiBright && pyLess(mustGet(tmp, "gachaId"), int64(1140)) {
			list = append(list, tmp)
		}
	}
	return jsonx.O("length", len(list), "gameGachaList", list, "registIdList", []any{})
}

// pyCoroutine is what roll_gacha returned for a re-roll: Python called
// itself without await and returned the coroutine object, which
// json.dumps then failed on (HTTP 500).
type pyCoroutine struct{}

// pyHashCheck raises TypeError for values a Python set lookup cannot hash.
func pyHashCheck(v any) {
	switch v.(type) {
	case *jsonx.Obj:
		panic(typeError("unhashable type: 'dict'"))
	case []any:
		panic(typeError("unhashable type: 'list'"))
	}
}

// pyInSet is "v in {a, b, ...}" for int literals.
func pyInSet(v any, set ...int64) bool {
	pyHashCheck(v)
	for _, s := range set {
		if pyEq(v, s) {
			return true
		}
	}
	return false
}

// pyCount is list.count(x) for the int rolls.
func pyCount(xs []int, x int) int {
	n := 0
	for _, e := range xs {
		if e == x {
			n++
		}
	}
	return n
}

// cardPool is one of roll_gacha's card lists; none marks a None from the
// database.
type cardPool struct {
	cards []*jsonx.Obj
	none  bool
}

func poolOf(rows []db.Row) *cardPool { return &cardPool{cards: rows, none: rows == nil} }

// extend is "pool += [card] * n".
func (p *cardPool) extend(card *jsonx.Obj, n int) {
	if p.none {
		panic(typeError("unsupported operand type(s) for +=: 'NoneType' and 'list'"))
	}
	for i := 0; i < n; i++ {
		p.cards = append(p.cards, card)
	}
}

// pick is pool[randint(0, len(pool) - 1)].
func (p *cardPool) pick() *jsonx.Obj {
	if p.none {
		panic(typeError("object of type 'NoneType' has no len()"))
	}
	if len(p.cards) == 0 {
		panic(fmt.Errorf("empty range for randrange() (0, 0, 0)"))
	}
	return p.cards[rand.IntN(len(p.cards))]
}

// HandleRollGachaApiRequest is handle_roll_gacha_api_request.
func (v *OngekiBright) HandleRollGachaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	gachaID := mustGet(data, "gachaId")
	numRolls := mustGet(data, "times")
	// change_rate is the 5 gacha rool SR gurantee once a week
	changeRate := mustGet(data, "changeRate")
	// SSR book which guarantees a SSR card, itemKind=15, itemId=1
	bookUsed := mustGet(data, "bookUseCount")
	if !pyInSet(numRolls, 1, 5, 11) {
		return jsonx.New()
	}

	// https://gamerch.com/ongeki/entry/462978
	// 77% R, 20% SR, 3% SSR
	weights := [3]int{77, 20, 3}
	if pyEq(gachaID, int64(1011)) {
		// gachaId 1011 is the free gacha: 94% R, 5% SR, 1% SSR
		weights = [3]int{94, 5, 1}
	} else if pyEq(gachaID, int64(1012)) {
		// gachaId 1012 is the SR confirmed free gacha: 92% SR, 8% SSR
		weights = [3]int{0, 92, 8}
	}
	rarity := make([]int, 0, 100)
	for r, n := range weights {
		for i := 0; i < n; i++ {
			rarity = append(rarity, r+1)
		}
	}

	// uniform distribution to get the rarity of the card
	n := pyInt(numRolls, "range")
	rolls := make([]int, 0, n)
	for i := int64(0); i < n; i++ {
		rolls = append(rolls, rarity[rand.IntN(len(rarity))])
	}

	if pyEq(bookUsed, int64(1)) {
		// if SSR book used, make sure you always get one SSR
		if pyCount(rolls, 3) == 0 {
			return pyCoroutine{}
		}
	} else if (pyEq(numRolls, int64(5)) && changeRate == true) || pyEq(numRolls, int64(11)) {
		// make sure that 11 rolls always have at least 1 SR or SSR
		if pyCount(rolls, 2) == 0 && pyCount(rolls, 3) == 0 {
			return pyCoroutine{}
		}
	}

	// get a list of cards for each rarity
	cardsR := poolOf(v.Data.Static.GetCardsByRarity(ctx, v.Version, 1))
	cardsSR, cardsSSR := &cardPool{}, &cardPool{}

	if pyInSet(gachaID, 1011, 1012) {
		// free gachas are only allowed to get their specific cards! (R irrelevant)
		for _, card := range mustRows(v.Data.Static.GetGachaCards(ctx, jsonx.ToInt(gachaID))) {
			if pyEq(mustGet(card, "rarity"), int64(3)) {
				cardsSR.extend(jsonx.O("cardId", mustGet(card, "cardId"), "rarity", 2), 1)
			} else if pyEq(mustGet(card, "rarity"), int64(4)) {
				cardsSSR.extend(jsonx.O("cardId", mustGet(card, "cardId"), "rarity", 3), 1)
			}
		}
	} else {
		cardsSR = poolOf(v.Data.Static.GetCardsByRarity(ctx, v.Version, 2))
		cardsSSR = poolOf(v.Data.Static.GetCardsByRarity(ctx, v.Version, 3))
		// get the promoted cards for that gacha and add them multiple
		// times to increase chances by factor chances
		const chances = 10
		for _, card := range mustRows(v.Data.Static.GetGachaCards(ctx, jsonx.ToInt(gachaID))) {
			if pyEq(mustGet(card, "rarity"), int64(2)) {
				cardsR.extend(jsonx.O("cardId", mustGet(card, "cardId"), "rarity", 1), chances)
			}
			if pyEq(mustGet(card, "rarity"), int64(3)) {
				cardsSR.extend(jsonx.O("cardId", mustGet(card, "cardId"), "rarity", 2), chances)
			} else if pyEq(mustGet(card, "rarity"), int64(4)) {
				cardsSSR.extend(jsonx.O("cardId", mustGet(card, "cardId"), "rarity", 3), chances)
			}
		}
	}

	// get the card id for each roll
	var rolled []*jsonx.Obj
	for _, r := range rolls {
		switch r {
		case 1:
			rolled = append(rolled, cardsR.pick())
		case 2:
			rolled = append(rolled, cardsSR.pick())
		case 3:
			rolled = append(rolled, cardsSSR.pick())
		}
	}

	list := []any{}
	for _, card := range rolled {
		list = append(list, jsonx.O(
			"gachaId", mustGet(data, "gachaId"),
			"cardId", mustGet(card, "cardId"),
			// +1 because Card Maker is weird
			"rarity", pyAdd(mustGet(card, "rarity"), int64(1)),
			"weight", 1,
			"isPickup", false,
			"isSelect", false,
		))
	}
	return jsonx.O("length", len(list), "gameGachaCardList", list)
}

var (
	reYMD = regexp.MustCompile(`^(\d{4})-(1[0-2]|0[1-9]|[1-9])-(3[01]|[12]\d|0[1-9]|[1-9]| [1-9])$`)
)

// strptimeYMD is datetime.strptime(v, "%Y-%m-%d"): a naive datetime (local
// wall clock); TypeError for a non-string and ValueError for a bad date.
func strptimeYMD(v any) time.Time {
	s, ok := v.(string)
	if !ok {
		panic(typeError(fmt.Sprintf("strptime() argument 1 must be str, not %s", pyTypeName(v))))
	}
	m := reYMD.FindStringSubmatch(s)
	if m != nil {
		y, _ := strconv.Atoi(m[1])
		mo, _ := strconv.Atoi(m[2])
		d, _ := strconv.Atoi(strings.TrimSpace(m[3]))
		t := time.Date(y, time.Month(mo), d, 0, 0, 0, 0, time.Local)
		if t.Day() == d {
			return t
		}
		panic(fmt.Errorf("day is out of range for month"))
	}
	panic(fmt.Errorf("time data '%s' does not match format '%%Y-%%m-%%d'", s))
}

// pySlice10 is v[:10].
func pySlice10(v any) any {
	switch x := v.(type) {
	case string:
		r := []rune(x)
		if len(r) > 10 {
			r = r[:10]
		}
		return string(r)
	case []any:
		return pyHead(x, 10)
	}
	panic(typeError(fmt.Sprintf("'%s' object is not subscriptable", pyTypeName(v))))
}

// naiveEq is == between two naive datetimes (wall clock only).
func naiveEq(a any, b time.Time) bool {
	t, ok := a.(time.Time)
	if !ok {
		return pyEq(a, b)
	}
	return t.Year() == b.Year() && t.Month() == b.Month() && t.Day() == b.Day() &&
		t.Hour() == b.Hour() && t.Minute() == b.Minute() && t.Second() == b.Second() && t.Nanosecond() == b.Nanosecond()
}

// cmPutUserData is the "userData" block of the cm_upsert_* handlers: the
// profile lookup only chose between two identical put_profile_data calls.
func (v *OngekiBright) cmPutUserData(ctx context.Context, data *jsonx.Obj, uid int64, upsert any) {
	if pyIn("userData", upsert) && pyLen(pyItem(upsert, "userData")) > 0 {
		// check if the profile is a bright memory profile
		v.Data.Profile.GetProfileData(ctx, jsonx.ToInt(mustGet(data, "userId")), v.Version)
		v.Data.Profile.PutProfileData(ctx, uid, v.Version, asDict(pyFirst(pyItem(upsert, "userData"))))
	}
}

// HandleCmUpsertUserGachaApiRequest is handle_cm_upsert_user_gacha_api_request.
func (v *OngekiBright) HandleCmUpsertUserGachaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	upsert := mustGet(data, "cmUpsertUserGacha")
	_, uid := userID(data)
	gachaID := mustGet(data, "gachaId")
	gachaCount := mustGet(data, "gachaCnt")
	playDate := strptimeYMD(pySlice10(mustGet(data, "playDate")))
	selectPoint := mustGet(data, "selectPoint")

	var total, ceiling any = int64(0), int64(0)
	// 0 = can still use Gacha Select, 1 = already used Gacha Select
	useSelectPoint := 0
	var daily, five, eleven any = int64(0), int64(0), int64(0)
	var dailyDate any = time.Date(2000, 1, 1, 0, 0, 0, 0, time.Local)

	// check if the user previously rolled the exact same gacha
	ug := v.Data.Item.GetUserGacha(ctx, uid, jsonx.ToInt(gachaID))
	if ug != nil && ug.Len() > 0 {
		total = mustGet(ug, "totalGachaCnt")
		ceiling = mustGet(ug, "ceilingGachaCnt")
		daily = mustGet(ug, "dailyGachaCnt")
		five = mustGet(ug, "fiveGachaCnt")
		eleven = mustGet(ug, "elevenGachaCnt")
		// if the Gacha Select has been used, make sure to keep it
		if pyEq(mustGet(ug, "useSelectPoint"), int64(1)) {
			useSelectPoint = 1
		}
		dailyDate = mustGet(ug, "dailyGachaDate")
	}

	// if the saved dailyGachaDate is different from the roll,
	// reset dailyGachaCnt and change the date
	if !naiveEq(dailyDate, playDate) {
		dailyDate = playDate
		daily = int64(0)
	}

	kw := jsonx.New()
	kw.Set("totalGachaCnt", pyAdd(total, gachaCount))
	kw.Set("ceilingGachaCnt", pyAdd(ceiling, gachaCount))
	kw.Set("selectPoint", selectPoint)
	kw.Set("useSelectPoint", useSelectPoint)
	kw.Set("dailyGachaCnt", pyAdd(daily, gachaCount))
	if pyEq(gachaCount, int64(5)) {
		kw.Set("fiveGachaCnt", pyAdd(five, int64(1)))
	} else {
		kw.Set("fiveGachaCnt", five)
	}
	if pyEq(gachaCount, int64(11)) {
		kw.Set("elevenGachaCnt", pyAdd(eleven, int64(1)))
	} else {
		kw.Set("elevenGachaCnt", eleven)
	}
	kw.Set("dailyGachaDate", dailyDate)
	v.Data.Item.PutUserGacha(ctx, uid, jsonx.ToInt(gachaID), kw)

	v.cmPutUserData(ctx, data, uid, upsert)
	eachDict(upsert, "userCharacterList", func(x *jsonx.Obj) { v.Data.Item.PutCharacter(ctx, uid, x) })
	eachDict(upsert, "userItemList", func(x *jsonx.Obj) { v.Data.Item.PutItem(ctx, uid, x) })
	eachDict(upsert, "userCardList", func(x *jsonx.Obj) { v.Data.Item.PutCard(ctx, uid, x) })

	return jsonx.O("returnCode", 1, "apiName", "CMUpsertUserGachaApi")
}

// HandleCmUpsertUserSelectGachaApiRequest is handle_cm_upsert_user_select_gacha_api_request.
func (v *OngekiBright) HandleCmUpsertUserSelectGachaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	upsert := mustGet(data, "cmUpsertUserSelectGacha")
	_, uid := userID(data)

	v.cmPutUserData(ctx, data, uid, upsert)
	eachDict(upsert, "userCharacterList", func(x *jsonx.Obj) { v.Data.Item.PutCharacter(ctx, uid, x) })
	eachDict(upsert, "userCardList", func(x *jsonx.Obj) { v.Data.Item.PutCard(ctx, uid, x) })

	if pyIn("selectGachaLogList", data) {
		for _, x := range pyIter(mustGet(data, "selectGachaLogList")) {
			gid := pyItem(x, "gachaId")
			v.Data.Item.PutUserGacha(ctx, uid, jsonx.ToInt(gid),
				jsonx.O("selectPoint", 0, "useSelectPoint", pyItem(x, "useSelectPoint")))
		}
	}
	return jsonx.O("returnCode", 1, "apiName", "cmUpsertUserSelectGacha")
}

// fallbackGachaCards are the cards get_game_gacha_card_by_id returns for a
// gacha without imported cards: cardId, rarity, weight.
var fallbackGachaCards = [][3]int{
	{100984, 4, 1},
	{100997, 3, 2},
	{100998, 3, 2},
	{101020, 2, 3},
	{101021, 2, 3},
	{101022, 2, 3},
}

// HandleGetGameGachaCardByIdApiRequest is handle_get_game_gacha_card_by_id_api_request.
func (v *OngekiBright) HandleGetGameGachaCardByIdApiRequest(ctx context.Context, data *jsonx.Obj) any {
	cards := v.Data.Static.GetGachaCards(ctx, jsonx.ToInt(mustGet(data, "gachaId")))
	if cards != nil && len(cards) == 0 {
		// fallback to be at least able to select that gacha
		list := []any{}
		for _, c := range fallbackGachaCards {
			list = append(list, jsonx.O(
				"gachaId", mustGet(data, "gachaId"),
				"cardId", c[0],
				"rarity", c[1],
				"weight", c[2],
				"isPickup", false,
				"isSelect", true,
			))
		}
		return jsonx.O(
			"gachaId", mustGet(data, "gachaId"),
			"length", 6,
			"isPickup", false,
			"gameGachaCardList", list,
			"emissionList", []any{},
			"afterCalcList", []any{},
			"ssrBookCalcList", []any{},
		)
	}
	list := rowList(mustRows(cards), "id")
	return jsonx.O(
		"gachaId", mustGet(data, "gachaId"),
		"length", len(list),
		"isPickup", false,
		"gameGachaCardList", list,
		// again no clue
		"emissionList", []any{},
		"afterCalcList", []any{},
		"ssrBookCalcList", []any{},
	)
}

// HandleGetGameTheaterApiRequest is handle_get_game_theater_api_request:
// shows a banner after every print, not sure what its used for.
func (v *OngekiBright) HandleGetGameTheaterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("length", 0, "gameTheaterList", []any{}, "registIdList", []any{})
}

// HandleCmUpsertUserPrintPlaylogApiRequest is handle_cm_upsert_user_print_playlog_api_request.
func (v *OngekiBright) HandleCmUpsertUserPrintPlaylogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "orderId", 0, "serialId", "11111111111111111111", "apiName", "CMUpsertUserPrintPlaylogApi")
}

// HandleCmUpsertUserPrintlogApiRequest is handle_cm_upsert_user_printlog_api_request.
func (v *OngekiBright) HandleCmUpsertUserPrintlogApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "orderId", 0, "serialId", "11111111111111111111", "apiName", "CMUpsertUserPrintlogApi")
}

// pyPop is container.pop(key) on a request value: dicts raise KeyError for a
// missing key, other types raise.
func pyPop(c any, key string) any {
	if o, ok := c.(*jsonx.Obj); ok && o != nil {
		return mustPop(o, key)
	}
	panic(typeError(fmt.Sprintf("'%s' object has no attribute 'pop'", pyTypeName(c))))
}

// HandleCmUpsertUserPrintApiRequest is handle_cm_upsert_user_print_api_request.
func (v *OngekiBright) HandleCmUpsertUserPrintApiRequest(ctx context.Context, data *jsonx.Obj) any {
	detail := mustGet(data, "userPrintDetail")

	// generate random serial id
	var sb strings.Builder
	for i := 0; i < 20; i++ {
		sb.WriteByte(byte('0' + rand.IntN(10)))
	}
	serialID := sb.String()

	// not needed because are either zero or unset
	pyPop(detail, "orderId")
	pyPop(detail, "printNumber")
	pyPop(detail, "serialId")
	d := asDict(detail)
	d.Set("printDate", strptimeYMD(pyItem(d, "printDate")))

	// add the entry to the user print table with the random serialId
	v.Data.Item.PutUserPrintDetail(ctx, jsonx.ToInt(mustGet(data, "userId")), serialID, d)

	return jsonx.O("returnCode", 1, "serialId", serialID, "apiName", "CMUpsertUserPrintApi")
}

// HandleCmUpsertUserAllApiRequest is handle_cm_upsert_user_all_api_request.
func (v *OngekiBright) HandleCmUpsertUserAllApiRequest(ctx context.Context, data *jsonx.Obj) any {
	upsert := mustGet(data, "cmUpsertUserAll")
	_, uid := userID(data)

	v.cmPutUserData(ctx, data, uid, upsert)
	if pyIn("userActivityList", upsert) {
		v.putActivities(ctx, uid, pyItem(upsert, "userActivityList"))
	}
	eachDict(upsert, "userItemList", func(x *jsonx.Obj) { v.Data.Item.PutItem(ctx, uid, x) })
	eachDict(upsert, "userCardList", func(x *jsonx.Obj) { v.Data.Item.PutCard(ctx, uid, x) })

	return jsonx.O("returnCode", 1, "apiName", "cmUpsertUserAll")
}
