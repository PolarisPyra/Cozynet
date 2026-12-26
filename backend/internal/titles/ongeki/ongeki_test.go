package ongeki

import (
	"bytes"
	"compress/zlib"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/hex"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// Test crypto material. The expected endpoint hashes below were computed with
// the venv Python:
//
//	hashlib.pbkdf2_hmac("sha1", b"GameLoginApi", bytes.fromhex(testSalt), 64, 16).hex()
//
// which is identical to the PBKDF2(..., 128, count=64, SHA1).hex()[:32] that
// index.py uses.
const (
	testKey  = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"
	testIV   = "0f0e0d0c0b0a09080706050403020100"
	testSalt = "a1b2c3d4e5f60718293a4b5c6d7e8f90"

	hashGameLogin   = "764a1743c493034fb07fdb8380511374"
	hashUserPreview = "ed0bcb70da360961b85871becaead7d7"
	hashExtraM      = "369575c1a69ce2bc6c056239d97aed8f"
	hashEmpty       = "fb73fa82961ec0bbe355d920eccf6819"
)

func newTestServlet(t *testing.T, yaml string, data *Data) (*OngekiServlet, http.Handler) {
	t.Helper()
	dir := t.TempDir()
	if yaml != "" {
		if err := os.WriteFile(filepath.Join(dir, ConfigName), []byte(yaml), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	core := config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{"hostname": "example.test", "port": 8080, "log_dir": dir},
	}))
	if data == nil {
		data = NewData(&store.Data{})
	}
	s, err := NewOngekiServlet(core, dir, data)
	if err != nil {
		t.Fatal(err)
	}
	rt := router.New(nil)
	rt.Add(s.Routes()...)
	return s, rt
}

func z(s string) []byte {
	var b bytes.Buffer
	w := zlib.NewWriter(&b)
	w.Write([]byte(s))
	w.Close()
	return b.Bytes()
}

func inflate(t *testing.T, b []byte) string {
	t.Helper()
	zr, err := zlib.NewReader(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("response is not zlib: %v (%q)", err, b)
	}
	out, err := io.ReadAll(zr)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

func post(h http.Handler, path string, body []byte) (int, []byte) {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("POST", path, bytes.NewReader(body)))
	return rec.Code, rec.Body.Bytes()
}

// call posts a zlib JSON body and inflates a 200 response.
func call(t *testing.T, h http.Handler, path, body string) (int, string) {
	t.Helper()
	code, out := post(h, path, z(body))
	if code != 200 {
		return code, string(out)
	}
	return code, inflate(t, out)
}

func expect(t *testing.T, what, got, want string) {
	t.Helper()
	if got != want {
		t.Fatalf("%s:\n got  %s\n want %s", what, got, want)
	}
}

const statZero = `{"stat": "0"}`

