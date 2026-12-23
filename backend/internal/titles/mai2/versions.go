package mai2

import (
	"context"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// setCmVersion is the user_data["lastDataVersion"] = ... line of the
// handle_cm_get_user_preview_api_request overrides.
func setCmVersion(r any, ver string) any {
	o, ok := r.(*jsonx.Obj)
	if !ok || o == nil {
		raise("TypeError", "'NoneType' object does not support item assignment")
	}
	o.Set("lastDataVersion", ver)
	return o
}

// DXPlus is Mai2DXPlus (dxplus.py).
type DXPlus struct{ *DX }

// NewDXPlus is Mai2DXPlus.__init__.
func NewDXPlus(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *DXPlus {
	v := &DXPlus{NewDX(core, cfg, data, log)}
	v.Version = VerMaimaiDXPlus
	v.SetSelf(v)
	return v
}

// Splash is Mai2Splash (splash.py).
type Splash struct{ *DXPlus }

// NewSplash is Mai2Splash.__init__.
func NewSplash(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *Splash {
	v := &Splash{NewDXPlus(core, cfg, data, log)}
	v.Version = VerMaimaiDXSplash
	v.SetSelf(v)
	return v
}

// SplashPlus is Mai2SplashPlus (splashplus.py).
type SplashPlus struct{ *Splash }

// NewSplashPlus is Mai2SplashPlus.__init__.
func NewSplashPlus(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *SplashPlus {
	v := &SplashPlus{NewSplash(core, cfg, data, log)}
	v.Version = VerMaimaiDXSplashPlus
	v.SetSelf(v)
	return v
}

// Universe is Mai2Universe (universe.py).
type Universe struct{ *SplashPlus }

// NewUniverse is Mai2Universe.__init__.
func NewUniverse(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *Universe {
	v := &Universe{NewSplashPlus(core, cfg, data, log)}
	v.Version = VerMaimaiDXUniverse
	v.SetSelf(v)
	return v
}

// UniversePlus is Mai2UniversePlus (universeplus.py).
type UniversePlus struct{ *Universe }

// NewUniversePlus is Mai2UniversePlus.__init__.
func NewUniversePlus(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *UniversePlus {
	v := &UniversePlus{NewUniverse(core, cfg, data, log)}
	v.Version = VerMaimaiDXUniversePlus
	v.SetSelf(v)
	return v
}

// HandleCmGetUserPreviewApiRequest is Mai2UniversePlus.handle_cm_get_user_preview_api_request.
func (v *UniversePlus) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return setCmVersion(v.Universe.HandleCmGetUserPreviewApiRequest(ctx, data), "1.25.00")
}

// Festival is Mai2Festival (festival.py).
type Festival struct{ *UniversePlus }

// NewFestival is Mai2Festival.__init__.
func NewFestival(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *Festival {
	v := &Festival{NewUniversePlus(core, cfg, data, log)}
	v.Version = VerMaimaiDXFestival
	v.SetSelf(v)
	return v
}

// HandleCmGetUserPreviewApiRequest is Mai2Festival.handle_cm_get_user_preview_api_request.
func (v *Festival) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return setCmVersion(v.UniversePlus.HandleCmGetUserPreviewApiRequest(ctx, data), "1.30.00")
}

// HandleUserLoginApiRequest is Mai2Festival.handle_user_login_api_request.
func (v *Festival) HandleUserLoginApiRequest(ctx context.Context, data *jsonx.Obj) any {
	r := v.UniversePlus.HandleUserLoginApiRequest(ctx, data)
	o, ok := r.(*jsonx.Obj)
	if !ok || o == nil {
		raise("TypeError", "'NoneType' object does not support item assignment")
	}
	o.Set("Bearer", "ARTEMiSTOKEN")
	return o
}

// FestivalPlus is Mai2FestivalPlus (festivalplus.py).
type FestivalPlus struct{ *Festival }

// NewFestivalPlus is Mai2FestivalPlus.__init__.
func NewFestivalPlus(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *FestivalPlus {
	v := &FestivalPlus{NewFestival(core, cfg, data, log)}
	v.Version = VerMaimaiDXFestivalPlus
	v.SetSelf(v)
	return v
}

// HandleCmGetUserPreviewApiRequest is Mai2FestivalPlus.handle_cm_get_user_preview_api_request.
func (v *FestivalPlus) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return setCmVersion(v.Festival.HandleCmGetUserPreviewApiRequest(ctx, data), "1.35.00")
}

// Buddies is Mai2Buddies (buddies.py).
type Buddies struct{ *FestivalPlus }

// NewBuddies is Mai2Buddies.__init__.
func NewBuddies(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *Buddies {
	v := &Buddies{NewFestivalPlus(core, cfg, data, log)}
	v.Version = VerMaimaiDXBuddies
	v.SetSelf(v)
	return v
}

// HandleCmGetUserPreviewApiRequest is Mai2Buddies.handle_cm_get_user_preview_api_request.
func (v *Buddies) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return setCmVersion(v.FestivalPlus.HandleCmGetUserPreviewApiRequest(ctx, data), "1.40.00")
}

// BuddiesPlus is Mai2BuddiesPlus (buddiesplus.py).
type BuddiesPlus struct{ *Buddies }

// NewBuddiesPlus is Mai2BuddiesPlus.__init__.
func NewBuddiesPlus(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *BuddiesPlus {
	v := &BuddiesPlus{NewBuddies(core, cfg, data, log)}
	v.Version = VerMaimaiDXBuddiesPlus
	v.SetSelf(v)
	return v
}

// HandleCmGetUserPreviewApiRequest is Mai2BuddiesPlus.handle_cm_get_user_preview_api_request.
func (v *BuddiesPlus) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return setCmVersion(v.Buddies.HandleCmGetUserPreviewApiRequest(ctx, data), "1.45.00")
}

// HandleGetGameWeeklyDataApiRequest is handle_get_game_weekly_data_api_request.
func (v *BuddiesPlus) HandleGetGameWeeklyDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("gameWeeklyData", jsonx.O(
		"missionCategory", 0,
		"updateDate", "2024-03-21 09:00:00",
		"beforeDate", "2099-12-31 00:00:00",
	))
}

// HandleCreateTokenApiRequest is handle_create_token_api_request.
func (v *BuddiesPlus) HandleCreateTokenApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("Bearer", "ARTEMiSTOKEN")
}

// HandleRemoveTokenApiRequest is handle_remove_token_api_request.
func (v *BuddiesPlus) HandleRemoveTokenApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.New()
}

// HandleGetUserFriendBonusApiRequest is handle_get_user_friend_bonus_api_request.
func (v *BuddiesPlus) HandleGetUserFriendBonusApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", need(data, "userId"), "returnCode", 1, "getMiles", 0)
}

// HandleGetUserShopStockApiRequest is handle_get_user_shop_stock_api_request.
func (v *BuddiesPlus) HandleGetUserShopStockApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("userId", need(data, "userId"), "userShopStockList", []any{})
}

