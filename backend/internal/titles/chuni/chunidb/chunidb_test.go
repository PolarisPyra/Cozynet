package chunidb

import (
	"context"
	"encoding/json"
	"os"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// Run with
// DIANA_TEST_PG="host=127.0.0.1 port=55432 user=postgres dbname=diana_t_chunidb sslmode=disable"
// against a migrated scratch database (the tests truncate the chuni static tables).
func testData(t *testing.T) (*Data, context.Context) {
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	ctx := context.Background()
	d, err := db.OpenDSN(ctx, dsn, logging.New("", "", "chunidb", logging.Warn))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.MigrateUp(ctx, 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	return New(store.New(d, nil)), ctx
}

func newUser(t *testing.T, d *Data, ctx context.Context, name string) int64 {
	t.Helper()
	d.DB.Run(ctx, `DELETE FROM aime_user WHERE username = $1`, name)
	uid, ok := d.DB.Insert(ctx, "aime_user", jsonx.O("username", name))
	if !ok || uid == 0 {
		t.Fatalf("create user %s: %v %v", name, uid, ok)
	}
	t.Cleanup(func() { d.DB.Run(ctx, `DELETE FROM aime_user WHERE id = $1`, uid) })
	return uid
}

func truncate(t *testing.T, d *Data, ctx context.Context, tables ...string) {
	t.Helper()
	for _, tb := range tables {
		if !d.DB.Run(ctx, "TRUNCATE "+db.Q(tb)+" RESTART IDENTITY CASCADE") {
			t.Fatalf("truncate %s", tb)
		}
	}
}

func TestFixBools(t *testing.T) {
	o := jsonx.O("a", "True", "b", "false", "userName", "true", "teamName", "FALSE", "c", "x", "d", 1)
	FixBools(o)
	if o.Get("a") != true || o.Get("b") != false || o.Get("userName") != "true" || o.Get("teamName") != "FALSE" || o.Get("c") != "x" {
		t.Fatalf("FixBools: %s", jsonx.Dumps(o))
	}
}

func TestProfile(t *testing.T) {
	d, ctx := testData(t)
	uid := newUser(t, d, ctx, "chunidb_profile")
	p := d.Profile

	data := jsonx.O("userName", "true", "accessCode", "00000000000000000000", "isMaimai", "true",
		"playCount", json.Number("3"), "stageId", 1, "level", "5", "ext1", 11)
	id1, ok := p.PutProfileData(ctx, uid, 1, data)
	if !ok || id1 == 0 {
		t.Fatalf("PutProfileData: %v %v", id1, ok)
	}
	if data.Has("accessCode") || data.Get("user") != uid || data.Get("isMaimai") != true || data.Get("userName") != "true" {
		t.Fatalf("PutProfileData did not mutate the dict like Python: %s", jsonx.Dumps(data))
	}
	if _, ok := p.PutProfileData(ctx, uid, 2, jsonx.O("userName", "v2", "stageId", 1, "playCount", 4)); !ok {
		t.Fatal("PutProfileData v2")
	}
	// Upsert on (user, version).
	id1b, ok := p.PutProfileData(ctx, uid, 1, jsonx.O("userName", "v1b", "stageId", 1, "playCount", 7))
	if !ok || id1b != id1 {
		t.Fatalf("upsert id %d, want %d", id1b, id1)
	}

	if r := p.GetProfileData(ctx, uid, 1); r == nil || r.Str("userName") != "v1b" || r.Int("playCount") != 7 || r.Get("isMaimai") != true {
		t.Fatalf("GetProfileData v1: %s", jsonx.Dumps(r))
	}
	if r := p.GetProfileData(ctx, uid, 9); r == nil || r.Int("version") != 2 {
		t.Fatalf("GetProfileData v9: %s", jsonx.Dumps(r))
	}
	if r := p.GetProfileData(ctx, uid, 0); r != nil {
		t.Fatalf("GetProfileData v0 should be None: %s", jsonx.Dumps(r))
	}
	if vs := p.GetAllProfileVersions(ctx, uid); len(vs) != 2 || vs[0] != 2 || vs[1] != 1 {
		t.Fatalf("GetAllProfileVersions: %v", vs)
	}
	if !p.UpdateName(ctx, uid, "renamed") || p.GetRival(ctx, uid).Str("userName") != "renamed" {
		t.Fatal("UpdateName")
	}

	// Preview: profile + option, clashing option columns renamed <name>_1.
	if r := p.GetProfilePreview(ctx, uid, 2); r != nil {
		t.Fatalf("preview without option should be None: %s", jsonx.Dumps(r))
	}
	oid, ok := p.PutProfileOption(ctx, uid, jsonx.O("speed", 3, "ext1", 22))
	if !ok {
		t.Fatal("PutProfileOption")
	}
	prev := p.GetProfilePreview(ctx, uid, 2)
	if prev == nil || prev.Int("version") != 2 || prev.Int("speed") != 3 || prev.Int("ext1_1") != 22 ||
		prev.Int("id_1") != oid || prev.Int("user_1") != uid || prev.Int("user") != uid {
		t.Fatalf("GetProfilePreview: %s", jsonx.Dumps(prev))
	}
	if r := p.GetProfileOption(ctx, uid); r == nil || r.Int("speed") != 3 {
		t.Fatal("GetProfileOption")
	}

	// Activity: game "id" becomes activityId.
	act := jsonx.O("kind", 3, "id", 100, "sortNumber", 1, "param1", 5)
	if _, ok := p.PutProfileActivity(ctx, uid, act); !ok || act.Has("id") || act.Int("activityId") != 100 {
		t.Fatalf("PutProfileActivity: %s", jsonx.Dumps(act))
	}
	p.PutProfileActivity(ctx, uid, jsonx.O("kind", 3, "id", 101, "sortNumber", 2))
	p.PutProfileActivity(ctx, uid, jsonx.O("kind", 3, "id", 100, "sortNumber", 0, "param1", 6))
	if _, ok := p.PutProfileActivity(ctx, uid, jsonx.O("kind", 3)); ok {
		t.Fatal("PutProfileActivity without id should fail")
	}
	acts := p.GetProfileActivity(ctx, uid, 3, nil)
	if len(acts) != 2 || acts[0].Int("activityId") != 101 || acts[1].Int("param1") != 6 {
		t.Fatalf("GetProfileActivity: %s", jsonx.Dumps(acts))
	}
	if acts := p.GetProfileActivity(ctx, uid, 3, Ptr(int64(1))); len(acts) != 1 {
		t.Fatalf("GetProfileActivity limit: %d", len(acts))
	}

	// Rating: index = position; a re-put overwrites every column.
	rl := []*jsonx.Obj{
		jsonx.O("musicId", 1, "difficultId", 3, "romVersionCode", 1, "score", 1009000),
		jsonx.O("musicId", 2, "difficultId", 2, "romVersionCode", 1, "score", 1000000),
	}
	if _, ok := p.PutProfileRating(ctx, uid, 2, "userRatingBaseList", rl); !ok {
		t.Fatal("PutProfileRating")
	}
	if _, ok := p.PutProfileRating(ctx, uid, 2, "userRatingBaseList", []*jsonx.Obj{jsonx.O("musicId", 5, "difficultId", 3)}); !ok {
		t.Fatal("PutProfileRating 2")
	}
	if _, ok := p.PutProfileRating(ctx, uid, 2, "x", nil); ok {
		t.Fatal("PutProfileRating empty should be None")
	}
	rr := p.GetProfileRating(ctx, uid, 2)
	if len(rr) != 2 {
		t.Fatalf("GetProfileRating: %s", jsonx.Dumps(rr))
	}
	for _, r := range rr {
		if r.Int("index") == 0 && (r.Int("musicId") != 5 || r.Get("score") != nil) {
			t.Fatalf("rating overwrite: %s", jsonx.Dumps(r))
		}
	}

	// Best 30 average joins static music levels.
	truncate(t, d, ctx, "chuni_static_music")
	d.Static.PutMusic(ctx, 2, 5, 3, "s5", nil, 13.5, nil, nil, nil, nil)
	d.Static.PutMusic(ctx, 2, 2, 2, "s2", nil, 10.0, nil, nil, nil, nil)
	if v, ok := p.GetBest30Average(ctx, uid, 7); ok || v != 0 {
		t.Fatalf("GetBest30Average without rows: %v %v", v, ok)
	}
	// row 0: music 5 score NULL -> ELSE 0; row 1: music 2, 1000000 -> 1000+100 = 1100. avg 550.
	if v, ok := p.GetBest30Average(ctx, uid, 2); !ok || v != 550 {
		t.Fatalf("GetBest30Average: %v %v", v, ok)
	}

	// Net battle requires all five fields.
	if _, ok := p.PutNetBattle(ctx, uid, jsonx.O("isRankUpChallengeFailed", false)); ok {
		t.Fatal("PutNetBattle missing keys should fail")
	}
	nb := jsonx.O("isRankUpChallengeFailed", "false", "highestBattleRankId", 1, "battleIconId", 2, "battleIconNum", 3, "avatarEffectPoint", 4)
	if _, ok := p.PutNetBattle(ctx, uid, nb); !ok {
		t.Fatal("PutNetBattle")
	}
	nb.Set("battleIconNum", 9)
	p.PutNetBattle(ctx, uid, nb)
	if r := p.GetNetBattle(ctx, uid); r == nil || r.Int("battleIconNum") != 9 {
		t.Fatalf("GetNetBattle: %s", jsonx.Dumps(r))
	}

	// Recent rating JSON.
	p.PutProfileRecentRating(ctx, uid, []*jsonx.Obj{jsonx.O("musicId", "1")})
	p.PutProfileRecentRating(ctx, uid, []*jsonx.Obj{jsonx.O("musicId", "2"), jsonx.O("musicId", "3")})
	if r := p.GetProfileRecentRating(ctx, uid); r == nil || len(r.List("recentRating")) != 2 {
		t.Fatalf("recent rating: %s", jsonx.Dumps(r))
	}

	// Charge / emoney / overpower / unlock challenge / linked verse.
	p.PutProfileCharge(ctx, uid, jsonx.O("chargeId", 1, "stock", 1))
	p.PutProfileCharge(ctx, uid, jsonx.O("chargeId", 1, "stock", 2))
	if r := p.GetProfileCharge(ctx, uid); len(r) != 1 || r[0].Int("stock") != 2 {
		t.Fatalf("charge: %s", jsonx.Dumps(r))
	}
	p.PutProfileOverpower(ctx, uid, jsonx.O("genreId", 1, "difficulty", 2, "rate", 3))
	if r := p.GetProfileOverpower(ctx, uid); len(r) != 1 {
		t.Fatalf("overpower: %s", jsonx.Dumps(r))
	}
	uc := jsonx.O("unlockChallengeId", 4, "status", 1)
	p.PutUnlockChallenge(ctx, uid, uc)
	if uc.Has("user") {
		t.Fatal("PutUnlockChallenge must not modify its dict")
	}
	if r := p.GetUnlockChallenge(ctx, uid); len(r) != 1 {
		t.Fatalf("unlock challenge: %s", jsonx.Dumps(r))
	}
	if p.AddProfileRegion(ctx, uid, 1); p.GetProfileRegions(ctx, uid) != nil {
		t.Fatal("regions are a no-op")
	}

	// Teams: rank by teamPoint desc.
	d.DB.Run(ctx, `DELETE FROM chuni_profile_team WHERE "id" IN (900001, 900002)`)
	d.DB.Insert(ctx, "chuni_profile_team", jsonx.O("id", 900001, "teamName", "a", "teamPoint", 2000000010))
	d.DB.Insert(ctx, "chuni_profile_team", jsonx.O("id", 900002, "teamName", "b", "teamPoint", 2000000030))
	if p.GetTeamRank(ctx, 900001) != 2 || p.GetTeamRank(ctx, 900002) != 1 || p.GetTeamRank(ctx, 900003) != 0 {
		t.Fatal("GetTeamRank")
	}
	if p.GetTeamById(ctx, 900002).Str("teamName") != "b" {
		t.Fatal("GetTeamById")
	}
	if p.UpdateTeam(ctx, 900001, jsonx.O("teamName", "zzz"), "1", 5) || p.GetTeamById(ctx, 900001).Str("teamName") != "a" {
		t.Fatal("UpdateTeam must not write")
	}
	if ov := p.GetOverview(ctx); ov == nil || ov.Int("total_play_count") < 11 {
		t.Fatalf("GetOverview: %s", jsonx.Dumps(ov))
	}
}

func TestScore(t *testing.T) {
	d, ctx := testData(t)
	uid := newUser(t, d, ctx, "chunidb_score")
	s := d.Score

	for _, x := range [][3]int64{{1, 0, 900000}, {1, 1, 950000}, {2, 0, 800000}, {3, 3, 1000000}} {
		sd := jsonx.O("musicId", x[0], "level", x[1], "scoreMax", x[2], "isFullCombo", "False")
		if _, ok := s.PutScore(ctx, uid, sd); !ok {
			t.Fatal("PutScore")
		}
	}
	s.PutScore(ctx, uid, jsonx.O("musicId", 1, "level", 0, "scoreMax", 990000))

	all := s.GetScores(ctx, uid, nil, nil, nil)
	if len(all) != 4 || all[0].Int("scoreMax") != 990000 || all[1].Int("level") != 1 || all[3].Int("musicId") != 3 || all[0].Get("isFullCombo") != false {
		t.Fatalf("GetScores: %s", jsonx.Dumps(all))
	}
	if r := s.GetScores(ctx, uid, []int64{0}, nil, nil); len(r) != 2 {
		t.Fatalf("GetScores levels: %d", len(r))
	}
	if r := s.GetScores(ctx, uid, []int64{}, nil, nil); r == nil || len(r) != 0 {
		t.Fatalf("GetScores empty levels: %v", r)
	}
	if r := s.GetScores(ctx, uid, nil, Ptr(int64(1)), nil); len(r) != 2 || r[0].Int("musicId") != 1 {
		t.Fatalf("GetScores limit: %s", jsonx.Dumps(r))
	}
	if r := s.GetScores(ctx, uid, nil, Ptr(int64(2)), Ptr(int64(1))); len(r) != 2 || r[0].Int("musicId") != 2 || r[1].Int("musicId") != 3 {
		t.Fatalf("GetScores limit/offset: %s", jsonx.Dumps(r))
	}

	s.PutCourse(ctx, uid, jsonx.O("courseId", 5, "scoreMax", 1))
	s.PutCourse(ctx, uid, jsonx.O("courseId", 5, "scoreMax", 2))
	s.PutCourse(ctx, uid, jsonx.O("courseId", 6, "scoreMax", 3))
	if r := s.GetCourses(ctx, uid, nil, nil); len(r) != 2 {
		t.Fatalf("GetCourses: %d", len(r))
	}
	if r := s.GetCourses(ctx, uid, Ptr(int64(1)), Ptr(int64(1))); len(r) != 1 || r[0].Int("courseId") != 6 {
		t.Fatalf("GetCourses page: %s", jsonx.Dumps(r))
	}

	pl := jsonx.O("musicId", 7, "level", 3, "isNewRecord", "true")
	if _, ok := s.PutPlaylog(ctx, uid, pl, 5); !ok || pl.Str("romVersion") != "1.25.0" {
		t.Fatalf("PutPlaylog: %s", jsonx.Dumps(pl))
	}
	s.PutPlaylog(ctx, uid, jsonx.O("musicId", 7, "level", 2), 5)
	s.PutPlaylog(ctx, uid, jsonx.O("musicId", 8, "level", 4), 5)
	s.PutPlaylog(ctx, uid, jsonx.O("musicId", 9, "level", 1, "romVersion", "2.20.00"), 15)
	if n, ok := s.GetUserPlaylogsCount(ctx, uid); !ok || n != 4 {
		t.Fatalf("GetUserPlaylogsCount: %d %v", n, ok)
	}
	if r := s.GetPlaylogsLimited(ctx, uid, 1, 3); len(r) != 1 || r[0].Int("musicId") != 7 || r[0].Int("level") != 3 {
		t.Fatalf("GetPlaylogsLimited: %s", jsonx.Dumps(r))
	}
	if len(s.GetPlaylogs(ctx, uid)) != 4 {
		t.Fatal("GetPlaylogs")
	}
	rk := s.GetRankings(ctx, 5)
	found := false
	for _, r := range rk {
		if r.Int("id") == 8 {
			t.Fatal("WORLD'S END plays must not be ranked")
		}
		if r.Int("id") == 7 && r.Int("point") >= 2 {
			found = true
		}
	}
	if !found {
		t.Fatalf("GetRankings: %s", jsonx.Dumps(rk))
	}
}

func TestItem(t *testing.T) {
	d, ctx := testData(t)
	uid := newUser(t, d, ctx, "chunidb_item")
	it := d.Item

	it.PutItem(ctx, uid, jsonx.O("itemId", 1, "itemKind", 5, "stock", 1, "isValid", "true"))
	it.PutItem(ctx, uid, jsonx.O("itemId", 1, "itemKind", 5, "stock", 3, "isValid", "true"))
	it.PutItem(ctx, uid, jsonx.O("itemId", 1, "itemKind", 6, "stock", 1, "isValid", "false"))
	if r := it.GetItems(ctx, uid, nil, nil, nil); len(r) != 2 {
		t.Fatalf("GetItems: %d", len(r))
	}
	if r := it.GetItems(ctx, uid, Ptr(int64(5)), nil, nil); len(r) != 1 || r[0].Int("stock") != 3 || r[0].Get("isValid") != true {
		t.Fatalf("GetItems kind: %s", jsonx.Dumps(r))
	}
	if r := it.GetItems(ctx, uid, nil, Ptr(int64(1)), Ptr(int64(1))); len(r) != 1 || r[0].Int("itemKind") != 6 {
		t.Fatalf("GetItems page: %s", jsonx.Dumps(r))
	}

	it.PutCharacter(ctx, uid, jsonx.O("characterId", 10, "level", 1))
	it.PutCharacter(ctx, uid, jsonx.O("characterId", 10, "level", 2))
	if r := it.GetCharacter(ctx, uid, 10); r == nil || r.Int("level") != 2 {
		t.Fatal("character upsert")
	}

	it.PutFavoriteMusic(ctx, uid, 3, 100)
	it.PutFavoriteMusic(ctx, uid, 3, 100)
	it.PutFavoriteMusic(ctx, uid, 3, 101)
	if r := it.GetAllFavorites(ctx, uid, 3, 1, nil, nil); len(r) != 2 {
		t.Fatalf("favorites: %d", len(r))
	}
	it.DeleteFavoriteMusic(ctx, uid, 3, 100)
	if r := it.GetAllFavorites(ctx, uid, 3, 1, nil, nil); len(r) != 1 {
		t.Fatalf("favorites after delete: %d", len(r))
	}

	it.PutMapArea(ctx, uid, jsonx.O("mapAreaId", 1, "rate", 1))
	it.PutMapArea(ctx, uid, jsonx.O("mapAreaId", 2, "rate", 1))
	if r := it.GetMapAreas(ctx, uid, []int64{2, 3}); len(r) != 1 {
		t.Fatalf("GetMapAreas: %d", len(r))
	}
	if r := it.GetMapAreas(ctx, uid, nil); r == nil || len(r) != 0 {
		t.Fatal("GetMapAreas empty")
	}

	// Matching: JSON list, update keeps isFull/user.
	truncate(t, d, ctx, "chuni_item_matching")
	list := []any{jsonx.O("userId", "1"), jsonx.O("userId", "2")}
	if _, ok := it.PutMatching(ctx, 3, 1, list, &uid, 60, false); !ok {
		t.Fatal("PutMatching")
	}
	it.PutMatching(ctx, 3, 1, list[:1], &uid, 30, true)
	it.PutMatching(ctx, 3, 2, list, &uid, 60, true)
	m := it.GetMatching(ctx, 3, 1)
	if m == nil || m.Int("restMSec") != 30 || m.Get("isFull") != false || m.Int("user") != uid || len(m.List("matchingMemberInfoList")) != 1 {
		t.Fatalf("GetMatching: %s", jsonx.Dumps(m))
	}
	if r := it.GetOldestFreeMatching(ctx, 3); r == nil || r.Int("roomId") != 1 {
		t.Fatal("GetOldestFreeMatching")
	}
	if r := it.GetNewestMatching(ctx, 3); r == nil || r.Int("roomId") != 2 {
		t.Fatal("GetNewestMatching")
	}
	it.DeleteMatching(ctx, 3, 1)
	if r := it.GetAllMatchings(ctx, 3); len(r) != 1 {
		t.Fatal("DeleteMatching")
	}

	// Login bonus kwargs.
	it.PutLoginBonus(ctx, uid, 3, 7, jsonx.O("bonusCount", 1))
	it.PutLoginBonus(ctx, uid, 3, 7, jsonx.O("bonusCount", 2, "isFinished", false))
	if r := it.GetLoginBonus(ctx, uid, 3, 7); r == nil || r.Int("bonusCount") != 2 {
		t.Fatalf("GetLoginBonus: %s", jsonx.Dumps(r))
	}
	if r := it.GetAllLoginBonus(ctx, uid, 3, false); len(r) != 1 {
		t.Fatal("GetAllLoginBonus")
	}

	// Mates with defaults.
	if _, ok := it.PutMate(ctx, uid, 20, jsonx.O("playCount", "3")); ok {
		t.Fatal("PutMate without mateId should fail")
	}
	it.PutMate(ctx, uid, 20, jsonx.O("mateId", "4", "playCount", "3"))
	it.PutMate(ctx, uid, 20, jsonx.O("mateId", 4, "playCount", 5, "isValid", 0))
	mates := it.GetAllMates(ctx, uid)
	if len(mates) != 1 || mates[0].Int("playCount") != 5 || mates[0].Int("friendshipLevel") != 1 || mates[0].Get("isValid") != false {
		t.Fatalf("mates: %s", jsonx.Dumps(mates))
	}

	// Cmissions.
	it.PutCmission(ctx, uid, jsonx.O("missionId", 1, "point", 10))
	it.PutCmission(ctx, uid, jsonx.O("missionId", 2, "point", 20))
	pd := jsonx.O("order", 2, "stage", 1, "progress", 5)
	it.PutCmissionProgress(ctx, uid, 1, pd)
	it.PutCmissionProgress(ctx, uid, 1, jsonx.O("order", 1, "stage", 1, "progress", 6))
	if pd.Int("missionId") != 1 || pd.Int("user") != uid {
		t.Fatal("PutCmissionProgress must mutate")
	}
	if r := it.GetCmissionProgress(ctx, uid, 1); len(r) != 2 || r[0].Int("order") != 1 {
		t.Fatalf("GetCmissionProgress: %s", jsonx.Dumps(r))
	}
	cp := it.GetCmissionsAndProgress(ctx, uid)
	if len(cp) != 3 || cp[0].Int("order") != 1 || cp[2].Int("missionId") != 2 || cp[2].Get("order") != nil || cp[2].Int("point") != 20 {
		t.Fatalf("GetCmissionsAndProgress: %s", jsonx.Dumps(cp))
	}

	// Gacha / print state.
	it.PutUserGacha(ctx, uid, 5, jsonx.O("totalGachaCnt", 1))
	it.PutUserGacha(ctx, uid, 5, jsonx.O("totalGachaCnt", 2))
	if r := it.GetUserGachas(ctx, uid); len(r) != 1 || r[0].Int("totalGachaCnt") != 2 {
		t.Fatalf("user gacha: %s", jsonx.Dumps(r))
	}
	it.PutUserPrintState(ctx, uid, jsonx.O("gachaId", 5, "hasCompleted", false, "cardId", 1))
	if r := it.GetUserPrintStatesByGacha(ctx, uid, 5, false); len(r) != 1 {
		t.Fatal("print states")
	}
	if r := it.GetUserPrintStates(ctx, uid, true, nil, nil); len(r) != 0 {
		t.Fatal("print states completed")
	}
}

func TestStatic(t *testing.T) {
	d, ctx := testData(t)
	st := d.Static
	truncate(t, d, ctx, "chuni_static_music", "chuni_static_events", "chuni_static_opts", "chuni_static_cards",
		"chuni_static_gacha_cards", "chuni_static_gachas", "chuni_static_login_bonus", "chuni_static_login_bonus_preset", "chuni_static_charge")

	// Music and the opt COALESCE rule (opt references chuni_static_opts).
	optA, _ := st.PutOpt(ctx, 10, "A005", 5)
	optB, _ := st.PutOpt(ctx, 10, "A007", 7)
	genre := "POPS"
	st.PutMusic(ctx, 10, 100, 0, "a", nil, 3, &genre, nil, nil, nil)
	st.PutMusic(ctx, 10, 100, 0, "a2", nil, 3.5, &genre, nil, nil, &optA)
	st.PutMusic(ctx, 10, 100, 0, "a3", nil, 3.5, &genre, nil, nil, &optB)
	r := st.GetMusicChart(ctx, 10, 100, 0)
	if r == nil || r.Str("title") != "a3" || r.Int("opt") != optA || r.Float("level") != 3.5 {
		t.Fatalf("PutMusic coalesce: %s", jsonx.Dumps(r))
	}
	st.PutMusic(ctx, 10, 100, 3, "a", nil, 13.7, nil, nil, nil, nil)
	st.PutMusic(ctx, 12, 100, 4, "a", nil, 14, nil, nil, nil, nil)
	st.PutMusic(ctx, 12, 101, 4, "u0", nil, 0, nil, nil, nil, nil)
	st.PutMusic(ctx, 12, 8000, 5, "we", nil, 0, nil, nil, Ptr("招"), nil)
	if r := st.GetSong(ctx, st.GetMusicChart(ctx, 12, 8000, 5).Int("id")); r == nil || r.Str("worldsEndTag") != "招" {
		t.Fatal("GetSong")
	}
	if n := len(st.GetMusic(ctx, 12, nil, nil, false, nil, nil)); n != 5 {
		t.Fatalf("GetMusic all: %d", n)
	}
	if r := st.GetMusic(ctx, 10, nil, nil, false, Ptr(false), nil); r != nil {
		t.Fatal("GetMusic ultima before NEW should be None")
	}
	if r := st.GetMusic(ctx, 12, nil, nil, false, Ptr(true), nil); len(r) != 1 || r[0].Str("title") != "a" {
		t.Fatalf("GetMusic ultima: %s", jsonx.Dumps(r))
	}
	if r := st.GetMusic(ctx, 12, nil, nil, false, Ptr(false), nil); len(r) != 0 {
		t.Fatalf("GetMusic non-ultima from NEW: %s", jsonx.Dumps(r))
	}
	if r := st.GetMusic(ctx, 12, nil, nil, false, nil, Ptr(true)); len(r) != 1 {
		t.Fatal("GetMusic worlds end")
	}
	if r := st.GetMusic(ctx, 12, nil, nil, true, nil, Ptr(false)); len(r) != 2 {
		t.Fatalf("GetMusic unique: %s", jsonx.Dumps(r))
	}
	if r := st.GetMusic(ctx, 12, Ptr(int64(1)), Ptr(int64(1)), true, nil, nil); len(r) != 1 || r[0].Int("songId") != 101 {
		t.Fatalf("GetMusic unique page: %s", jsonx.Dumps(r))
	}

	// Options.
	o1, ok := st.PutOpt(ctx, 12, "A001", 1)
	o2, ok2 := st.PutOpt(ctx, 12, "A001", 3)
	if !ok || !ok2 || o1 != o2 {
		t.Fatalf("PutOpt: %d %d", o1, o2)
	}
	if r := st.GetOptByVersionFolder(ctx, 12, "A001"); r == nil || r.Int("sequence") != 3 {
		t.Fatal("GetOptByVersionFolder")
	}

	// Events.
	st.PutEvent(ctx, 12, 1, 1, "old ann", &optA)
	st.PutEvent(ctx, 12, 2, 1, "new ann", &o1)
	st.PutEvent(ctx, 12, 3, 2, "other", &optA)
	if len(st.GetEnabledEvents(ctx, 12)) != 3 {
		t.Fatal("events enabled by default")
	}
	if !st.DisableOldAnnouncementEvents(ctx, 12, o1) {
		t.Fatal("DisableOldAnnouncementEvents")
	}
	if ev := st.GetEnabledEvents(ctx, 12); len(ev) != 2 {
		t.Fatalf("after disable: %s", jsonx.Dumps(ev))
	}
	if st.UpdateEvent(ctx, 12, 3, false) != nil || st.GetEvent(ctx, 12, 3).Get("enabled") != false {
		t.Fatal("UpdateEvent applies the update and returns None")
	}
	if len(st.GetEvents(ctx, 12)) != 3 {
		t.Fatal("GetEvents")
	}

	// Charges.
	st.PutCharge(ctx, 12, 2060, "ticket", 0, 1, true, nil)
	if r := st.GetCharges(ctx, 12); len(r) != 1 || r[0].Get("sellingAppeal") != true {
		t.Fatal("charges")
	}

	// Login bonus.
	st.PutLoginBonusPreset(ctx, 12, 1, "p", true, nil)
	st.PutLoginBonusPreset(ctx, 12, 1, "p2", true, &optB)
	if r := st.GetLoginBonusPresets(ctx, 12, true); len(r) != 1 || r[0].Str("presetName") != "p2" || r[0].Int("opt") != optB {
		t.Fatalf("presets: %s", jsonx.Dumps(r))
	}
	st.PutLoginBonus(ctx, 12, 1, 1, "d1", 10, "item", 1, 1, 0, nil)
	st.PutLoginBonus(ctx, 12, 1, 2, "d5", 11, "item", 1, 5, 0, nil)
	if r := st.GetLoginBonus(ctx, 12, 1); len(r) != 2 || r[0].Int("needLoginDayCount") != 5 {
		t.Fatal("GetLoginBonus order")
	}
	if r := st.GetLoginBonusByRequiredDays(ctx, 12, 1, 1); r == nil || r.Str("presentName") != "item" {
		t.Fatal("GetLoginBonusByRequiredDays")
	}

	// Gachas and cards.
	st.PutGacha(ctx, 10, 1, "g1", jsonx.O("kind", 0))
	st.PutGacha(ctx, 12, 2, "g2", nil)
	if r := st.GetGachas(ctx, 11); len(r) != 1 {
		t.Fatal("GetGachas")
	}
	if r := st.GetGacha(ctx, 12, 2); r == nil || r.Str("gachaName") != "g2" {
		t.Fatal("GetGacha")
	}
	if _, ok := st.PutCard(ctx, 12, 50, nil); ok {
		t.Fatal("PutCard without data should fail")
	}
	card := jsonx.O("charaName", "c", "charaId", 77, "presentName", "p", "rarity", 1, "labelType", 0, "difType", 0,
		"miss", 0, "combo", 0, "chain", 0, "skillName", "s")
	if _, ok := st.PutCard(ctx, 12, 50, card); !ok {
		t.Fatal("PutCard")
	}
	if r := st.GetCard(ctx, 13, 50); r == nil || r.Int("charaId") != 77 {
		t.Fatal("GetCard")
	}
	st.PutGachaCard(ctx, 2, 50, jsonx.O("rarity", 3, "weight", 1, "isPickup", true))
	if r := st.GetGachaCardByCharacter(ctx, 2, 77); r == nil || r.Int("cardId") != 50 {
		t.Fatal("GetGachaCardByCharacter")
	}
	if r := st.GetGachaCards(ctx, 2); len(r) != 1 {
		t.Fatal("GetGachaCards")
	}
}

func TestClientAndCozynet(t *testing.T) {
	d, ctx := testData(t)
	uid := newUser(t, d, ctx, "chunidb_cozy")
	truncate(t, d, ctx, "chuni_client_setting", "cozynet_static_chuni_ticket", "cozynet_static_chuni_character")

	set := jsonx.O("placeId", 1, "clientId", "A69E01A8888", "placeName", "p", "regionId", 1, "regionName", "r",
		"allNetId", 1, "bordId", "b", "romVersion", "2.00.00", "dataVersion", "2.00.00", "dumpFileNum", 0)
	id1, ok := d.Client.PutSetting(ctx, set)
	set.Set("placeName", "q")
	id2, _ := d.Client.PutSetting(ctx, set)
	if !ok || id1 != id2 {
		t.Fatalf("PutSetting ids %d %d", id1, id2)
	}
	if r := d.Client.GetSetting(ctx, 1, "A69E01A8888"); r == nil || r.Str("placeName") != "q" {
		t.Fatal("GetSetting")
	}

	z := d.Cozynet
	optA, _ := d.Static.PutOpt(ctx, 12, "A904", 4)
	optB, _ := d.Static.PutOpt(ctx, 12, "A909", 9)
	z.PutTicket(ctx, 12, 1, "t1", 1, 0, 0, "x", "t1.webp", nil)
	z.PutTicket(ctx, 12, 2, "t2", 2, 0, 5, "x", "t2.webp", &optA)
	z.PutTicket(ctx, 12, 2, "t2b", 2, 0, 5, "x", "t2.webp", &optB)
	if r := z.GetTicket(ctx, 12, nil, nil); len(r) != 2 {
		t.Fatal("GetTicket")
	}
	if r := z.GetTicket(ctx, 12, nil, Ptr(true)); len(r) != 1 || r[0].Str("name") != "t2b" || r[0].Int("opt") != optA {
		t.Fatalf("GetTicket stocked: %s", jsonx.Dumps(r))
	}
	if r := z.GetTicket(ctx, 12, []int64{1}, Ptr(false)); len(r) != 1 {
		t.Fatal("GetTicket type")
	}
	if r := z.GetTicket(ctx, 12, []int64{}, nil); len(r) != 0 {
		t.Fatal("GetTicket empty type list")
	}
	if _, ok := z.PutCharacter(ctx, 12, 1, "c", "C", 1, nil, Ptr("ill"), "c.webp", nil); !ok {
		t.Fatal("PutCharacter")
	}
	if _, ok := z.PutStage(ctx, 18, 1, "s", nil, nil); !ok {
		t.Fatal("PutStage")
	}
	if _, ok := z.PutSkill(ctx, 18, 1, "s", nil, 1, "cat", nil); !ok {
		t.Fatal("PutSkill")
	}
	if _, ok := z.PutTrophy(ctx, 18, 1, "t", "e", 1, nil, nil); !ok {
		t.Fatal("PutTrophy")
	}
	if _, ok := z.PutNameplate(ctx, 18, 1, "n", "N", "e", "n.webp", nil); !ok {
		t.Fatal("PutNameplate")
	}
	if _, ok := z.PutSystemVoice(ctx, 18, 1, "v", "e", "v.webp", nil); !ok {
		t.Fatal("PutSystemVoice")
	}
	if _, ok := z.PutMapIcon(ctx, 18, 1, "m", "M", "e", "m.webp", nil); !ok {
		t.Fatal("PutMapIcon")
	}

	if z.GetOption(ctx, uid, "k") != nil {
		t.Fatal("GetOption missing")
	}
	d.DB.Insert(ctx, "cozynet_user_option", jsonx.O("user", uid, "key", "k", "value", "v"))
	d.DB.Insert(ctx, "cozynet_user_option", jsonx.O("user", uid, "key", "n", "value", nil))
	if v := z.GetOption(ctx, uid, "k"); v == nil || *v != "v" {
		t.Fatal("GetOption")
	}
	if z.GetOption(ctx, uid, "n") != nil {
		t.Fatal("GetOption NULL")
	}
	if r := z.GetRecommendations(ctx, uid, "SDHD"); r == nil || len(r) != 0 {
		t.Fatal("GetRecommendations")
	}

	z.PutWebPermission(ctx, uid, Ptr("u"), 1)
	z.PutWebPermission(ctx, uid, nil, 2)
	if r := z.GetWebPermission(ctx, uid); r == nil || r.Get("username") != nil || r.Int("status") != 2 {
		t.Fatalf("web permission: %s", jsonx.Dumps(r))
	}
	if len(z.GetAllWebPermissions(ctx)) < 1 {
		t.Fatal("GetAllWebPermissions")
	}
}