func TestGameLoginAndPlainPaths(t *testing.T) {
	_, h := newTestServlet(t, "", nil)

	code, body := call(t, h, "/SDDT/130/GameLoginApi", "{}")
	if code != 200 {
		t.Fatalf("login: %d", code)
	}
	expect(t, "login v130", body, `{"returnCode": 1, "apiName": "gameLogin"}`)

	// O.N.G.E.K.I. 1.0 (< 105) neither inflates nor deflates.
	code, raw := post(h, "/SDDT/100/GameLoginApi", []byte("{}"))
	expect(t, "login v100", fmt.Sprint(code, " ", string(raw)), `200 {"returnCode": 1, "apiName": "gameLogin"}`)

	_, body = call(t, h, "/SDDT/130/GameLogoutApi", "{}")
	expect(t, "logout", body, `{"returnCode": 1, "apiName": "gameLogout"}`)

	// Ping is answered before the body is read.
	_, raw = post(h, "/SDDT/130/Ping", []byte("garbage"))
	expect(t, "ping", inflate(t, raw), `{"returnCode": 1}`)

	_, body = call(t, h, "/SDDT/130/NoSuchApi", "{}")
	expect(t, "unhandled", body, `{"returnCode": 1}`)

	// get_game_id_list returns None for other types.
	_, body = call(t, h, "/SDDT/130/GetGameIdListApi", `{"type": 3}`)
	expect(t, "idlist type 3", body, `{"returnCode": 1}`)
	_, body = call(t, h, "/SDDT/130/GetGameIdListApi", `{"type": 2}`)
	if !strings.HasPrefix(body, `{"type": 2, "length": 51, "gameIdlistList": [{"type": 2, "id": 8000}, `) {
		t.Fatalf("idlist type 2: %.200s", body)
	}

	_, raw = post(h, "/SDDT/130/GameLoginApi", []byte("not zlib"))
	expect(t, "bad zlib", inflate(t, raw), statZero)

	code, raw = post(h, "/SDDT/130/GameLoginApi", z("notjson"))
	expect(t, "bad json", fmt.Sprint(code, " ", string(raw)), "500 Internal Server Error")

	// A handler exception (missing key) becomes stat 0.
	_, body = call(t, h, "/SDDT/130/GetUserRegionApi", "{}")
	expect(t, "handler error", body, statZero)
	_, body = call(t, h, "/SDDT/130/GetUserRegionApi", `{"userId": 5}`)
	expect(t, "region", body, `{"userId": 5, "length": 0, "userRegionList": []}`)

	_, body = call(t, h, "/SDDT/145/GetGameSettingApi", "{}")
	o, err := jsonx.DecodeObj([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	if gs := o.Obj("gameSetting"); gs.Str("dataVersion") != "1.45.00" || jsonx.ToInt(gs.Get("maxCountRivalMusic")) != 300 {
		t.Fatalf("setting v145: %s", body)
	}

	if code, _ := post(h, "/SDDT/abc/GameLoginApi", z("{}")); code != 404 {
		t.Fatalf("non-int version: %d", code)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/SDDT/130/GameLoginApi", nil))
	if rec.Code != 405 {
		t.Fatalf("GET: %d", rec.Code)
	}
}

func TestAllnetInfo(t *testing.T) {
	s, _ := newTestServlet(t, "server:\n  use_https: true\n", nil)
	a, b := s.AllnetInfo(GameCode, 145, "A69E01A8888")
	expect(t, "https uri", a+" "+b, "https://example.test/SDDT/145/ example.test/")
	a, b = s.AllnetInfo(GameCode, 110, "A69E01A8888")
	expect(t, "http uri", a+" "+b, "http://example.test:8080/SDDT/110/ example.test:8080/")

	// Global core.yaml use_https leaves O.N.G.E.K.I. on HTTP unless ongeki.yaml opts in.
	dir := t.TempDir()
	core := config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{
			"hostname":       "allnet.example.com",
			"title_hostname": "title.example.com",
			"port":           8080,
			"use_https":      true,
			"ssl_port":       8443,
			"log_dir":        dir,
		},
	}))
	sGlobal, err := NewOngekiServlet(core, dir, NewData(&store.Data{}))
	if err != nil {
		t.Fatal(err)
	}
	a, b = sGlobal.AllnetInfo(GameCode, 145, "A69E01A8888")
	expect(t, "global use_https keeps ongeki http", a+" "+b, "http://title.example.com:8080/SDDT/145/ title.example.com:8080/")
	a, b = sGlobal.AllnetInfo(GameCode, 110, "A69E01A8888")
	expect(t, "global old ver stays http", a+" "+b, "http://title.example.com:8080/SDDT/110/ title.example.com:8080/")

	// Explicit ongeki.yaml use_https with title_hostname + custom native ssl_port.
	dirOptIn := t.TempDir()
	if err := os.WriteFile(filepath.Join(dirOptIn, "ongeki.yaml"), []byte("server:\n  use_https: true\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	sOptIn, err := NewOngekiServlet(core, dirOptIn, NewData(&store.Data{}))
	if err != nil {
		t.Fatal(err)
	}
	a, b = sOptIn.AllnetInfo(GameCode, 145, "A69E01A8888")
	expect(t, "explicit ongeki https uri", a+" "+b, "https://title.example.com:8443/SDDT/145/ title.example.com:8443/")
	a, b = sOptIn.AllnetInfo(GameCode, 110, "A69E01A8888")
	expect(t, "explicit old ver stays http", a+" "+b, "http://title.example.com:8080/SDDT/110/ title.example.com:8080/")
}

func cryptoYAML(extra string) string {
	return fmt.Sprintf("crypto:\n  keys:\n    7: [%q, %q, %q]\n    3: [%q, %q, %q]\n    5: [\"short\", \"list\"]\n%s",
		testKey, testIV, testSalt, testKey, testIV, testSalt, extra)
}

func aesCBC(t *testing.T, b []byte, encrypt bool) []byte {
	t.Helper()
	key, _ := hex.DecodeString(testKey)
	iv, _ := hex.DecodeString(testIV)
	block, err := aes.NewCipher(key)
	if err != nil {
		t.Fatal(err)
	}
	out := make([]byte, len(b))
	if encrypt {
		cipher.NewCBCEncrypter(block, iv).CryptBlocks(out, b)
	} else {
		cipher.NewCBCDecrypter(block, iv).CryptBlocks(out, b)
	}
	return out
}

func encryptReq(t *testing.T, body string) []byte {
	return aesCBC(t, pkcs7Pad(z(body), aes.BlockSize), true)
}

func decryptResp(t *testing.T, b []byte) string {
	t.Helper()
	if len(b)%aes.BlockSize != 0 || len(b) == 0 {
		t.Fatalf("response is not AES-CBC: %q", b)
	}
	dec := aesCBC(t, b, false)
	pad := int(dec[len(dec)-1])
	if pad < 1 || pad > aes.BlockSize {
		t.Fatalf("bad padding %d", pad)
	}
	return inflate(t, dec[:len(dec)-pad])
}

func TestHashTable(t *testing.T) {
	s, _ := newTestServlet(t, cryptoYAML(""), nil)
	if len(s.HashTable) != 2 {
		t.Fatalf("hash table versions: %v", len(s.HashTable))
	}
	tbl := s.HashTable[VerOngekiBrightMemory]
	for hash, want := range map[string]string{
		hashGameLogin:   "GameLoginApi",
		hashUserPreview: "GetUserPreviewApi",
		hashExtraM:      "m",
		hashEmpty:       "",
	} {
		if got, ok := tbl[hash]; !ok || got != want {
			t.Fatalf("hash %s: %q %v (want %q)", hash, got, ok, want)
		}
	}
	// Bright Memory gained CM gacha handlers over Summer Plus.
	if _, ok := s.HashTable[VerOngekiSummerPlus][HashEndpoint("CmGetUserGachaSupplyApi", mustHex(testSalt), 64)]; ok {
		t.Fatal("summer plus has a bright-only hash")
	}
	if _, ok := tbl[HashEndpoint("CmGetUserGachaSupplyApi", mustHex(testSalt), 64)]; !ok {
		t.Fatal("bright memory lacks CmGetUserGachaSupplyApi")
	}
	if HashEndpoint("GameLoginApi", mustHex(testSalt), HashIterations) != hashGameLogin {
		t.Fatal("HashEndpoint mismatch")
	}
}

func mustHex(s string) []byte {
	b, err := hex.DecodeString(s)
	if err != nil {
		panic(err)
	}
	return b
}

func TestEncryptedPath(t *testing.T) {
	_, h := newTestServlet(t, cryptoYAML(""), nil)

	code, raw := post(h, "/SDDT/145/"+hashGameLogin, encryptReq(t, "{}"))
	if code != 200 {
		t.Fatalf("encrypted login: %d", code)
	}
	expect(t, "encrypted login", decryptResp(t, raw), `{"returnCode": 1, "apiName": "gameLogin"}`)

	// The hash lookup is case-insensitive.
	_, raw = post(h, "/SDDT/145/"+strings.ToUpper(hashUserPreview), encryptReq(t, `{"userId": 1}`))
	// Without a database the handler raises; stat 0 goes out in the clear.
	expect(t, "encrypted handler error", inflate(t, raw), statZero)

	// Versions below 120 decrypt the request but answer in plain zlib.
	_, raw = post(h, "/SDDT/115/"+hashGameLogin, encryptReq(t, "{}"))
	expect(t, "v115 encrypted", inflate(t, raw), `{"returnCode": 1, "apiName": "gameLogin"}`)

	// Unknown hash, a version without keys, a body that is not a block
	// multiple: all stat 0 in the clear.
	_, raw = post(h, "/SDDT/145/0123456789abcdef0123456789abcdef", encryptReq(t, "{}"))
	expect(t, "unknown hash", inflate(t, raw), statZero)
	_, raw = post(h, "/SDDT/130/"+hashGameLogin, encryptReq(t, "{}"))
	expect(t, "no keys", inflate(t, raw), statZero)
	_, raw = post(h, "/SDDT/145/"+hashGameLogin, []byte("short"))
	expect(t, "unpadded", inflate(t, raw), statZero)

	// Plain requests still work unless encrypted_only.
	_, body := call(t, h, "/SDDT/145/GameLoginApi", "{}")
	expect(t, "plain login", body, `{"returnCode": 1, "apiName": "gameLogin"}`)

	_, h = newTestServlet(t, cryptoYAML("  encrypted_only: true\n"), nil)
	_, body = call(t, h, "/SDDT/145/GameLoginApi", "{}")
	expect(t, "encrypted only v145", body, statZero)
	_, body = call(t, h, "/SDDT/115/GameLoginApi", "{}")
	expect(t, "encrypted only v115", body, `{"returnCode": 1, "apiName": "gameLogin"}`)
	code, raw = post(h, "/SDDT/145/"+hashGameLogin, encryptReq(t, "{}"))
	expect(t, "encrypted only, encrypted", fmt.Sprint(code, " ", decryptResp(t, raw)), `200 {"returnCode": 1, "apiName": "gameLogin"}`)
}

func TestBadCryptoConfig(t *testing.T) {
	core := config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{"log_dir": t.TempDir()},
	}))
	for name, yaml := range map[string]string{
		"version out of range": "crypto:\n  keys:\n    20: [\"a\", \"b\", \"c\"]\n",
		"bad salt":             "crypto:\n  keys:\n    7: [\"a\", \"b\", \"zz\"]\n",
		"no len":               "crypto:\n  keys:\n    7: 5\n",
	} {
		dir := t.TempDir()
		os.WriteFile(filepath.Join(dir, ConfigName), []byte(yaml), 0o644)
		if _, err := NewOngekiServlet(core, dir, NewData(&store.Data{})); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, ConfigName), []byte("server:\n  enable: false\n"), 0o644)
	if IsGameEnabled(GameCode, core, dir) {
		t.Error("disabled game reported enabled")
	}
}