// HandleGetUserMissionDataApiRequest is handle_get_user_mission_data_api_request.
func (v *BuddiesPlus) HandleGetUserMissionDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O(
		"userId", need(data, "userId"),
		"userMissionDataList", []any{},
		"userWeeklyData", jsonx.O(
			"lastLoginWeek", "2024-03-21 09:00:00",
			"beforeLoginWeek", "2099-12-31 00:00:00",
			"friendBonusFlag", false,
		),
	)
}

// Prism is Mai2Prism (prism.py).
type Prism struct{ *BuddiesPlus }

// NewPrism is Mai2Prism.__init__.
func NewPrism(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *Prism {
	v := &Prism{NewBuddiesPlus(core, cfg, data, log)}
	v.Version = VerMaimaiDXPrism
	v.SetSelf(v)
	return v
}

// HandleCmGetUserPreviewApiRequest is Mai2Prism.handle_cm_get_user_preview_api_request.
func (v *Prism) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return setCmVersion(v.BuddiesPlus.HandleCmGetUserPreviewApiRequest(ctx, data), "1.50.00")
}

// HandleGetUserNewItemListApiRequest is handle_get_user_new_item_list_api_request.
func (v *Prism) HandleGetUserNewItemListApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("user_id", need(data, "userId"), "userItemList", []any{})
}

