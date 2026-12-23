package popn

import (
	"context"
	"sort"
	"strconv"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse/eaapi"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// HiCheers is PopnHiCheers (M39 Hi~Cheers), the only version with a saved
// profile.
type HiCheers struct{ JamFizz }

// eventPhases is EVENT_PHASES, in key order.
var eventPhases = [][2]int64{{0, 8}, {1, 2}, {2, 4}, {3, 0}, {4, 12}, {5, 3}, {6, 2}, {7, 2}}

// nodeValue is XMLNode.value: nil for a missing or void node, a string, a
// bool, a number, or a list for arrays and multi-value types.
func nodeValue(n *eaapi.Node) any {
	if n == nil || n.Type == nil || n.Type == eaapi.Void {
		return nil
	}
	switch n.Type.Kind {
	case 's':
		return n.Str
	case 'S':
		return n.Bin
	}
	multi := n.Array || n.Type.Count > 1
	if len(n.Floats) > 0 {
		if multi {
			return append([]float64(nil), n.Floats...)
		}
		return n.Floats[0]
	}
	if multi {
		if n.Type == eaapi.Bool {
			out := make([]bool, len(n.Ints))
			for i, v := range n.Ints {
				out[i] = v != 0
			}
			return out
		}
		return append([]int64{}, n.Ints...)
	}
	if len(n.Ints) == 0 {
		return nil
	}
	if n.Type == eaapi.Bool {
		return n.Ints[0] != 0
	}
	return n.Ints[0]
}

// xval is _value: the value at path under n, or nil.
func xval(n *eaapi.Node, path string) any {
	if n == nil {
		return nil
	}
	return nodeValue(n.Path(path))
}

// rv is _row_value without a default: nil for a missing row or NULL.
func rv(row db.Row, k string) any {
	if row == nil || row.IsNil(k) {
		return nil
	}
	return row.Get(k)
}

func rInt(row db.Row, k string, def int64) int64 {
	if v, ok := jsonx.IntOK(rv(row, k)); ok {
		return v
	}
	return def
}

func rStr(row db.Row, k, def string) string {
	if v := rv(row, k); v != nil {
		return jsonx.ToStr(v)
	}
	return def
}

func toInts(v any) []int64 {
	if x, ok := v.([]int64); ok {
		return x
	}
	l := jsonx.AsList(v)
	out := make([]int64, 0, len(l))
	for _, e := range l {
		out = append(out, jsonx.ToInt(e))
	}
	return out
}

// rList is a JSON list column as ints, or def when NULL.
func rList(row db.Row, k string, def []int64) []int64 {
	if v := rv(row, k); v != nil {
		return toInts(v)
	}
	return def
}

// pad is (list + [v] * n)[:n].
func pad(l []int64, n int, v int64) []int64 {
	out := make([]int64, n)
	for i := range out {
		if i < len(l) {
			out[i] = l[i]
		} else {
			out[i] = v
		}
	}
	return out
}

func freshOr(fresh bool, v int64, row db.Row, k string, def int64) int64 {
	if fresh {
		return v
	}
	return rInt(row, k, def)
}

func ok24(name string) (*eaapi.Node, error) { return eaapi.V(name, "status", "0"), nil }

// getProfile is _get_profile: the request player's user and profile, which
// is created when missing. ok is false for an unknown card.
func (h *HiCheers) getProfile(ctx context.Context, req *eaapi.Node) (int64, db.Row, bool) {
	player := req.Child("player")
	refID := player.Attr("ref_id")
	if refID == "" {
		if v, isStr := xval(req, "player/ref_id").(string); isStr {
			refID = v
		}
	}
	if refID == "" {
		return 0, nil, false
	}
	user, ok := h.DB.User.GetUserIdByRefid(ctx, refID)
	if !ok {
		return 0, nil, false
	}
	profile := h.DB.GetProfile(ctx, user)
	if profile == nil {
		name, _ := xval(req, "player/name").(string)
		if name == "" {
			name = "なし"
		}
		pref, _ := jsonx.IntOK(xval(req, "player/pref"))
		profile = h.DB.CreateProfile(ctx, user, name, pref)
	} else {
		profile = h.DB.EnsureGPmID(ctx, user, profile)
	}
	return user, profile, true
}

// getOption is _get_option: a cozynet option as an int, def when unset or
// not a number.
func (h *HiCheers) getOption(ctx context.Context, user int64, hasUser bool, key string, def int64) int64 {
	if !hasUser {
		return def
	}
	v := h.DB.GetOption(ctx, user, key)
	if v == nil {
		return def
	}
	n, err := strconv.ParseInt(strings.TrimSpace(*v), 10, 64)
	if err != nil {
		return def
	}
	return n
}

// settingUser is _get_setting_user_id: the cabinet's owner, else fallback.
func (h *HiCheers) settingUser(ctx context.Context, fallback int64, hasFallback bool) (int64, bool) {
	if owner, ok := h.DB.Arcade.GetMachineOwner(ctx, h.Proto.PCBID); ok {
		return owner, true
	}
	return fallback, hasFallback
}

func appendAccount(root *eaapi.Node, row db.Row, fresh bool) {
	a := root.AddVoid("account")
	a.Add("g_pm_id", eaapi.Str, rStr(row, "g_pm_id", "000000000000"))
	a.Add("name", eaapi.Str, rStr(row, "name", "なし"))
	a.Add("area_id", eaapi.S16, rInt(row, "area_id", 0))
	a.Add("use_navi", eaapi.S16, rInt(row, "use_navi", 1))
	a.Add("read_news", eaapi.S16, freshOr(fresh, 0, row, "read_news", 0))
	a.Add("nice", eaapi.S16, pad(rList(row, "nice", nil), 100, -1))
	a.Add("favorite_chara", eaapi.S16, pad(rList(row, "favorite_chara", nil), 20, -1))
	a.Add("special_area", eaapi.S16, pad(rList(row, "special_area", nil), 8, 0))
	a.Add("chocolate_charalist", eaapi.S16, pad(rList(row, "chocolate_charalist", nil), 5, -1))
	a.Add("chocolate_sp_chara", eaapi.S32, rInt(row, "chocolate_sp_chara", 0))
	a.Add("chocolate_pass_cnt", eaapi.S32, rInt(row, "chocolate_pass_cnt", 0))
	a.Add("chocolate_hon_cnt", eaapi.S32, rInt(row, "chocolate_hon_cnt", 0))
	a.Add("teacher_setting", eaapi.S16, pad(rList(row, "teacher_setting", nil), 10, -1))
	a.Add("welcom_pack", eaapi.Bool, rInt(row, "welcom_pack", 0))
	a.Add("ranking_node", eaapi.S32, rInt(row, "ranking_node", 0))
	a.Add("chara_ranking_kind_id", eaapi.S32, rInt(row, "chara_ranking_kind_id", 0))
	a.Add("navi_evolution_flg", eaapi.S8, rInt(row, "navi_evolution_flg", 1))
	a.Add("ranking_news_last_no", eaapi.S32, rInt(row, "ranking_news_last_no", 0))
	a.Add("power_point", eaapi.S32, rInt(row, "power_point", 0))
	a.Add("player_point", eaapi.S32, rInt(row, "player_point", 0))
	a.Add("power_point_list", eaapi.S32, pad(rList(row, "power_point_list", nil), 20, -1))
	a.Add("tutorial", eaapi.S16, rInt(row, "tutorial", 1))
	a.Add("staff", eaapi.S8, rInt(row, "staff", 0))
	a.Add("item_type", eaapi.S16, rInt(row, "item_type", 0))
	a.Add("item_id", eaapi.S16, rInt(row, "item_id", 0))
	a.Add("is_conv", eaapi.S8, rInt(row, "is_conv", -1))
	a.Add("license_data", eaapi.S16, pad(rList(row, "license_data", nil), 20, -1))
	a.Add("my_best", eaapi.S16, pad(rList(row, "my_best", nil), 20, -1))
	a.Add("latest_music", eaapi.S16, pad(rList(row, "latest_music", nil), 10, -1))
	a.Add("total_play_cnt", eaapi.S16, freshOr(fresh, 1, row, "total_play_cnt", 0))
	a.Add("today_play_cnt", eaapi.S16, rInt(row, "today_play_cnt", 0))
	a.Add("consecutive_days", eaapi.S16, rInt(row, "consecutive_days", 0))
	a.Add("total_days", eaapi.S16, rInt(row, "total_days", 0))
	a.Add("interval_day", eaapi.S16, rInt(row, "interval_day", 0))
	a.Add("active_fr_num", eaapi.U8, rInt(row, "active_fr_num", 0))
	a.Add("popn_class", eaapi.S8, rInt(row, "popn_class", 1))
}

func appendItem(root *eaapi.Node, itemType, id, param int64) {
	it := root.AddVoid("item")
	it.Add("type", eaapi.U8, itemType)
	it.Add("id", eaapi.U16, id)
	it.Add("param", eaapi.U16, param)
	it.Add("is_new", eaapi.Bool, false)
	it.Add("get_time", eaapi.U64, 0)
}

var staticItemIDs = []int64{
	2171, 2330, 2329, 2168, 2338, 2339, 2165, 2358, 2359, 2369,
	2370, 2371, 2353, 2352, 2354, 2324, 2325, 2292, 2334, 2335,
	2342, 2343, 2347, 2348, 2349, 2350, 2351, 2360, 2361, 2362,
	2356, 2357, 2372, 2373, 2303, 2296, 2340, 0,
}

// appendForceUnlockedSongs is _append_force_unlocked_songs: every song of
// the version that is not already an item.
func (h *HiCheers) appendForceUnlockedSongs(ctx context.Context, root *eaapi.Node) {
	songs, ok := h.DB.GetMusic(ctx, h.Version, nil)
	if !ok {
		return
	}
	existing := map[int64]bool{}
	for _, c := range root.All("item") {
		if id := c.Child("id"); id != nil {
			existing[id.Int()] = true
		}
	}
	ids := map[int64]bool{}
	for _, s := range songs {
		if v := rv(s, "songId"); v != nil {
			ids[jsonx.ToInt(v)] = true
		}
	}
	sorted := make([]int64, 0, len(ids))
	for id := range ids {
		sorted = append(sorted, id)
	}
	sort.Slice(sorted, func(i, j int) bool { return sorted[i] < sorted[j] })
	for _, id := range sorted {
		if !existing[id] {
			appendItem(root, 0, id, 15)
			existing[id] = true
		}
	}
}

func appendNetvs(root *eaapi.Node, row db.Row) {
	n := root.AddVoid("netvs")
	n.Add("record", eaapi.S16, rList(row, "netvs_record", fill(6, 0)))
	dialogs := []any{"", "", "", "", "", ""}
	if v := rv(row, "netvs_dialog"); v != nil {
		dialogs = jsonx.AsList(v)
	}
	for _, d := range dialogs {
		n.Add("dialog", eaapi.Str, jsonx.ToStr(d))
	}
	n.Add("ojama_condition", eaapi.S8, rList(row, "ojama_condition", fill(74, 0)))
	n.Add("set_ojama", eaapi.S8, rList(row, "set_ojama", fill(3, 0)))
	n.Add("set_recommend", eaapi.S8, rList(row, "set_recommend", fill(3, 0)))
	n.Add("netvs_play_cnt", eaapi.U32, rInt(row, "netvs_play_cnt", 0))
}

var customizeKeys = []string{
	"seal_0", "seal_1", "seal_2", "seal_3", "seal_4", "seal_5",
	"seal_6", "seat", "touch_th", "lane_cover", "stage_bk", "highlight",
}

func appendCustomize(root *eaapi.Node, row db.Row) {
	cust := jsonx.AsObj(rv(row, "customize"))
	c := root.AddVoid("customize")
	for _, f := range []string{"effect_left", "effect_center", "effect_right", "hukidashi", "comment_1", "comment_2"} {
		c.Add(f, eaapi.U16, rInt(row, f, 0))
	}
	for _, f := range customizeKeys {
		var v int64
		if cust != nil {
			v = jsonx.ToInt(cust.Get(f))
		}
		c.Add(f, eaapi.U16, v)
	}
}

// appendProfileSections is _append_profile_sections.
func (h *HiCheers) appendProfileSections(ctx context.Context, root *eaapi.Node, row db.Row, user int64, hasUser, fresh bool) {
	appendAccount(root, row, fresh)
	root.AddVoid("eaappli").Add("relation", eaapi.S8, 1)
	root.AddVoid("info").Add("ep", eaapi.U16, rInt(row, "ep", 0))

	cfg := root.AddVoid("config")
	cfg.Add("mode", eaapi.U8, rInt(row, "mode", 0))
	cfg.Add("chara", eaapi.S16, rInt(row, "chara", -1))
	cfg.Add("music", eaapi.S16, rInt(row, "music", -1))
	cfg.Add("sheet", eaapi.U8, rInt(row, "sheet", 0))
	cfg.Add("category", eaapi.S8, rInt(row, "category", -1))
	cfg.Add("sub_category", eaapi.S8, rInt(row, "sub_category", -1))
	cfg.Add("chara_category", eaapi.S8, rInt(row, "chara_category", -1))
	cfg.Add("course_id", eaapi.S16, rInt(row, "course_id", 0))
	cfg.Add("course_folder", eaapi.S8, rInt(row, "course_folder", 0))
	cfg.Add("ms_banner_disp", eaapi.S8, freshOr(fresh, -1, row, "ms_banner_disp", 0))
	cfg.Add("ms_down_info", eaapi.S8, freshOr(fresh, -1, row, "ms_down_info", 0))
	cfg.Add("ms_side_info", eaapi.S8, rInt(row, "ms_side_info", 3))
	cfg.Add("ms_raise_type", eaapi.S8, freshOr(fresh, -1, row, "ms_raise_type", 0))
	cfg.Add("ms_rnd_type", eaapi.S8, rInt(row, "ms_rnd_type", 0))
	cfg.Add("banner_sort", eaapi.S8, freshOr(fresh, -1, row, "banner_sort", 0))
	cfg.Add("disp_setting", eaapi.S8, freshOr(fresh, -1, row, "disp_setting", 0))
	cfg.Add("h_vol", eaapi.S8, freshOr(fresh, -1, row, "h_vol", 0))
	cfg.Add("hiscore_disp", eaapi.Bool, rInt(row, "hiscore_disp", 0))
	cfg.Add("lane_type", eaapi.S8, freshOr(fresh, -1, row, "lane_type", 0))
	cfg.Add("brightness", eaapi.S8, rInt(row, "brightness", 50))
	cfg.Add("key_beam", eaapi.S8, freshOr(fresh, -1, row, "key_beam", 0))
	cfg.Add("lane_line", eaapi.S8, freshOr(fresh, -1, row, "lane_line", 0))

	opt := root.AddVoid("option")
	opt.Add("hispeed", eaapi.S16, freshOr(fresh, 0, row, "hispeed", 10))
	opt.Add("popkun", eaapi.U8, rInt(row, "popkun", 0))
	opt.Add("hidden", eaapi.Bool, rInt(row, "hidden", 0))
	opt.Add("hidden_rate", eaapi.S16, freshOr(fresh, 0, row, "hidden_rate", -1))
	opt.Add("sudden", eaapi.Bool, rInt(row, "sudden", 0))
	opt.Add("sudden_rate", eaapi.S16, freshOr(fresh, 0, row, "sudden_rate", -1))
	opt.Add("randmir", eaapi.S8, rInt(row, "randmir", 0))
	opt.Add("gauge_type", eaapi.S8, rInt(row, "gauge_type", 0))
	opt.Add("ojama_0", eaapi.U8, rInt(row, "ojama_0", 0))
	opt.Add("ojama_1", eaapi.U8, rInt(row, "ojama_1", 0))
	opt.Add("forever_0", eaapi.Bool, rInt(row, "forever_0", 0))
	opt.Add("forever_1", eaapi.Bool, rInt(row, "forever_1", 0))
	opt.Add("full_setting", eaapi.Bool, freshOr(fresh, 0, row, "full_setting", 1))
	opt.Add("judge", eaapi.U8, freshOr(fresh, 0, row, "judge", 1))
	opt.Add("guide_se", eaapi.S8, rInt(row, "guide_se", 0))
	opt.Add("lift", eaapi.Bool, rInt(row, "lift", 0))
	opt.Add("lift_rate", eaapi.S16, freshOr(fresh, 0, row, "lift_rate", -1))
	opt.Add("guide_se_vol", eaapi.U8, rInt(row, "guide_se_vol", 3))
	opt.Add("judge_ad", eaapi.S8, rInt(row, "judge_ad", 0))
	opt.Add("roof", eaapi.S16, rInt(row, "roof", 0))
	opt.Add("long_pop", eaapi.S8, rInt(row, "long_pop", 0))

	cate := root.AddVoid("custom_cate")
	cate.Add("valid", eaapi.S8, rInt(row, "custom_valid", 0))
	for _, f := range []string{"lv_min", "lv_max", "medal_min", "medal_max", "friend_no", "score_flg"} {
		cate.Add(f, eaapi.S8, rInt(row, "custom_"+f, -1))
	}

	navi := root.AddVoid("navi_data")
	navi.Add("raisePoint", eaapi.S32, fill(5, 0))
	for id := range 13 {
		p := navi.AddVoid("navi_param")
		p.Add("navi_id", eaapi.U16, id)
		p.Add("friendship", eaapi.S32, 0)
	}

	su, hasSU := h.settingUser(ctx, user, hasUser)
	if h.getOption(ctx, su, hasSU, "popn_force_unlock_songs", 1) != 0 {
		h.appendForceUnlockedSongs(ctx, root)
	} else {
		for _, id := range staticItemIDs {
			appendItem(root, 0, id, 15)
		}
	}
	if h.getOption(ctx, su, hasSU, "popn_force_unlock_deco", 1) != 0 {
		for id := int64(1); id < 170; id++ {
			appendItem(root, 7, id, 0)
		}
	}
	for id := range 56 {
		c := root.AddVoid("chara_param_old")
		c.Add("chara_id", eaapi.U16, id)
		c.Add("friendship", eaapi.U16, 0)
	}
	for _, id := range []int64{42, 117, 192} {
		m := root.AddVoid("mission")
		m.Add("mission_id", eaapi.U32, id)
		m.Add("gauge_point", eaapi.U32, 0)
		m.Add("mission_comp", eaapi.U32, 0)
	}
	appendNetvs(root, row)
	appendCustomize(root, row)
	st := root.AddVoid("stamp")
	st.Add("stamp_id", eaapi.S16, rInt(row, "stamp_id", 0))
	st.Add("cnt", eaapi.S16, rInt(row, "stamp_cnt", 0))
	root.AddVoid("event_p29")
}

func (h *HiCheers) profileResponse(ctx context.Context, row db.Row, user int64, hasUser, fresh bool) *eaapi.Node {
	root := eaapi.V("player24", "status", "0")
	root.Add("result", eaapi.S8, 0)
	h.appendProfileSections(ctx, root, row, user, hasUser, fresh)
	return root
}

type infoOpts struct {
	rootName                                  string
	includePlayID                             bool
	musicPhase, extraStagePhase, tataitePhase int64
	enableLicenses, forceUnlockSongs          bool
	licenseMusic, popularChara, popularMusic  []int64
}

// infoResponse is _info_response.
func infoResponse(o infoOpts) *eaapi.Node {
	root := eaapi.V(o.rootName)
	if o.includePlayID {
		root.Add("play_id", eaapi.S32, 0)
	}
	for _, p := range eventPhases {
		v := p[1]
		switch p[0] {
		case 0:
			v = o.musicPhase
		case 2:
			v = o.extraStagePhase
		case 4:
			v = o.tataitePhase
		}
		n := root.AddVoid("phase")
		n.Add("event_id", eaapi.S16, p[0])
		n.Add("phase", eaapi.S16, v)
	}
	for id := range 5 {
		c := root.AddVoid("choco")
		c.Add("choco_id", eaapi.S16, id)
		c.Add("param", eaapi.S32, -1)
	}
	for _, g := range [][3]int64{{1, 15, 30}, {16, 30, 40}, {31, 45, 60}, {46, 60, 80}, {61, 98, 200}, {99, 169, 250}} {
		for id := g[0]; id <= g[1]; id++ {
			n := root.AddVoid("goods")
			n.Add("item_id", eaapi.S32, id)
			n.Add("item_type", eaapi.S16, 3)
			n.Add("price", eaapi.S32, g[2])
			n.Add("goods_type", eaapi.S16, 0)
		}
	}
	for i, c := range o.popularChara {
		n := root.AddVoid("popular")
		n.Add("rank", eaapi.S16, i+1)
		n.Add("chara_num", eaapi.S16, c)
	}
	for _, m := range o.popularMusic {
		root.AddVoid("popular_music").Add("music_num", eaapi.S16, m)
	}
	lic := o.licenseMusic
	if lic == nil {
		lic = []int64{}
	}
	if o.forceUnlockSongs {
		root.Add("license_music", eaapi.S16, lic)
		root.Add("license_music_new", eaapi.S16, lic)
	} else if o.enableLicenses {
		root.Add("license_music", eaapi.S16, lic)
	}
	return root
}

// configuredInfo is _configured_info_response.
func (h *HiCheers) configuredInfo(ctx context.Context, su int64, hasSU bool, rootName string, includePlayID bool) *eaapi.Node {
	return infoResponse(infoOpts{
		rootName:         rootName,
		includePlayID:    includePlayID,
		musicPhase:       h.getOption(ctx, su, hasSU, "popn_music_phase", 8),
		extraStagePhase:  h.getOption(ctx, su, hasSU, "popn_extra_stage_phase", 4),
		tataitePhase:     h.getOption(ctx, su, hasSU, "popn_tataite_ponpon_phase", 12),
		popularChara:     h.DB.GetPopularChara(ctx, 20),
		popularMusic:     h.DB.GetPopularMusic(ctx, h.Version, 500),
		licenseMusic:     h.DB.GetLicenseMusic(ctx, h.Version),
		enableLicenses:   h.getOption(ctx, su, hasSU, "popn_enable_licenses", 1) != 0,
		forceUnlockSongs: h.getOption(ctx, su, hasSU, "popn_force_unlock_songs", 1) != 0,
	})
}

func (h *HiCheers) HandlePcbBoot(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("pcb24")
}

func (h *HiCheers) HandlePcbError(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("pcb24")
}

func (h *HiCheers) HandlePcbWrite(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("pcb24")
}

func (h *HiCheers) HandleInfoCommon(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	su, hasSU := h.settingUser(ctx, 0, false)
	return h.configuredInfo(ctx, su, hasSU, "info24", false), nil
}

// existingProfile is the lookup handle_player_read/new do before
// _get_profile creates one.
func (h *HiCheers) existingProfile(ctx context.Context, req *eaapi.Node) (int64, bool, db.Row) {
	refID, _ := xval(req, "player/ref_id").(string)
	if refID == "" {
		return 0, false, nil
	}
	user, ok := h.DB.User.GetUserIdByRefid(ctx, refID)
	if !ok {
		return 0, false, nil
	}
	return user, true, h.DB.GetProfile(ctx, user)
}

func (h *HiCheers) HandlePlayerRead(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	user, hasUser, existing := h.existingProfile(ctx, req)
	_, profile, _ := h.getProfile(ctx, req)
	if hasUser && existing != nil && rInt(profile, "total_play_cnt", 0) <= 1 {
		migration := jsonx.O("total_play_cnt", 2, "tutorial", 0, "sc_news_no", 2951)
		h.DB.UpdateProfile(ctx, user, migration)
		if profile == nil {
			profile = jsonx.New()
		}
		profile = profile.Clone().Update(migration)
	}
	return h.profileResponse(ctx, profile, user, hasUser, false), nil
}

func (h *HiCheers) HandlePlayerNew(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	user, hasUser, existing := h.existingProfile(ctx, req)
	_, profile, _ := h.getProfile(ctx, req)
	return h.profileResponse(ctx, profile, user, hasUser, existing == nil), nil
}

func (h *HiCheers) HandlePlayerConversion(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return h.HandlePlayerRead(ctx, req)
}

func (h *HiCheers) HandlePlayerStart(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	user, profile, ok := h.getProfile(ctx, req)
	if ok && profile != nil {
		h.DB.UpdateProfile(ctx, user, jsonx.O(
			"total_play_cnt", rInt(profile, "total_play_cnt", 0)+1,
			"today_play_cnt", rInt(profile, "today_play_cnt", 0)+1,
		))
	}
	su, hasSU := h.settingUser(ctx, user, ok)
	return h.configuredInfo(ctx, su, hasSU, "player24", true), nil
}

func (h *HiCheers) HandlePlayerEnd(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("player24")
}

func (h *HiCheers) HandlePlayerLogout(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("player24")
}

func (h *HiCheers) HandlePlayerReadOption(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("player24")
}

var playlogFields = []string{
	"clear_type", "clear_rank", "score", "cool", "great", "good", "bad", "combo",
	"highlight", "gauge", "gauge_type", "is_netvs", "is_win", "is_image_store",
	"is_option_save", "hispeed", "popkun", "hidden", "hidden_rate", "sudden",
	"sudden_rate", "randmir", "ojama_0", "ojama_1", "forever_0", "forever_1",
	"full_setting", "guide_se", "guide_se_vol", "lift", "lift_rate", "judge_ad",
	"roof", "long_pop", "judge", "slow", "fast", "ex_gauge_lv", "is_super_extra",
	"netvs_ojama_type", "netvs_type", "netvs_rank", "netvs_ojama_0",
	"netvs_ojama_1", "netvs_ojama_2", "play_date", "select_total_time",
	"select_used_time", "select_remain_time", "category", "sub_category",
	"matching", "ojama_vs",
}

// playlogValues is _playlog_values: the stage's fields, falling back to the
// parent player node and then the profile; nil values are dropped.
func playlogValues(node, parent *eaapi.Node, stage int64, hasStage bool, profile db.Row) *jsonx.Obj {
	value := func(name string, def any) any {
		v := xval(node, name)
		if v == nil && parent != nil {
			v = xval(parent, name)
		}
		if v == nil {
			return def
		}
		return v
	}
	parentValue := func(path string, def any) any {
		if parent == nil {
			return def
		}
		if v := xval(parent, path); v != nil {
			return v
		}
		return def
	}
	var stageDef any
	if hasStage {
		stageDef = stage
	}
	out := jsonx.New()
	set := func(k string, v any) {
		if v != nil {
			out.Set(k, v)
		}
	}
	set("ref_id", value("ref_id", nil))
	set("data_id", value("data_id", nil))
	set("name", value("name", rv(profile, "name")))
	set("chara_num", value("chara_num", parentValue("config/chara", rv(profile, "chara"))))
	set("mode", value("mode", parentValue("config/mode", rv(profile, "mode"))))
	set("play_id", value("play_id", parentValue("account/play_id", nil)))
	set("stage", value("stage", stageDef))
	set("music_num", value("music_num", value("no", int64(0))))
	set("sheet_num", value("sheet_num", value("sheet", int64(0))))
	for _, f := range playlogFields {
		set(f, value(f, nil))
	}
	return out
}

func (h *HiCheers) saveMusic(ctx context.Context, user int64, node, parent *eaapi.Node, stage int64, hasStage bool, profile db.Row) {
	h.DB.PutPlaylog(ctx, user, playlogValues(node, parent, stage, hasStage, profile))
}

var optionFields = []string{
	"hispeed", "popkun", "hidden", "hidden_rate", "sudden", "sudden_rate",
	"randmir", "gauge_type", "ojama_0", "ojama_1", "forever_0", "forever_1",
	"full_setting", "judge", "guide_se", "guide_se_vol", "lift", "lift_rate",
	"judge_ad", "roof", "long_pop",
}

func (h *HiCheers) HandlePlayerWriteMusic(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	user, profile, ok := h.getProfile(ctx, req)
	node := req.Child("player")
	if ok && node != nil {
		h.saveMusic(ctx, user, node, nil, 0, false, profile)
		if jsonx.Truthy(xval(node, "is_option_save")) {
			vals := jsonx.New()
			for _, f := range optionFields {
				if v := xval(node, f); v != nil {
					vals.Set(f, v)
				}
			}
			if vals.Len() > 0 {
				h.DB.UpdateProfile(ctx, user, vals)
			}
		}
	}
	return ok24("player24")
}

// scoreResponse is _score_response.
func scoreResponse(scores []db.Row) *eaapi.Node {
	root := eaapi.V("player24")
	for _, r := range scores {
		m := root.AddVoid("music")
		m.Add("music_num", eaapi.S16, rInt(r, "music_num", 0))
		m.Add("sheet_num", eaapi.U8, rInt(r, "sheet_num", 0))
		m.Add("score", eaapi.S32, rInt(r, "score", 0))
		m.Add("clear_type", eaapi.U8, rInt(r, "clear_type", 0))
		m.Add("clear_rank", eaapi.U8, rInt(r, "clear_rank", 0))
		m.Add("cnt", eaapi.S16, rInt(r, "cnt", 0))
	}
	root.Set("status", "0")
	return root
}

func (h *HiCheers) HandlePlayerReadScore(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	user, _, ok := h.getProfile(ctx, req)
	var scores []db.Row
	if ok {
		scores = h.DB.GetScores(ctx, user)
	}
	return scoreResponse(scores), nil
}

var writeSections = []struct {
	name   string
	fields []string
}{
	{"account", []string{
		"name", "tutorial", "read_news", "latest_music", "total_play_cnt",
		"today_play_cnt", "nice", "favorite_chara", "popn_class", "power_point",
		"power_point_list", "sc_news_no", "read_policy", "language",
	}},
	{"config", []string{
		"mode", "chara", "music", "sheet", "category", "sub_category",
		"chara_category", "ms_banner_disp", "ms_down_info", "ms_raise_type",
		"banner_sort", "disp_setting", "h_vol", "hiscore_disp", "lane_type",
		"brightness", "key_beam", "lane_line",
	}},
	{"option", optionFields},
}

func (h *HiCheers) HandlePlayerWrite(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	user, profile, ok := h.getProfile(ctx, req)
	node := req.Child("player")
	if !ok || node == nil {
		return ok24("player24")
	}
	vals := jsonx.New()
	for _, sec := range writeSections {
		sn := node.Child(sec.name)
		if sn == nil {
			continue
		}
		for _, f := range sec.fields {
			if v := xval(sn, f); v != nil {
				vals.Set(f, v)
			}
		}
	}
	if info := node.Child("info"); info != nil {
		if v := xval(info, "ep"); v != nil {
			vals.Set("ep", v)
		}
	}
	if cn := node.Child("customize"); cn != nil {
		cust := jsonx.New()
		if old := jsonx.AsObj(rv(profile, "customize")); old != nil {
			cust = old.Clone()
		}
		for _, c := range cn.Children {
			cust.Set(c.Name, nodeValue(c))
		}
		vals.Set("customize", cust)
	}
	h.DB.UpdateProfile(ctx, user, vals)
	for i, st := range node.All("stage") {
		h.saveMusic(ctx, user, st, node, int64(i+1), true, profile)
	}
	return ok24("player24")
}

func (h *HiCheers) HandlePlayerFriend(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("player24")
}

func (h *HiCheers) HandlePlayerWriteCourse(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("player24")
}

func (h *HiCheers) HandlePlayerUpdateRanking(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("player24")
}

func (h *HiCheers) HandlePlayerBuy(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("player24")
}

func (h *HiCheers) HandlePlayerTsumtsum(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return ok24("player24")
}

func (h *HiCheers) HandleLoctest24Log(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("loctest24"), nil
}

func (h *HiCheers) HandleLobby24Update(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("lobby24"), nil
}

func (h *HiCheers) HandleLobby24Delete(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("lobby24"), nil
}

func (h *HiCheers) HandleSppassOpen(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("sppass"), nil
}

func (h *HiCheers) HandleSppassLookup(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("sppass"), nil
}

func (h *HiCheers) HandleSppassClose(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("sppass"), nil
}