// testDB opens DIANA_TEST_PG (a scratch database; it is migrated here), e.g.
// DIANA_TEST_PG="host=127.0.0.1 port=55432 user=postgres dbname=diana_t_ongeki sslmode=disable"
func testDB(t *testing.T) (*Data, *db.DB) {
	t.Helper()
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	d, err := db.OpenDSN(context.Background(), dsn, logging.New("", "", "ongeki-test", logging.Warn))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	if _, err := d.MigrateUp(context.Background(), 0); err != nil {
		t.Fatal(err)
	}
	return NewData(store.New(d, nil)), d
}

// newUser creates an aime user with one card and removes it (and, by
// cascade, every O.N.G.E.K.I. row) when the test ends.
func newUser(t *testing.T, data *Data, d *db.DB) (int64, string) {
	t.Helper()
	ctx := context.Background()
	uid, ok := data.User.CreateUser(ctx, nil, nil, nil, nil, 1)
	if !ok {
		t.Fatal("create user")
	}
	t.Cleanup(func() { d.Exec(context.Background(), `DELETE FROM aime_user WHERE id = $1`, uid) })
	ac := fmt.Sprintf("9%019d", rand.Int64N(1e18))
	if _, ok := data.Card.CreateCard(ctx, uid, ac); !ok {
		t.Fatal("create card")
	}
	return uid, ac
}