// zfill is str.zfill.
func zfill(s string, n int) string {
	l := len([]rune(s))
	if l >= n {
		return s
	}
	pad := strings.Repeat("0", n-l)
	if s != "" && (s[0] == '-' || s[0] == '+') {
		return s[:1] + pad + s[1:]
	}
	return pad + s
}

// pathJoin is os.path.join for POSIX paths.
func pathJoin(parts ...string) string {
	out := ""
	for _, p := range parts {
		switch {
		case strings.HasPrefix(p, "/"):
			out = p
		case out == "" || strings.HasSuffix(out, "/"):
			out += p
		default:
			out += "/" + p
		}
	}
	return out
}

func parseNonNegInt(v any, maxVal int64) (int64, bool) {
	s := strings.TrimSpace(jsonx.ToStr(v))
	if s == "" {
		return 0, false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return 0, false
		}
	}
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil || n < 0 || n > maxVal {
		return 0, false
	}
	return n, true
}

// HandleGetGameMusicScoreApiRequest is handle_get_game_music_score_api_request.
func (v *Prism) HandleGetGameMusicScoreApiRequest(ctx context.Context, data *jsonx.Obj) any {
	resp := func(score string) any {
		return jsonx.O("gameMusicScore", jsonx.O(
			"musicId", need(data, "musicId"),
			"level", need(data, "level"),
			"type", need(data, "type"),
			"scoreData", score,
		))
	}
	if !v.Cfg.ChartsEnable() || v.Cfg.ChartsChartFolder() == "" {
		return resp("")
	}
	musicNum, ok1 := parseNonNegInt(need(data, "musicId"), 99999999)
	levelNum, ok2 := parseNonNegInt(need(data, "level"), 99)
	if !ok1 || !ok2 {
		v.Log.Warnf("Invalid musicId or level in GetGameMusicScoreApi request")
		return resp("")
	}
	musicID := fmt.Sprintf("%06d", musicNum)
	levelID := fmt.Sprintf("%02d", levelNum)
	folder := "music" + musicID

	var target string
	switch typ := need(data, "type"); {
	case pyEq(typ, 0):
		target = musicID + "_" + levelID + ".ma2"
	case pyEq(typ, 1):
		target = musicID + "_" + levelID + "_L.ma2"
	case pyEq(typ, 2):
		target = musicID + "_" + levelID + "_R.ma2"
	default:
		v.Log.Errorf("Invalid MusicScore type!")
		return resp("")
	}
	baseDir := filepath.Clean(v.Cfg.ChartsChartFolder())
	chartPath := filepath.Clean(filepath.Join(baseDir, strconv.Itoa(v.Version), folder, target))
	rel, err := filepath.Rel(baseDir, chartPath)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		v.Log.Warnf("Rejected chart path outside chart folder: %s", target)
		return resp("")
	}
	if st, err := os.Stat(chartPath); err == nil && st.Mode().IsRegular() {
		b, err := os.ReadFile(chartPath)
		if err != nil {
			raise("OSError", "%v", err)
		}
		return resp(base64.StdEncoding.EncodeToString(b))
	}
	v.Log.Warnf("Version %d Chart %s not found!", v.Version, target)
	return resp("")
}

// HandleGetGameKaleidxScopeApiRequest is Mai2Prism.handle_get_game_kaleidx_scope_api_request.
func (v *Prism) HandleGetGameKaleidxScopeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return kaleidxGates(4, 0)
}

// kaleidxGates is the gameKaleidxScopeList of gates 1..n (phase 6), with
// gate n at lastPhase when it is non-zero.
func kaleidxGates(n, lastPhase int) any {
	lst := []any{}
	for g := 1; g <= n; g++ {
		ph := 6
		if g == n && lastPhase != 0 {
			ph = lastPhase
		}
		lst = append(lst, jsonx.O("gateId", g, "phaseId", ph))
	}
	return jsonx.O("gameKaleidxScopeList", lst)
}

// kaleidxCondition is Mai2Constants.KALEIDXSCOPE_KEY_CONDITION[gate].
func kaleidxCondition(gate int) []int64 {
	c, ok := KaleidxscopeKeyCondition[gate]
	if !ok {
		raise("KeyError", "%d", gate)
	}
	return c
}