func TestUserPreviewNewUser(t *testing.T) {
	data, d := testDB(t)
	uid, _ := newUser(t, data, d)
	_, h := newTestServlet(t, "", data)

	// Both outputs match the reference Python server for an unknown user.
	_, body := call(t, h, "/SDDT/145/GetUserPreviewApi", fmt.Sprintf(`{"userId": %d}`, uid))
	expect(t, "preview v145", body, fmt.Sprintf(`{"userId": %d, "isLogin": false, "lastLoginDate": "0000-00-00 00:00:00", "userName": "", "reincarnationNum": 0, "level": 0, "exp": 0, "playerRating": 0, "lastGameId": "", "lastRomVersion": "", "lastDataVersion": "", "lastPlayDate": "", "nameplateId": 0, "trophyId": 0, "cardId": 0, "dispPlayerLv": 0, "dispRating": 0, "dispBP": 0, "headphone": 0, "banStatus": 0, "isWarningConfirmed": true}`, uid))
	_, body = call(t, h, "/SDDT/150/GetUserPreviewApi", fmt.Sprintf(`{"userId": %d}`, uid))
	expect(t, "preview v150", body, fmt.Sprintf(`{"userId": %d, "isLogin": false, "lastLoginDate": "0000-00-00 00:00:00", "userName": "", "reincarnationNum": 0, "level": 0, "exp": 0, "playerRating": 0, "newPlayerRating": 0, "lastGameId": "", "lastRomVersion": "", "lastDataVersion": "", "lastPlayDate": "", "nameplateId": 0, "trophyId": 0, "cardId": 0, "dispPlayerLv": 0, "dispRating": 0, "dispBP": 0, "headphone": 0, "banStatus": 0, "isWarningConfirmed": true, "lastEmoneyBrand": 0, "lastEmoneyCredit": 0}`, uid))

	_, body = call(t, h, "/SDDT/145/GetUserDataApi", fmt.Sprintf(`{"userId": %d}`, uid))
	expect(t, "data new user", body, "{}")
	_, body = call(t, h, "/SDDT/145/GetUserRecentRatingApi", fmt.Sprintf(`{"userId": %d}`, uid))
	expect(t, "recent new user", body, fmt.Sprintf(`{"userId": %d, "length": 0, "userRecentRatingList": []}`, uid))
	_, body = call(t, h, "/SDDT/145/GetUserMusicApi", fmt.Sprintf(`{"userId": %d, "nextIndex": 0, "maxCount": 5}`, uid))
	expect(t, "music new user", body, fmt.Sprintf(`{"userId": %d, "length": 0, "nextIndex": 0, "userMusicList": []}`, uid))
	_, body = call(t, h, "/SDDT/145/GetUserItemApi", fmt.Sprintf(`{"userId": %d, "nextIndex": 20000000000, "maxCount": 5}`, uid))
	expect(t, "item new user", body, fmt.Sprintf(`{"userId": %d, "nextIndex": 0, "itemKind": 2, "length": 0, "userItemList": []}`, uid))
}

const upsertTemplate = `{"userId": %[1]d, "upsertUserAll": {
  "userData": [{"accessCode": "%[2]s", "userName": "ＴＥＳＴ", "level": 12, "reincarnationNum": 0, "exp": 3456,
    "point": 100, "totalPoint": 900, "playCount": 7, "jewelCount": 30, "totalJewelCount": 80, "medalCount": 0,
    "playerRating": 1234, "highestRating": 1300, "battlePoint": 4000, "nameplateId": 100001, "trophyId": 1001,
    "cardId": 100002, "characterId": 1000, "characterVoiceNo": 0, "tabSetting": 0, "tabSortSetting": 0,
    "cardCategorySetting": 0, "cardSortSetting": 0, "playedTutorialBit": 3, "firstTutorialCancelNum": 0,
    "sumTechHighScore": 2000000, "sumTechBasicHighScore": 1000000, "sumTechAdvancedHighScore": 0,
    "sumTechExpertHighScore": 1000000, "sumTechMasterHighScore": 0, "sumTechLunaticHighScore": 0,
    "sumBattleHighScore": 300, "sumBattleBasicHighScore": 100, "sumBattleAdvancedHighScore": 0,
    "sumBattleExpertHighScore": 200, "sumBattleMasterHighScore": 0, "sumBattleLunaticHighScore": 0,
    "eventWatchedDate": "2026-12-01 10:00:00", "cmEventWatchedDate": "", "firstGameId": "SDDT",
    "firstRomVersion": "1.45.00", "firstDataVersion": "1.45.00", "firstPlayDate": "2026-12-01 10:00:00",
    "lastGameId": "SDDT", "lastRomVersion": "1.45.00", "lastDataVersion": "1.45.00",
    "compatibleCmVersion": "1.45.00", "lastPlayDate": "2026-12-01 10:05:00", "lastPlaceId": 1,
    "lastPlaceName": "Test Arcade", "lastRegionId": 1, "lastRegionName": "Tokyo", "lastAllNetId": 1,
    "lastClientId": "A69E01A8888", "lastUsedDeckId": 1, "lastPlayMusicLevel": 3, "banStatus": 0,
    "rivalScoreCategorySetting": 0, "overDamageBattlePoint": 0, "bestBattlePoint": 4000,
    "lastEmoneyBrand": 0, "lastEmoneyCredit": 0, "isDialogWatchedSuggestMemory": true}],
  "userOption": [{"optionSet": 0, "speed": 15, "mirror": 0, "judgeTiming": 2, "judgeAdjustment": 0, "abort": 0,
    "tapSound": 0, "volGuide": 0, "volAll": 10, "volTap": 10, "volCrTap": 10, "volHold": 10, "volSide": 10,
    "volFlick": 10, "volBell": 10, "volEnemy": 10, "volSkill": 10, "volDamage": 10, "colorField": 0,
    "colorLaneBright": 0, "colorLane": 0, "colorSide": 0, "effectDamage": 0, "effectPos": 0, "judgeDisp": 0,
    "judgePos": 0, "judgeBreak": 0, "judgeHit": 0, "platinumBreakDisp": 0, "judgeCriticalBreak": 0,
    "matching": 0, "dispPlayerLv": 1, "dispRating": 1, "dispBP": 1, "headphone": 0, "stealthField": 0,
    "colorWallBright": 0}],
  "userActivityList": [
    {"kind": 1, "id": 101, "sortNumber": 2, "param1": 1, "param2": 2, "param3": 3, "param4": 4},
    {"kind": 1, "id": 100, "sortNumber": 1, "param1": 0, "param2": 0, "param3": 0, "param4": 0},
    {"kind": 2, "id": 200, "sortNumber": 1, "param1": 9, "param2": 0, "param3": 0, "param4": 0}],
  "userRecentRatingList": [{"musicId": 1, "difficultId": 3, "romVersionCode": "1045000", "score": 1007500}],
  "userBpBaseList": [{"musicId": 1, "difficultId": 3, "romVersionCode": "1045000", "score": 4000}],
  "userMusicDetailList": [
    {"musicId": 2, "level": 3, "playCount": 1, "techScoreMax": 990000, "techScoreRank": 9, "battleScoreMax": 300,
     "battleScoreRank": 2, "maxComboCount": 500, "maxOverKill": 250.0, "maxTeamOverKill": 0.5, "isFullBell": true,
     "isFullCombo": false, "isAllBreake": false, "isLock": false, "clearStatus": 1, "isStoryWatched": false,
     "platinumScoreMax": 1200, "platinumScoreStar": 2},
    {"musicId": 1, "level": 3, "playCount": 2, "techScoreMax": 1007500, "techScoreRank": 11, "battleScoreMax": 400,
     "battleScoreRank": 3, "maxComboCount": 800, "maxOverKill": 100.0, "maxTeamOverKill": 0.0, "isFullBell": true,
     "isFullCombo": true, "isAllBreake": true, "isLock": false, "clearStatus": 1, "isStoryWatched": false},
    {"musicId": 1, "level": 0, "playCount": 1, "techScoreMax": 1000000, "techScoreRank": 10, "battleScoreMax": 100,
     "battleScoreRank": 1, "maxComboCount": 200, "maxOverKill": 0.0, "maxTeamOverKill": 0.0, "isFullBell": false,
     "isFullCombo": true, "isAllBreake": false, "isLock": false, "clearStatus": 1, "isStoryWatched": true}],
  "userCharacterList": [{"characterId": 1000, "costumeId": 1000, "attachmentId": 0, "playCount": 7,
    "intimateLevel": 2, "intimateCount": 10, "intimateCountRewarded": 5, "intimateCountDate": "2026-12-01", "isNew": false}],
  "userCardList": [{"cardId": 100002, "digitalStock": 1, "analogStock": 0, "level": 5, "maxLevel": 50, "exp": 100,
    "printCount": 0, "useCount": 7, "isNew": false, "kaikaDate": "0000-00-00 00:00:00.0",
    "choKaikaDate": "0000-00-00 00:00:00.0", "skillId": 100020, "isAcquired": true, "created": "2026-12-01 10:00:00.0"}],
  "userItemList": [
    {"itemKind": 2, "itemId": 3, "stock": 1, "isValid": true},
    {"itemKind": 2, "itemId": 1, "stock": 1, "isValid": true},
    {"itemKind": 2, "itemId": 2, "stock": 2, "isValid": false},
    {"itemKind": 3, "itemId": 1, "stock": 1, "isValid": true}],
  "userRatingBaseBestList": [{"musicId": 1, "difficultId": 3, "romVersionCode": "1045000", "score": 1007500}],
  "userRatinglogList": [{"dataVersion": "1.45.00", "highestRating": 1300}],
  "isNewMusicDetailList": "000", "isNewCharacterList": "0", "isNewCardList": "0"
}}`