// kaleidxSongGate is the "every listed song has a best score" key check.
func (v *Prism) kaleidxSongGate(ctx context.Context, userID int64, gate int) {
	cond := kaleidxCondition(gate)
	satisfied := 0
	for _, song := range cond {
		s := song
		if rows := v.Data.Score.GetBestScores(ctx, userID, &s, true, nil, nil, nil); len(rows) > 0 {
			satisfied++
		}
	}
	if len(cond) == satisfied {
		v.Data.Score.PutUserKaleidxscope(ctx, userID, jsonx.O("gateId", gate, "isKeyFound", true))
	}
}

// kaleidxFrameGate is the gate 2 check: the "Latent Kingdom" frame and a
// play (one playlogId) made only of distinct listed songs.
func (v *Prism) kaleidxFrameGate(ctx context.Context, userID int64) {
	profile := v.Data.Profile.GetProfileDetail(ctx, userID, v.ver(), true)
	if profile == nil {
		raise("TypeError", "'NoneType' object is not subscriptable")
	}
	if !pyEq(profile.Get("frameId"), 459504) {
		return
	}
	playlogs := v.Data.Score.GetPlaylogs(ctx, userID, 0, 0)
	if playlogs == nil {
		raise("TypeError", "'NoneType' object is not iterable")
	}
	var order []string
	byID := map[string][]any{}
	for _, p := range playlogs {
		k := jsonx.Dumps(p.Get("playlogId"))
		if _, ok := byID[k]; !ok {
			order = append(order, k)
		}
		byID[k] = append(byID[k], p.Get("musicId"))
	}
	allowed := kaleidxCondition(2)
	valid := false
	for _, k := range order {
		ids := byID[k]
		seen := map[string]bool{}
		dup := false
		for _, m := range ids {
			mk := jsonx.Dumps(m)
			if seen[mk] {
				dup = true
				break
			}
			seen[mk] = true
		}
		if dup {
			continue
		}
		all := true
		for _, m := range ids {
			if !inInts(m, allowed) {
				all = false
				break
			}
		}
		if all {
			valid = true
		}
	}
	if valid {
		v.Data.Score.PutUserKaleidxscope(ctx, userID, jsonx.O("gateId", 2, "isKeyFound", true))
	}
}

func inInts(v any, set []int64) bool {
	for _, s := range set {
		if pyEq(v, s) {
			return true
		}
	}
	return false
}

// kaleidxList is the response tail of the get_user_kaleidx_scope handlers.
func (v *Prism) kaleidxList(ctx context.Context, data *jsonx.Obj) any {
	rows := v.Data.Score.GetUserKaleidxscopeList(ctx, uid(data))
	if rows == nil {
		return jsonx.O("userId", need(data, "userId"), "userKaleidxScopeList", []any{})
	}
	lst := []any{}
	for _, r := range rows {
		lst = append(lst, asdict(r, "user", "id"))
	}
	return jsonx.O("userId", need(data, "userId"), "userKaleidxScopeList", lst)
}

// HandleGetUserKaleidxScopeApiRequest is Mai2Prism.handle_get_user_kaleidx_scope_api_request.
func (v *Prism) HandleGetUserKaleidxScopeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	for gate := 1; gate < 5; gate++ {
		switch gate {
		case 1, 4:
			v.kaleidxSongGate(ctx, userID, gate)
		case 2:
			v.kaleidxFrameGate(ctx, userID)
		}
	}
	return v.kaleidxList(ctx, data)
}

// HandleUploadUserPlaylogListApiRequest is handle_upload_user_playlog_list_api_request.
func (v *Prism) HandleUploadUserPlaylogListApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	for _, p := range objs(data, "userPlaylogList") {
		v.Data.Score.PutPlaylog(ctx, userID, p, true)
	}
	return jsonx.O("returnCode", 1, "apiName", "UploadUserPlaylogListApi")
}

// PrismPlus is Mai2PrismPlus (prismplus.py).
type PrismPlus struct{ *Prism }