func TestUpsertUserAllReadBack(t *testing.T) {
	data, d := testDB(t)
	uid, ac := newUser(t, data, d)
	_, h := newTestServlet(t, "", data)
	ctx := context.Background()
	u := func(s string) string { return fmt.Sprintf(s, uid) }

	_, body := call(t, h, "/SDDT/145/UpsertUserAllApi", fmt.Sprintf(upsertTemplate, uid, ac))
	expect(t, "upsert", body, `{"returnCode": 1, "apiName": "upsertUserAll"}`)
	// A second identical upsert updates in place.
	_, body = call(t, h, "/SDDT/145/UpsertUserAllApi", fmt.Sprintf(upsertTemplate, uid, ac))
	expect(t, "upsert again", body, `{"returnCode": 1, "apiName": "upsertUserAll"}`)

	// Guest user ids are ignored.
	_, body = call(t, h, "/SDDT/145/UpsertUserAllApi", `{"userId": 281479271743489, "upsertUserAll": {}}`)
	expect(t, "guest upsert", body, `{"returnCode": 1, "apiName": "UpsertUserAllApi"}`)

	_, body = call(t, h, "/SDDT/145/GetUserDataApi", u(`{"userId": %d}`))
	o, err := jsonx.DecodeObj([]byte(body))
	if err != nil {
		t.Fatalf("user data: %v %s", err, body)
	}
	ud := o.Obj("userData")
	if ud == nil || ud.Str("userName") != "ＴＥＳＴ" || ud.Str("accessCode") != ac || jsonx.ToInt(ud.Get("level")) != 12 ||
		ud.Get("isDialogWatchedSuggestMemory") != true || jsonx.ToInt(ud.Get("newPlayerRating")) != 0 {
		t.Fatalf("user data: %s", body)
	}
	// Column order minus id/user/version, then accessCode.
	var cols []string
	for _, r := range d.All(ctx, `SELECT column_name FROM information_schema.columns WHERE table_name = 'ongeki_profile_data' ORDER BY ordinal_position`) {
		if c := r.Str("column_name"); c != "id" && c != "user" && c != "version" {
			cols = append(cols, c)
		}
	}
	cols = append(cols, "accessCode")
	if got, want := strings.Join(ud.Keys(), ","), strings.Join(cols, ","); got != want {
		t.Fatalf("user data keys:\n got  %s\n want %s", got, want)
	}
	if !strings.HasPrefix(body, u(`{"userId": %d, "userData": {"userName": "ＴＥＳＴ", "level": 12, "reincarnationNum": 0, "exp": 3456, "point": 100, `)) {
		t.Fatalf("user data order: %.200s", body)
	}

	_, body = call(t, h, "/SDDT/145/GetUserOptionApi", u(`{"userId": %d}`))
	expect(t, "option", body, u(`{"userId": %d, "userOption": {"optionSet": 0, "speed": 15, "mirror": 0, "judgeTiming": 2, "judgeAdjustment": 0, "abort": 0, "tapSound": 0, "volGuide": 0, "volAll": 10, "volTap": 10, "volCrTap": 10, "volHold": 10, "volSide": 10, "volFlick": 10, "volBell": 10, "volEnemy": 10, "volSkill": 10, "volDamage": 10, "colorField": 0, "colorLaneBright": 0, "colorLane": 0, "colorSide": 0, "effectDamage": 0, "effectPos": 0, "judgeDisp": 0, "judgePos": 0, "judgeBreak": 0, "judgeHit": 0, "platinumBreakDisp": 0, "judgeCriticalBreak": 0, "matching": 0, "dispPlayerLv": 1, "dispRating": 1, "dispBP": 1, "headphone": 0, "stealthField": 0, "colorWallBright": 0, "effectAttack": 1, "fieldWall": 0}}`))

	_, body = call(t, h, "/SDDT/145/GetUserActivityApi", u(`{"userId": %d, "kind": 1}`))
	acts := jsonx.AsList(mustObj(t, body).Get("userActivityList"))
	if len(acts) != 2 || !strings.HasPrefix(body, u(`{"userId": %d, "length": 2, "kind": 1, "userActivityList": [{"kind": 1, "id": `)) {
		t.Fatalf("activity: %s", body)
	}

	_, body = call(t, h, "/SDDT/145/GetUserMusicApi", u(`{"userId": %d, "nextIndex": 0, "maxCount": 10}`))
	expect(t, "music", body, u(`{"userId": %d, "length": 2, "nextIndex": 0, "userMusicList": [{"length": 2, "userMusicDetailList": [{"musicId": 1, "level": 0, "playCount": 1, "techScoreMax": 1000000, "techScoreRank": 10, "battleScoreMax": 100, "battleScoreRank": 1, "maxComboCount": 200, "maxOverKill": 0.0, "maxTeamOverKill": 0.0, "isFullBell": false, "isFullCombo": true, "isAllBreake": false, "isLock": false, "clearStatus": 1, "isStoryWatched": true, "platinumScoreMax": null, "platinumScoreStar": null}, {"musicId": 1, "level": 3, "playCount": 2, "techScoreMax": 1007500, "techScoreRank": 11, "battleScoreMax": 400, "battleScoreRank": 3, "maxComboCount": 800, "maxOverKill": 100.0, "maxTeamOverKill": 0.0, "isFullBell": true, "isFullCombo": true, "isAllBreake": true, "isLock": false, "clearStatus": 1, "isStoryWatched": false, "platinumScoreMax": null, "platinumScoreStar": null}]}, {"length": 1, "userMusicDetailList": [{"musicId": 2, "level": 3, "playCount": 1, "techScoreMax": 990000, "techScoreRank": 9, "battleScoreMax": 300, "battleScoreRank": 2, "maxComboCount": 500, "maxOverKill": 250.0, "maxTeamOverKill": 0.5, "isFullBell": true, "isFullCombo": false, "isAllBreake": false, "isLock": false, "clearStatus": 1, "isStoryWatched": false, "platinumScoreMax": 1200, "platinumScoreStar": 2}]}]}`))
	// Paging is per music id.
	_, body = call(t, h, "/SDDT/145/GetUserMusicApi", u(`{"userId": %d, "nextIndex": 0, "maxCount": 1}`))
	if !strings.HasPrefix(body, u(`{"userId": %d, "length": 1, "nextIndex": 1, "userMusicList": [{"length": 2, `)) {
		t.Fatalf("music page 1: %.300s", body)
	}
	_, body = call(t, h, "/SDDT/145/GetUserMusicApi", u(`{"userId": %d, "nextIndex": 1, "maxCount": 1}`))
	if !strings.HasPrefix(body, u(`{"userId": %d, "length": 1, "nextIndex": 0, "userMusicList": [{"length": 1, "userMusicDetailList": [{"musicId": 2, `)) {
		t.Fatalf("music page 2: %.300s", body)
	}

	_, body = call(t, h, "/SDDT/145/GetUserCharacterApi", u(`{"userId": %d}`))
	expect(t, "character", body, u(`{"userId": %d, "length": 1, "userCharacterList": [{"characterId": 1000, "costumeId": 1000, "attachmentId": 0, "playCount": 7, "intimateLevel": 2, "intimateCount": 10, "intimateCountRewarded": 5, "intimateCountDate": "2026-12-01", "isNew": false}]}`))

	_, body = call(t, h, "/SDDT/145/GetUserCardApi", u(`{"userId": %d}`))
	expect(t, "card", body, u(`{"userId": %d, "length": 1, "userCardList": [{"cardId": 100002, "digitalStock": 1, "analogStock": 0, "level": 5, "maxLevel": 50, "exp": 100, "printCount": 0, "useCount": 7, "isNew": false, "kaikaDate": "0000-00-00 00:00:00.0", "choKaikaDate": "0000-00-00 00:00:00.0", "skillId": 100020, "isAcquired": true, "created": "2026-12-01 10:00:00.0"}]}`))

	_, body = call(t, h, "/SDDT/145/GetUserItemApi", u(`{"userId": %d, "nextIndex": 20000000000, "maxCount": 2}`))
	o = mustObj(t, body)
	items := jsonx.AsList(o.Get("userItemList"))
	if jsonx.ToInt(o.Get("nextIndex")) != 20000000002 || jsonx.ToInt(o.Get("itemKind")) != 2 || len(items) != 2 {
		t.Fatalf("item page 1: %s", body)
	}
	_, body = call(t, h, "/SDDT/145/GetUserItemApi", u(`{"userId": %d, "nextIndex": 20000000002, "maxCount": 2}`))
	o = mustObj(t, body)
	if jsonx.ToInt(o.Get("nextIndex")) != 0 || len(jsonx.AsList(o.Get("userItemList"))) != 1 {
		t.Fatalf("item page 2: %s", body)
	}
	if !strings.Contains(body, `"userItemList": [{"itemKind": 2, "itemId": `) {
		t.Fatalf("item shape: %s", body)
	}
	_, body = call(t, h, "/SDDT/145/GetUserItemApi", u(`{"userId": %d, "nextIndex": 30000000000, "maxCount": 10}`))
	expect(t, "item kind 3", body, u(`{"userId": %d, "nextIndex": 0, "itemKind": 3, "length": 1, "userItemList": [{"itemKind": 3, "itemId": 1, "stock": 1, "isValid": true}]}`))

	_, body = call(t, h, "/SDDT/145/GetUserRecentRatingApi", u(`{"userId": %d}`))
	expect(t, "recent rating", body, u(`{"userId": %d, "length": 1, "userRecentRatingList": [{"musicId": 1, "difficultId": 3, "romVersionCode": "1045000", "score": 1007500}]}`))

	_, body = call(t, h, "/SDDT/145/GetUserRatinglogApi", u(`{"userId": %d}`))
	expect(t, "rating log", body, u(`{"userId": %d, "length": 1, "userRatinglogList": [{"highestRating": 1300, "dataVersion": "1.45.00", "newHighestRating": 0}]}`))

	_, body = call(t, h, "/SDDT/145/GetUserPreviewApi", u(`{"userId": %d}`))
	expect(t, "preview", body, u(`{"userId": %d, "isLogin": false, "lastLoginDate": "2026-12-01 10:05:00", "userName": "ＴＥＳＴ", "reincarnationNum": 0, "level": 12, "exp": 3456, "playerRating": 1234, "lastGameId": "SDDT", "lastRomVersion": "1.45.00", "lastDataVersion": "1.45.00", "lastPlayDate": "2026-12-01 10:05:00", "nameplateId": 100001, "trophyId": 1001, "cardId": 100002, "dispPlayerLv": 1, "dispRating": 1, "dispBP": 1, "headphone": 0, "banStatus": 0, "isWarningConfirmed": true}`))

	// The rating list landed in ongeki_profile_rating.
	row := d.One(ctx, `SELECT count(*) AS n FROM ongeki_profile_rating WHERE "user" = $1 AND version = $2 AND type = 'userRatingBaseBestList'`, uid, VerOngekiBrightMemory)
	if row == nil || jsonx.ToInt(row.Get("n")) != 1 {
		t.Fatalf("rating rows: %v", row)
	}
	// get_profile_data takes the newest profile with version <= the request's:
	// v150 sees the Bright Memory profile, v130 (Bright) sees none.
	_, body = call(t, h, "/SDDT/150/GetUserDataApi", u(`{"userId": %d}`))
	if !strings.HasPrefix(body, u(`{"userId": %d, "userData": {"userName": "ＴＥＳＴ", `)) {
		t.Fatalf("data v150: %.200s", body)
	}
	_, body = call(t, h, "/SDDT/130/GetUserDataApi", u(`{"userId": %d}`))
	expect(t, "data v130", body, "{}")
}

func mustObj(t *testing.T, s string) *jsonx.Obj {
	t.Helper()
	o, err := jsonx.DecodeObj([]byte(s))
	if err != nil {
		t.Fatalf("%v: %s", err, s)
	}
	return o
}

// TestEventRankingTies checks that tied event points rank by row id, the
// order MariaDB's table scan gives Python, even after an update has moved the
// first row to the end of the Postgres heap.
func TestEventRankingTies(t *testing.T) {
	data, d := testDB(t)
	ctx := context.Background()
	const version, eventID = 99, 990001
	d.Exec(ctx, `DELETE FROM ongeki_user_event_point WHERE version = $1`, version)
	d.Exec(ctx, `DELETE FROM ongeki_tech_event_ranking WHERE version = $1`, version)
	first, _ := newUser(t, data, d)
	second, _ := newUser(t, data, d)
	for _, uid := range []int64{first, second} {
		if _, err := d.Exec(ctx, `INSERT INTO ongeki_user_event_point ("user", version, "eventId", point, type) VALUES ($1, $2, $3, 350, 1)`, uid, version, eventID); err != nil {
			t.Fatal(err)
		}
		if _, err := d.Exec(ctx, `INSERT INTO ongeki_tech_event_ranking ("user", version, "eventId", "totalTechScore", "totalPlatinumScore") VALUES ($1, $2, $3, 995000, 800)`, uid, version, eventID); err != nil {
			t.Fatal(err)
		}
	}
	// Rewrite the first user's rows with the same values: Postgres stores the
	// new row versions after the second user's rows.
	d.Exec(ctx, `UPDATE ongeki_user_event_point SET point = 350 WHERE "user" = $1`, first)
	d.Exec(ctx, `UPDATE ongeki_tech_event_ranking SET "totalTechScore" = 995000 WHERE "user" = $1`, first)

	rank := func(rows []db.Row) map[int64]int64 {
		m := map[int64]int64{}
		for _, r := range rows {
			m[r.Int("user")] = r.Int("rank")
		}
		return m
	}
	for name, got := range map[string]map[int64]int64{
		"event": rank(data.Item.GetRankingEventRanks(ctx, version, first)),
		"tech":  rank(data.Item.GetTechEventRanking(ctx, version, first)),
	} {
		if got[first] != 1 || got[second] != 2 {
			t.Errorf("%s ranking: first user %d, second user %d; want 1 and 2", name, got[first], got[second])
		}
	}
}