// NewPrismPlus is Mai2PrismPlus.__init__.
func NewPrismPlus(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *PrismPlus {
	v := &PrismPlus{NewPrism(core, cfg, data, log)}
	v.Version = VerMaimaiDXPrismPlus
	v.SetSelf(v)
	return v
}

// HandleCmGetUserPreviewApiRequest is Mai2PrismPlus.handle_cm_get_user_preview_api_request.
func (v *PrismPlus) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return setCmVersion(v.Prism.HandleCmGetUserPreviewApiRequest(ctx, data), "1.55.00")
}

// HandleUpsertClientPlayTimeApiRequest is handle_upsert_client_play_time_api_request.
func (v *PrismPlus) HandleUpsertClientPlayTimeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "UpsertClientPlayTimeApi")
}

// HandleGetGameKaleidxScopeApiRequest is Mai2PrismPlus.handle_get_game_kaleidx_scope_api_request.
func (v *PrismPlus) HandleGetGameKaleidxScopeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return kaleidxGates(10, 13)
}

// rowAt is row[i] (positional access on a Row).
func rowAt(r *jsonx.Obj, i int) any {
	keys := r.Keys()
	if i >= len(keys) {
		raise("IndexError", "tuple index out of range")
	}
	return r.Get(keys[i])
}

// HandleGetUserKaleidxScopeApiRequest is Mai2PrismPlus.handle_get_user_kaleidx_scope_api_request.
// row[2] is gateId and row[5] isClear in mai2_score_kaleidxscope.
func (v *PrismPlus) HandleGetUserKaleidxScopeApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := uid(data)
	for gate := 1; gate < 11; gate++ {
		switch gate {
		case 1, 4, 6:
			v.kaleidxSongGate(ctx, userID, gate)
		case 2:
			v.kaleidxFrameGate(ctx, userID)
		case 5:
			playlogs := v.Data.Score.GetPlaylogs(ctx, userID, 0, 0)
			if playlogs == nil {
				raise("TypeError", "'NoneType' object is not iterable")
			}
			allowed := kaleidxCondition(5)
			found := false
			for _, p := range playlogs {
				if pyEq(p.Get("extBool2"), 1) && inInts(p.Get("musicId"), allowed) {
					found = true
				}
			}
			if found {
				v.Data.Score.PutUserKaleidxscope(ctx, userID, jsonx.O("gateId", 5, "isKeyFound", true))
			}
		case 7:
			played := v.Data.Score.GetUserKaleidxscopeList(ctx, userID)
			if played == nil {
				raise("TypeError", "'NoneType' object is not iterable")
			}
			all := true
			for i := 1; i < 7; i++ {
				ok := false
				for _, p := range played {
					if pyEq(rowAt(p, 2), i) && jsonx.Truthy(rowAt(p, 5)) {
						ok = true
						break
					}
				}
				if !ok {
					all = false
				}
			}
			if all {
				v.Data.Score.PutUserKaleidxscope(ctx, userID, jsonx.O("gateId", 7, "isKeyFound", true))
			}
		case 10:
			played := v.Data.Score.GetUserKaleidxscopeList(ctx, userID)
			if played == nil {
				raise("TypeError", "'NoneType' object is not iterable")
			}
			for _, p := range played {
				if pyEq(rowAt(p, 2), 9) && jsonx.Truthy(rowAt(p, 5)) {
					v.Data.Score.PutUserKaleidxscope(ctx, userID, jsonx.O("gateId", 10, "isGateFound", true, "isKeyFound", true))
				}
			}
		}
	}
	return v.kaleidxList(ctx, data)
}

// Circle is Mai2Circle (circle.py).
type Circle struct{ *PrismPlus }

// NewCircle is Mai2Circle.__init__.
func NewCircle(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *Circle {
	v := &Circle{NewPrismPlus(core, cfg, data, log)}
	v.Version = VerMaimaiDXCircle
	v.SetSelf(v)
	return v
}

// HandleCmGetUserPreviewApiRequest is Mai2Circle.handle_cm_get_user_preview_api_request.
func (v *Circle) HandleCmGetUserPreviewApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return setCmVersion(v.PrismPlus.HandleCmGetUserPreviewApiRequest(ctx, data), "1.60.00")
}