// TestAct2 checks what Re:Fresh Act.2 has over the first Re:Fresh: its own
// version, the profile of the earlier one, and the fields it added.
func TestAct2(t *testing.T) {
	for romVersion, want := range map[int]int{150: VerOngekiRefresh, 155: VerOngekiRefresh, 160: VerOngekiRefreshAct2, 165: VerOngekiRefreshAct2} {
		if got := InternalVersion(romVersion); got != want {
			t.Errorf("InternalVersion(%d) = %d, want %d", romVersion, got, want)
		}
	}

	data, d := testDB(t)
	uid, ac := newUser(t, data, d)
	_, h := newTestServlet(t, "", data)
	ctx := context.Background()
	u := func(s string) string { return fmt.Sprintf(s, uid) }

	call(t, h, "/SDDT/150/UpsertUserAllApi", fmt.Sprintf(upsertTemplate, uid, ac))
	_, body := call(t, h, "/SDDT/160/GetUserDataApi", u(`{"userId": %d}`))
	if !strings.HasPrefix(body, u(`{"userId": %d, "userData": {"userName": "ＴＥＳＴ", `)) {
		t.Fatalf("Act 2 does not see the Re:Fresh profile: %.200s", body)
	}

	save := fmt.Sprintf(upsertTemplate, uid, ac)
	for _, r := range [][2]string{
		{`"colorWallBright": 0}`, `"colorWallBright": 0, "fieldWall": 3}`},
		{`[{"dataVersion": "1.45.00", "highestRating": 1300}]`, `[{"dataVersion": "1.60.00", "highestRating": 1300, "newHighestRating": 17250}],
  "userScenarioList": [{"scenarioId": 4, "playCount": 2}]`},
	} {
		if !strings.Contains(save, r[0]) {
			t.Fatalf("the template has no %s", r[0])
		}
		save = strings.Replace(save, r[0], r[1], 1)
	}
	_, body = call(t, h, "/SDDT/160/UpsertUserAllApi", save)
	expect(t, "upsert", body, `{"returnCode": 1, "apiName": "upsertUserAll"}`)

	_, body = call(t, h, "/SDDT/160/GetUserOptionApi", u(`{"userId": %d}`))
	if !strings.Contains(body, `"fieldWall": 3`) {
		t.Errorf("option: %s", body)
	}
	_, body = call(t, h, "/SDDT/160/GetUserRatinglogApi", u(`{"userId": %d}`))
	if !strings.Contains(body, `"newHighestRating": 17250`) {
		t.Errorf("rating log: %s", body)
	}
	_, body = call(t, h, "/SDDT/160/GetUserScenarioApi", u(`{"userId": %d}`))
	if !strings.Contains(body, `"scenarioId": 4`) {
		t.Errorf("scenario: %s", body)
	}
	row := d.One(ctx, `SELECT max(version) AS v FROM ongeki_profile_data WHERE "user" = $1`, uid)
	if jsonx.ToInt(row.Get("v")) != VerOngekiRefreshAct2 {
		t.Errorf("saved as version %v", row.Get("v"))
	}
}