// jstNow is (datetime.now(timezone.utc) + timedelta(hours=9)).strftime(...).
func (v *Circle) jstNow() string {
	return jsonx.Strftime(time.Now().UTC().Add(9*time.Hour), v.DateTimeFormat)
}

// HandleGetGameFestaApiRequest is handle_get_game_festa_api_request.
func (v *Circle) HandleGetGameFestaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	need(data, "placeId")
	return jsonx.O(
		"gameFestaData", jsonx.O(
			"eventId", 0,
			"isRallyPeriod", false,
			"isCircleJoinNotAllowed", false,
			"jackingFestaSideId", 0,
			"festaSideDataList", []any{},
		),
		"gameResultFestaData", jsonx.O(
			"eventId", 0,
			"resultFestaSideDataList", []any{},
		),
	)
}

// HandleGetPlaceCircleDataApiRequest is handle_get_place_circle_data_api_request.
func (v *Circle) HandleGetPlaceCircleDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	need(data, "placeId")
	return jsonx.O("returnCode", 0, "circleId", 0, "aggrDate", v.jstNow())
}

// HandleGetUserCircleDataApiRequest is handle_get_user_circle_data_api_request.
func (v *Circle) HandleGetUserCircleDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	need(data, "userId")
	return jsonx.O(
		"circleId", 0,
		"circleName", "",
		"isPlace", false,
		"circleClass", 0,
		"lastLoginDate", "1970-01-01 00:00:00",
		"circlePointRankingList", []any{},
	)
}

// HandleGetUserCirclePointDataApiRequest is handle_get_user_circle_point_data_api_request.
func (v *Circle) HandleGetUserCirclePointDataApiRequest(ctx context.Context, data *jsonx.Obj) any {
	userID := need(data, "userId")
	need(data, "circleId")
	return jsonx.O("userId", userID, "aggrDate", v.jstNow(), "userCirclePointDataList", []any{})
}

// HandleGetUserCirclePointRankingApiRequest is handle_get_user_circle_point_ranking_api_request.
func (v *Circle) HandleGetUserCirclePointRankingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	need(data, "userId")
	need(data, "circleId")
	return jsonx.O(
		"circleId", 0,
		"circleName", "",
		"aggrDate", v.jstNow(),
		"lastMonthCircleRank", 0,
		"lastMonthPoint", 0,
	)
}

// HandleGetUserFestaApiRequest is handle_get_user_festa_api_request.
func (v *Circle) HandleGetUserFestaApiRequest(ctx context.Context, data *jsonx.Obj) any {
	need(data, "userId")
	return jsonx.O(
		"userFestaData", jsonx.O(
			"eventId", 0,
			"circleId", 0,
			"festaSideId", 0,
			"circleTotalFestaPoint", 0,
			"currentTotalFestaPoint", 0,
			"circleRankInFestaSide", 0,
			"circleRecordDate", v.jstNow(),
			"isDailyBonus", false,
			"participationRewardGet", false,
			"receivedRewardBorder", 0,
		),
		"userResultFestaData", jsonx.O(
			"eventId", 0,
			"circleId", 0,
			"circleName", "",
			"festaSideId", 0,
			"circleRankInFestaSide", 0,
			"receivedRewardBorder", 0,
			"circleTotalFestaPoint", 0,
			"resultRewardGet", false,
		),
	)
}

// HandleUpsertUserPlaceCircleRegistApiRequest is handle_upsert_user_place_circle_regist_api_request.
func (v *Circle) HandleUpsertUserPlaceCircleRegistApiRequest(ctx context.Context, data *jsonx.Obj) any {
	need(data, "userId")
	need(data, "circleId")
	return jsonx.O("returnCode", 0, "apiName", "UpsertUserPlaceCircleRegistApi")
}

// Finale is Mai2Finale (finale.py).
type Finale struct{ *Base }

// NewFinale is Mai2Finale.__init__.
func NewFinale(core *config.Core, cfg *Config, data *Data, log *logging.Logger) *Finale {
	v := &Finale{NewBase(core, cfg, data, log)}
	v.Version = VerMaimaiFinale
	v.CanDeliver = true
	v.CanUsbdl = true
	v.SetSelf(v)
	return v
}
