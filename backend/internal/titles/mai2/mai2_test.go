package mai2

import (
	"bytes"
	"compress/zlib"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/hex"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// Test keys for the encrypted path. The expected hashes and ciphertexts
// below were computed with the venv Python (hashlib / pycryptodome / zlib),
// and the plain responses were captured from the Python reference server.
const (
	testKey  = "00112233445566778899aabbccddeeff"
	testIV   = "0f0e0d0c0b0a09080706050403020100"
	testSalt = "testsalt"
)

func testCore(dir string) *config.Core {
	return config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{"hostname": "127.0.0.1", "port": 18090, "log_dir": dir},
	}))
}

// newTestServlet builds the servlet with mai2.yaml set to yaml. data may be
// nil for handlers that never reach the database.
func newTestServlet(t *testing.T, yaml string, data *store.Data) (*Servlet, http.Handler) {
	t.Helper()
	dir := t.TempDir()
	if yaml != "" {
		if err := os.WriteFile(filepath.Join(dir, ConfigName), []byte(yaml), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if data == nil {
		data = &store.Data{Log: logging.Nop()}
	}
	s, err := NewServlet(&title.Env{Core: testCore(dir), CfgDir: dir, Data: data})
	if err != nil {
		t.Fatal(err)
	}
	rt := router.New(nil)
	for _, r := range s.Routes() {
		rt.Add(r)
	}
	return s, rt
}

func z(s string) []byte {
	var b bytes.Buffer
	w := zlib.NewWriter(&b)
	w.Write([]byte(s))
	w.Close()
	return b.Bytes()
}

func unz(t *testing.T, b []byte) string {
	t.Helper()
	zr, err := zlib.NewReader(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("not zlib: %x", b)
	}
	out, err := io.ReadAll(zr)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

func do(h http.Handler, method, path string, body []byte) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	h.ServeHTTP(rec, httptest.NewRequest(method, path, rd))
	return rec
}

func unhex(s string) []byte {
	b, err := hex.DecodeString(s)
	if err != nil {
		panic(err)
	}
	return b
}

// Responses captured from the Python reference server (same requests).
func TestServletMatchesReference(t *testing.T) {
	_, h := newTestServlet(t, "", nil)
	const upsertSetting = `{"returnCode": 1, "apiName": "UpsertClientSettingApi"}`
	cases := []struct {
		method, path string
		body         []byte
		code         int
		want         string // decompressed body when 200, raw otherwise
	}{
		{"POST", "/SDEZ/150/Maimai2Servlet/UpsertClientSettingApi", z("{}"), 200, upsertSetting},
		{"POST", "/SDEZ/150/Maimai2Servlet/GetGameNgMusicIdApi", z("{}"), 200, `{"length": 0, "musicIdList": []}`},
		{"POST", "/SDEZ/150/Maimai2Servlet/GetGameTournamentInfoApi", z("{}"), 200, `{"length": 0, "gameTournamentInfoList": []}`},
		{"POST", "/SDEZ/150/Maimai2Servlet/NoSuchApi", z("{}"), 200, `{"returnCode": 1}`},
		{"POST", "/SDEZ/150/Maimai2Servlet/GetGameSettingApi", []byte("notzlib"), 200, `{"stat": "0"}`},
		// KeyError on userId inside the handler.
		{"POST", "/SDEZ/150/Maimai2Servlet/GetUserPreviewApi", z("{}"), 200, `{"stat": "0"}`},
		{"POST", "/SDGA/150/Maimai2Servlet/UpsertClientSettingMaimaiExpApi", z("{}"), 200, upsertSetting},
		{"POST", "/SDEZ/150/Maimai2Servlet/UpsertClientSettingApi", z("[1,2]"), 200, upsertSetting},
		{"POST", "/SDEZ/150/Maimai2Servlet/UpsertClientSettingApi", z(`{"a": 1e5, "b": 1.50}`), 200, upsertSetting},
		{"POST", "/SDEZ/150/Maimai2Servlet/Ping", nil, 200, `{"returnCode": "1"}`},
		// A hash with no keys configured.
		{"POST", "/SDEZ/150/Maimai2Servlet/0123456789abcdef0123456789abcdef", z("{}"), 200, `{"stat": "0"}`},
		// MaimaiServlet: 150 maps to a version slot that is None.
		{"POST", "/SDEY/150/MaimaiServlet/UpsertClientSettingApi", z("{}"), 500, "Internal Server Error"},
		{"POST", "/SDEY/100/MaimaiServlet/UpsertClientSettingApi", z("{}"), 200, upsertSetting},
		{"POST", "/SDEY/197/MaimaiServlet/GetUserPreviewApi", z("{}"), 200, `{"returnCode": "0"}`},
		{"POST", "/SDEY/197/MaimaiServlet/Ping", z("{}"), 200, `{"returnCode": "1"}`},
		{"POST", "/SDEY/197/MaimaiServlet/GetGameSettingApi", []byte("notzlib"), 200, `{"stat": "0"}`},
		{"GET", "/SDEY/197/MaimaiServlet/old/stat", nil, 200, "ok"},
		{"GET", "/SDEY/197/MaimaiServlet/old/userdata/1", nil, 200, "{}"},
		{"GET", "/SDEY/197/MaimaiServlet/old/userdata/A1234/A63E01A0000/1", nil, 200, "{}"},
		{"GET", "/SDEY/197/MaimaiServlet/usbdl/x", nil, 200, "OK"},
		{"GET", "/SDEY/197/MaimaiServlet/deliver/x", nil, 404, ""},
		{"GET", "/SDEY/197/MaimaiServlet/api/movie/x", nil, 500, "Internal Server Error"},
		{"POST", "/SDEY/197/MaimaiServlet/api/movie/x", nil, 500, "Internal Server Error"},
		{"GET", "/SDEZ/150/Maimai2Servlet/GetGameSettingApi", nil, 405, "Method Not Allowed"},
		{"POST", "/SDEZ/abc/Maimai2Servlet/GetGameSettingApi", z("{}"), 404, "Not Found"},
	}
	for _, c := range cases {
		rec := do(h, c.method, c.path, c.body)
		got := rec.Body.String()
		compressed := rec.Code == 200 && !(c.want == "OK" && c.code == 200)
		if compressed {
			got = unz(t, rec.Body.Bytes())
		}
		if rec.Code != c.code || got != c.want {
			t.Errorf("%s %s: got %d %q, want %d %q", c.method, c.path, rec.Code, got, c.code, c.want)
		}
		if rec.Code == 500 && rec.Header().Get("Content-Type") != "text/plain; charset=utf-8" {
			t.Errorf("%s %s: content type %q", c.method, c.path, rec.Header().Get("Content-Type"))
		}
	}
}

var timesRe = regexp.MustCompile(`"reboot(Start|End)Time": "\d{4}-\d\d-\d\d \d\d:\d\d:\d\d"`)

func TestGameSetting(t *testing.T) {
	_, h := newTestServlet(t, "", nil)
	rec := do(h, "POST", "/SDEZ/150/Maimai2Servlet/GetGameSettingApi", z("{}"))
	got := timesRe.ReplaceAllString(unz(t, rec.Body.Bytes()), `"reboot${1}Time": "T"`)
	want := `{"gameSetting": {"isMaintenance": false, "requestInterval": 1800, "rebootStartTime": "T", "rebootEndTime": "T", "movieUploadLimit": 100, "movieStatus": 1, "movieServerUri": "", "deliverServerUri": "", "oldServerUri": "http://127.0.0.1:18090/SDEY/197/", "usbDlServerUri": "", "rebootInterval": 0}, "isAouAccession": false}`
	if got != want {
		t.Fatalf("got  %s\nwant %s", got, want)
	}
}

// decrypt undoes the response encryption: AES-CBC, PKCS#7, zlib.
func decrypt(t *testing.T, b []byte) string {
	t.Helper()
	block, _ := aes.NewCipher(unhex(testKey))
	out := make([]byte, len(b))
	cipher.NewCBCDecrypter(block, unhex(testIV)).CryptBlocks(out, b)
	n := int(out[len(out)-1])
	if n < 1 || n > aes.BlockSize {
		t.Fatalf("bad padding %x", out)
	}
	return unz(t, out[:len(out)-n])
}

func TestEncrypted(t *testing.T) {
	yaml := "crypto:\n  encrypted_only: true\n  keys:\n    23: [\"" + testKey + "\", \"" + testIV + "\", \"" + testSalt + "\"]\n    99: [\"a\", \"b\", \"c\"]\n    abc: [\"a\", \"b\", \"c\"]\n    22: [\"onlytwo\", \"keys\"]\n"
	s, h := newTestServlet(t, yaml, nil)

	if len(s.HashTable) != 1 || len(s.HashTable[VerMaimaiDXPrism]) != 75 {
		t.Fatalf("hash table: %d versions, %d prism entries", len(s.HashTable), len(s.HashTable[VerMaimaiDXPrism]))
	}
	for hash, name := range map[string]string{
		"dbd0f189251bf02e8e3fb514c624252a": "UpsertClientSettingApi",
		"646fc61882a8b03231231911ee15c0bc": "GetGameNgMusicIdApi",
		"09eb0ba9a5229a61d4403169296a16dd": "GetUserPreviewApi",
		"78b9aa39161861041e08fb781234193a": "CmGetUserPreviewApi",
	} {
		if got := s.HashTable[VerMaimaiDXPrism][hash]; got != name {
			t.Errorf("hash %s = %q, want %s", hash, got, name)
		}
	}

	// The request is Python's AES(zlib("{}")) with PKCS#7 padding; the
	// padding stays on (Python never unpadded) and zlib ignores it.
	req := unhex("6ea6d3b3d284888545066a25aaabfa63")
	// Python's response ciphertexts; the zlib stream inside may differ
	// byte-wise from Go's, so both are compared decrypted and inflated.
	for _, c := range []struct{ hash, pyResp string }{
		{"dbd0f189251bf02e8e3fb514c624252a", "f1f0dce4839e0dda5bec51443016fd83d02eab5f66f67e85eea39bd6f4e757e0364913267c18fc0355d36f73b36245edeed8900e4adb515efc06bc6f1816f072"},
		// Upper-case hashes are looked up lower-cased.
		{"646FC61882A8B03231231911EE15C0BC", "ced1322bdb992295f19ea441b147d5e35fc5ea29b130cd0d77556c358098fa32f7de2f487242a976b142ce8cb2221af9"},
	} {
		rec := do(h, "POST", "/SDEZ/150/Maimai2Servlet/"+c.hash, req)
		if rec.Code != 200 || len(rec.Body.Bytes())%aes.BlockSize != 0 {
			t.Fatalf("%s: %d %x", c.hash, rec.Code, rec.Body.Bytes())
		}
		got, want := decrypt(t, rec.Body.Bytes()), decrypt(t, unhex(c.pyResp))
		if got != want {
			t.Errorf("%s: got %s, Python %s", c.hash, got, want)
		}
	}
	const statZero = `{"stat": "0"}`
	for _, c := range []struct {
		path string
		body []byte
	}{
		// unknown hash
		{"/SDEZ/150/Maimai2Servlet/ffffffffffffffffffffffffffffffff", req},
		// not a whole number of blocks
		{"/SDEZ/150/Maimai2Servlet/dbd0f189251bf02e8e3fb514c624252a", req[:15]},
		// decrypts, but not to zlib
		{"/SDEZ/150/Maimai2Servlet/dbd0f189251bf02e8e3fb514c624252a", make([]byte, 16)},
		// version without keys
		{"/SDEZ/145/Maimai2Servlet/dbd0f189251bf02e8e3fb514c624252a", req},
		// encrypted_only refuses plain requests from 110 on
		{"/SDEZ/150/Maimai2Servlet/UpsertClientSettingApi", z("{}")},
	} {
		rec := do(h, "POST", c.path, c.body)
		if got := unz(t, rec.Body.Bytes()); rec.Code != 200 || got != statZero {
			t.Errorf("%s: %d %s", c.path, rec.Code, got)
		}
	}
	// Below 110 plain requests are still served.
	rec := do(h, "POST", "/SDEZ/105/Maimai2Servlet/UpsertClientSettingApi", z("{}"))
	if got := unz(t, rec.Body.Bytes()); got != `{"returnCode": 1, "apiName": "UpsertClientSettingApi"}` {
		t.Errorf("v105 plain: %s", got)
	}
}

func TestVersionTables(t *testing.T) {
	for _, c := range []struct {
		code      string
		ver, want int
	}{
		{GameCodeDX, 100, VerMaimaiDX}, {GameCodeDX, 110, VerMaimaiDXPlus}, {GameCodeDX, 145, VerMaimaiDXBuddiesPlus},
		{GameCodeDX, 150, VerMaimaiDXPrism}, {GameCodeDX, 160, VerMaimaiDXCircle}, {GameCodeDX, 165, VerMaimaiDXCirclePlus},
		{GameCodeDX, 170, VerMaimaiDXMagical}, {GameCodeDX, 175, -1},
		{GameCodeDXInt, 105, VerMaimaiDXPlus}, {GameCodeDXInt, 155, VerMaimaiDXPrismPlus}, {GameCodeDXInt, 160, VerMaimaiDXCircle},
		{GameCodeDXInt, 165, VerMaimaiDXCirclePlus}, {GameCodeDXInt, 170, VerMaimaiDXMagical}, {GameCodeDXInt, 175, -1},
		{GameCodeDXCN, 150, VerMaimaiDXPrism}, {GameCodeDXCN, 155, -1}, {GameCodeFinale, 100, -1},
	} {
		if got := DXInternalVersion(c.code, c.ver); got != c.want {
			t.Errorf("DXInternalVersion(%s, %d) = %d, want %d", c.code, c.ver, got, c.want)
		}
	}
	for ver, want := range map[int]int{100: VerMaimai, 115: VerMaimaiPlus, 150: VerMaimaiOrangePlus, 196: VerMaimaiMilkPlus, 197: VerMaimaiFinale} {
		if got := OldInternalVersion(ver); got != want {
			t.Errorf("OldInternalVersion(%d) = %d, want %d", ver, got, want)
		}
	}
	// len(dir(cls)) of every Python class (handler methods only).
	counts := map[int]int{
		VerMaimai: 48, VerMaimaiFinale: 48, VerMaimaiDX: 64, VerMaimaiDXPlus: 64, VerMaimaiDXSplash: 64,
		VerMaimaiDXSplashPlus: 64, VerMaimaiDXUniverse: 64, VerMaimaiDXUniversePlus: 64, VerMaimaiDXFestival: 64,
		VerMaimaiDXFestivalPlus: 64, VerMaimaiDXBuddies: 64, VerMaimaiDXBuddiesPlus: 70, VerMaimaiDXPrism: 75,
		VerMaimaiDXPrismPlus: 76, VerMaimaiDXCircle: 83,
	}
	core := testCore(t.TempDir())
	cfg := NewConfig(config.FromMap("mai2", nil))
	for v := 0; v <= VerMaimaiDXCircle; v++ {
		cls := NewVersion(v, core, cfg, nil, logging.Nop())
		want, ok := counts[v]
		if !ok {
			if cls != nil {
				t.Errorf("version %d should be None", v)
			}
			continue
		}
		names := HandlerMethodNames(cls)
		if len(names) != want {
			t.Errorf("version %d: %d handlers, want %d", v, len(names), want)
		}
		for _, n := range names {
			if _, ok := findHandler(cls, n[6:len(n)-7]); !ok {
				t.Errorf("version %d: %s not reachable", v, n)
			}
		}
	}
}

// testEnv opens the database named by DIANA_TEST_PG.
func testEnv(t *testing.T) (*store.Data, *db.DB) {
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	d, err := db.OpenDSN(context.Background(), dsn, logging.New("", "", "Database", logging.Debug))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.MigrateUp(context.Background(), 0); err != nil {
		t.Fatal(err)
	}
	return store.New(d, testCore(t.TempDir())), d
}

const upsertAllTmpl = `{"userId": UID, "playlogId": 1, "isEventMode": false, "isFreePlay": false, "upsertUserAll": {
 "userData": [{"accessCode": "00000000000000000000", "userName": "ＴＥＳＴ", "isNetMember": 0, "point": 120, "totalPoint": 1200,
  "iconId": 11, "plateId": 12, "titleId": 13, "partnerId": 17, "frameId": 1, "selectMapId": 100001, "totalAwake": 3,
  "gradeRating": 0, "musicRating": 3021, "playerRating": 3021, "highestRating": 3021, "gradeRank": 0, "classRank": 0, "courseRank": 1,
  "charaSlot": [101, 102, 103, 104, 105], "charaLockSlot": [0, 0, 0, 0, 0], "contentBit": 1073741823, "playCount": 7,
  "currentPlayCount": 7, "renameCredit": 0, "mapStock": 50, "eventWatchedDate": "2024-01-01 07:00:00",
  "lastGameId": "SDEZ", "lastRomVersion": "1.50.00", "lastDataVersion": "1.50.00", "lastLoginDate": "2024-01-02 10:00:00",
  "lastPairLoginDate": "1970-01-01 09:00:00", "lastPlayDate": "2024-01-02 10:20:00", "lastTrialPlayDate": "1970-01-01 09:00:00",
  "lastPlayCredit": 1, "lastPlayMode": 0, "lastPlaceId": 1, "lastPlaceName": "Test Place", "lastAllNetId": 0, "lastRegionId": 1,
  "lastRegionName": "Tokyo", "lastClientId": "A63E01A0000", "lastCountryCode": "JPN", "lastSelectEMoney": 0,
  "lastSelectTicket": 0, "lastSelectCourse": 0, "lastCountCourse": 0, "firstGameId": "SDEZ", "firstRomVersion": "1.50.00",
  "firstDataVersion": "1.50.00", "firstPlayDate": "2024-01-01 07:00:00", "compatibleCmVersion": "1.45.00",
  "dailyBonusDate": "1970-01-01 09:00:00", "dailyCourseBonusDate": "1970-01-01 09:00:00", "lastPairLoginDate2": "x",
  "playVsCount": 0, "playSyncCount": 0, "winCount": 0, "helpCount": 0, "comboCount": 0, "totalDeluxscore": 1000,
  "totalBasicDeluxscore": 0, "totalAdvancedDeluxscore": 0, "totalExpertDeluxscore": 0, "totalMasterDeluxscore": 1000,
  "totalReMasterDeluxscore": 0, "totalSync": 0, "totalBasicSync": 0, "totalAdvancedSync": 0, "totalExpertSync": 0,
  "totalMasterSync": 0, "totalReMasterSync": 0, "totalAchievement": 1005000, "totalBasicAchievement": 0,
  "totalAdvancedAchievement": 0, "totalExpertAchievement": 0, "totalMasterAchievement": 1005000, "totalReMasterAchievement": 0,
  "playerOldRating": 3000, "playerNewRating": 21, "dateTime": 1704189600, "banState": 0}],
 "userExtend": [{"selectMusicId": 100, "selectDifficultyId": 3, "categoryIndex": 1, "musicIndex": 2, "extraFlag": 0,
  "selectScoreType": 1, "extendContentBit": 0, "isPhotoAgree": false, "isGotoCodeRead": false, "selectResultDetails": true,
  "selectResultScoreViewType": 0, "sortCategorySetting": 1, "sortMusicSetting": 1, "playStatusSetting": 0,
  "selectedCardList": [], "encountMapNpcList": [{"npcId": 1, "musicId": 2}]}],
 "userOption": [{"optionKind": 0, "noteSpeed": 13, "slideSpeed": 0, "touchSpeed": 13, "tapDesign": 0, "tapSe": 0,
  "holdDesign": 0, "slideDesign": 0, "starType": 0, "outlineDesign": 0, "noteSize": 0, "slideSize": 0, "touchSize": 0,
  "starRotate": 1, "dispCenter": 1, "outFrameType": 0, "dispChain": 1, "dispRate": 2, "dispBar": 1, "touchEffect": 1,
  "submonitorAnimation": 1, "submonitorAchive": 0, "submonitorAppeal": 0, "matching": 0, "trackSkip": 0, "brightness": 1,
  "mirrorMode": 0, "dispJudge": 1, "dispJudgePos": 2, "dispJudgeTouchPos": 2, "adjustTiming": 20, "judgeTiming": 20,
  "ansVolume": 1, "tapHoldVolume": 3, "criticalSe": 0, "breakSe": 0, "breakVolume": 3, "exSe": 0, "exVolume": 3,
  "slideSe": 0, "slideVolume": 3, "breakSlideVolume": 3, "touchVolume": 3, "touchHoldVolume": 3, "damageSeVolume": 3,
  "headPhoneVolume": 9, "sortTab": 0, "sortMusic": 0}],
 "userCharacterList": [{"characterId": 101, "point": 0, "useCount": 3, "level": 2, "nextAwake": 0, "nextAwakePercent": 0, "favorite": false, "awakening": 1}, {"characterId": 102, "point": 0, "useCount": 1, "level": 1, "nextAwake": 0, "nextAwakePercent": 0, "favorite": false, "awakening": 0}],
 "userItemList": [{"itemKind": 1, "itemId": 11, "stock": 1, "isValid": true}, {"itemKind": 1, "itemId": 12, "stock": 1, "isValid": true}, {"itemKind": 1, "itemId": 13, "stock": 1, "isValid": true}, {"itemKind": 2, "itemId": 7, "stock": 2, "isValid": true}],
 "userMusicDetailList": [{"musicId": 100, "level": 3, "playCount": 2, "achievement": 1005000, "comboStatus": 2, "syncStatus": 0, "deluxscoreMax": 1000, "scoreRank": 13, "extNum1": 0},
  {"musicId": 100, "level": 2, "playCount": 1, "achievement": 990000, "comboStatus": 0, "syncStatus": 0, "deluxscoreMax": 800, "scoreRank": 9, "extNum1": 0},
  {"musicId": 200, "level": 3, "playCount": 1, "achievement": 970000, "comboStatus": 0, "syncStatus": 0, "deluxscoreMax": 700, "scoreRank": 8, "extNum1": 0},
  {"musicId": 300, "level": 0, "playCount": 1, "achievement": 1010000, "comboStatus": 4, "syncStatus": 5, "deluxscoreMax": 300, "scoreRank": 13, "extNum1": 0}],
 "userGhost": [], "userRatingList": [], "userActivityList": [], "userChargeList": [], "userFavoriteList": [], "userLoginBonusList": [],
 "userMapList": [], "userCourseList": [], "userFriendSeasonRankingList": [], "userFavoritemusicList": [], "userIntimateList": [],
 "userKaleidxScopeList": [], "isNewCharacterList": "11", "isNewMapList": "", "isNewLoginBonusList": "", "isNewItemList": "1111",
 "isNewMusicDetailList": "1111", "isNewCourseList": "", "isNewFavoriteList": "", "isNewFriendSeasonRankingList": ""}}`

const playlogTmpl = `{"userId": UID, "userPlaylog": {"userId": 0, "orderId": 0, "playlogId": 123456, "version": 1050000,
 "placeId": 1, "placeName": "Test Place", "loginDate": 1704189600, "playDate": "2024-01-02", "userPlayDate": "2024-01-02 10:20:00.0",
 "type": 0, "musicId": 100, "level": 3, "trackNo": 1, "vsMode": 0, "vsUserName": "", "vsStatus": 0, "vsUserRating": 0,
 "vsUserAchievement": 0, "vsUserGradeRank": 0, "vsRank": 0, "playerNum": 1, "playedUserId1": 0, "playedUserName1": "",
 "playedMusicLevel1": 0, "characterId1": 101, "characterLevel1": 2, "characterAwakening1": 1, "achievement": 1005000,
 "deluxscore": 1000, "scoreRank": 13, "maxCombo": 300, "totalCombo": 300, "maxSync": 0, "totalSync": 0, "tapCriticalPerfect": 200,
 "tapPerfect": 0, "tapGreat": 0, "tapGood": 0, "tapMiss": 0, "isTap": true, "isHold": true, "isSlide": true, "isTouch": false,
 "isBreak": true, "isCriticalDisp": true, "isFastLateDisp": true, "fastCount": 1, "lateCount": 2, "isAchieveNewRecord": true,
 "isDeluxscoreNewRecord": true, "comboStatus": 2, "syncStatus": 0, "isClear": true, "beforeRating": 3000, "afterRating": 3021,
 "beforeGrade": 0, "afterGrade": 0, "afterGradeRank": 1, "beforeDeluxRating": 3000, "afterDeluxRating": 3021,
 "isPlayTutorial": false, "isEventMode": false, "isFreedomMode": false, "playMode": 0, "isNewFree": false,
 "trialPlayAchievement": -1, "extNum1": 0, "extNum2": 0, "extNum4": 0, "extBool1": false, "extBool2": false, "extBool3": false,
 "unknownField": 5}}`

func TestDXFlow(t *testing.T) {
	data, d := testEnv(t)
	defer d.Close()
	ctx := context.Background()
	uidN, ok := data.User.CreateUser(ctx, nil, nil, nil, nil, 1)
	if !ok {
		t.Fatal("create user")
	}
	defer data.User.DeleteUser(ctx, uidN)
	uid := jsonx.ToStr(uidN)
	sub := func(s string) string { return regexp.MustCompile(`\bUID\b`).ReplaceAllString(s, uid) }

	_, h := newTestServlet(t, "", data)
	call := func(ep, body string) string {
		t.Helper()
		rec := do(h, "POST", "/SDEZ/150/Maimai2Servlet/"+ep, z(sub(body)))
		if rec.Code != 200 {
			t.Fatalf("%s: status %d %s", ep, rec.Code, rec.Body.String())
		}
		return unz(t, rec.Body.Bytes())
	}
	expect := func(ep, body, want string) {
		t.Helper()
		if got := call(ep, body); got != sub(want) {
			t.Errorf("%s\n got %s\nwant %s", ep, got, sub(want))
		}
	}

	// New user (the same answers as the reference server).
	expect("GetUserPreviewApi", `{"userId": UID, "segaIdAuthKey": ""}`, `{}`)
	expect("UserLoginApi", `{"userId": UID, "accessCode": "", "regionId": 1, "placeId": 1, "clientId": "A63E01A0000", "dateTime": 1704189600, "isContinue": false, "genericFlag": 0}`,
		`{"returnCode": 1, "lastLoginDate": "2017-12-05 07:00:00.0", "loginCount": 0, "consecutiveLoginCount": 1, "loginId": 0, "Bearer": "ARTEMiSTOKEN"}`)
	expect("GetUserDataApi", `{"userId": UID}`, `{"returnCode": 1}`)
	expect("GetUserMusicApi", `{"userId": UID, "nextIndex": 0, "maxCount": 50}`, `{"userId": UID, "nextIndex": 0, "userMusicList": []}`)
	expect("GetUserItemApi", `{"userId": UID, "nextIndex": 10000000000, "maxCount": 50}`, `{"userId": UID, "nextIndex": 0, "itemKind": 1, "userItemList": []}`)

	expect("UpsertUserAllApi", upsertAllTmpl, `{"returnCode": 1, "apiName": "UpsertUserAllApi"}`)
	expect("UploadUserPlaylogApi", playlogTmpl, `{"returnCode": 1, "apiName": "UploadUserPlaylogApi"}`)

	if row := d.One(ctx, `SELECT count(*) AS n, max("musicId") AS m, max("userPlayDate") AS p, bool_and("isClear") AS c FROM mai2_playlog WHERE "user" = $1`, uidN); jsonx.Dumps(row) != `{"n":1,"m":100,"p":"2024-01-02 10:20:00.0","c":true}` {
		t.Errorf("playlog row %s", jsonx.Dumps(row))
	}

	expect("GetUserDataApi", `{"userId": UID}`, wantUserData)
	expect("GetUserPreviewApi", `{"userId": UID}`,
		`{"userId": UID, "userName": "ＴＥＳＴ", "isLogin": false, "lastGameId": "SDEZ", "lastDataVersion": "1.50.00", "lastRomVersion": "1.50.00", "lastLoginDate": "2024-01-02 10:00:00", "lastPlayDate": "2024-01-02 10:20:00", "playerRating": 3021, "nameplateId": 0, "iconId": 11, "trophyId": 0, "partnerId": 17, "frameId": 1, "dispRate": 2, "totalAwake": 3, "isNetMember": 1, "dailyBonusDate": "1970-01-01 09:00:00", "headPhoneVolume": 9, "isInherit": false, "banState": 0}`)
	expect("UserLoginApi", `{"userId": UID, "regionId": 1}`,
		`{"returnCode": 1, "lastLoginDate": "2024-01-02 10:00:00", "loginCount": 7, "consecutiveLoginCount": 1, "loginId": 7, "Bearer": "ARTEMiSTOKEN"}`)
	expect("GetUserExtendApi", `{"userId": UID}`,
		`{"userId": UID, "userExtend": {"selectMusicId": 100, "selectDifficultyId": 3, "categoryIndex": 1, "musicIndex": 2, "extraFlag": 0, "selectScoreType": 1, "extendContentBit": 0, "isPhotoAgree": false, "isGotoCodeRead": false, "selectResultDetails": true, "selectResultScoreViewType": 0, "sortCategorySetting": 1, "sortMusicSetting": 1, "selectedCardList": [], "encountMapNpcList": [{"npcId": 1, "musicId": 2}], "playStatusSetting": 0}}`)
	expect("GetUserCharacterApi", `{"userId": UID}`,
		`{"userId": UID, "userCharacterList": [{"characterId": 101, "level": 2, "awakening": 1, "useCount": 3, "point": null}, {"characterId": 102, "level": 1, "awakening": 0, "useCount": 1, "point": null}]}`)

	// Music pages by song: 3 songs, 2 per page.
	expect("GetUserMusicApi", `{"userId": UID, "nextIndex": 0, "maxCount": 2}`,
		`{"userId": UID, "nextIndex": 2, "userMusicList": [{"userMusicDetailList": [{"musicId": 100, "level": 2, "playCount": 1, "achievement": 990000, "comboStatus": 0, "syncStatus": 0, "deluxscoreMax": 800, "scoreRank": 9, "extNum1": 0}, {"musicId": 100, "level": 3, "playCount": 2, "achievement": 1005000, "comboStatus": 2, "syncStatus": 0, "deluxscoreMax": 1000, "scoreRank": 13, "extNum1": 0}]}, {"userMusicDetailList": [{"musicId": 200, "level": 3, "playCount": 1, "achievement": 970000, "comboStatus": 0, "syncStatus": 0, "deluxscoreMax": 700, "scoreRank": 8, "extNum1": 0}]}]}`)
	expect("GetUserMusicApi", `{"userId": UID, "nextIndex": 2, "maxCount": 2}`,
		`{"userId": UID, "nextIndex": 0, "userMusicList": [{"userMusicDetailList": [{"musicId": 300, "level": 0, "playCount": 1, "achievement": 1010000, "comboStatus": 4, "syncStatus": 5, "deluxscoreMax": 300, "scoreRank": 13, "extNum1": 0}]}]}`)

	// Items of kind 1: 3 rows, 2 per page; the kind rides in nextIndex.
	expect("GetUserItemApi", `{"userId": UID, "nextIndex": 10000000000, "maxCount": 2}`,
		`{"userId": UID, "nextIndex": 10000000002, "itemKind": 1, "userItemList": [{"itemId": 11, "itemKind": 1, "stock": 1, "isValid": true}, {"itemId": 12, "itemKind": 1, "stock": 1, "isValid": true}]}`)
	expect("GetUserItemApi", `{"userId": UID, "nextIndex": 10000000002, "maxCount": 2}`,
		`{"userId": UID, "nextIndex": 0, "itemKind": 1, "userItemList": [{"itemId": 13, "itemKind": 1, "stock": 1, "isValid": true}]}`)
	expect("GetUserItemApi", `{"userId": UID, "nextIndex": 20000000000, "maxCount": 2}`,
		`{"userId": UID, "nextIndex": 0, "itemKind": 2, "userItemList": [{"itemId": 7, "itemKind": 2, "stock": 2, "isValid": true}]}`)

	// Guest ids are ignored.
	expect("UpsertUserAllApi", `{"userId": 281474976710657, "upsertUserAll": {}}`, `{"returnCode": 1, "apiName": "UpsertUserAllApi"}`)
}

const wantUserData = `{"userId": UID, "userData": {"userName": "ＴＥＳＴ", "isNetMember": 1, "iconId": 11, "plateId": 12, "titleId": 13, "partnerId": 17, "frameId": 1, "selectMapId": 100001, "totalAwake": 3, "gradeRating": 0, "musicRating": 3021, "playerRating": 3021, "highestRating": 3021, "gradeRank": 0, "classRank": 0, "courseRank": 1, "charaSlot": [101, 102, 103, 104, 105], "charaLockSlot": [0, 0, 0, 0, 0], "contentBit": 1073741823, "playCount": 7, "currentPlayCount": 7, "renameCredit": 0, "mapStock": 50, "point": 120, "totalPoint": 1200, "eventWatchedDate": "2024-01-01 07:00:00", "lastGameId": "SDEZ", "lastRomVersion": "1.50.00", "lastDataVersion": "1.50.00", "lastLoginDate": "2024-01-02 10:00:00", "lastPairLoginDate": "1970-01-01 09:00:00", "lastPlayDate": "2024-01-02 10:20:00", "lastTrialPlayDate": "1970-01-01 09:00:00", "lastPlayCredit": 1, "lastPlayMode": 0, "lastPlaceId": 1, "lastPlaceName": "Test Place", "lastAllNetId": 0, "lastRegionId": 1, "lastRegionName": "Tokyo", "lastClientId": "A63E01A0000", "lastCountryCode": "JPN", "lastSelectEMoney": 0, "lastSelectTicket": 0, "lastSelectCourse": 0, "lastCountCourse": 0, "firstGameId": "SDEZ", "firstRomVersion": "1.50.00", "firstDataVersion": "1.50.00", "firstPlayDate": "2024-01-01 07:00:00", "compatibleCmVersion": "1.45.00", "dailyBonusDate": "1970-01-01 09:00:00", "dailyCourseBonusDate": "1970-01-01 09:00:00", "playVsCount": 0, "playSyncCount": 0, "winCount": 0, "helpCount": 0, "comboCount": 0, "totalDeluxscore": 1000, "totalBasicDeluxscore": 0, "totalAdvancedDeluxscore": 0, "totalExpertDeluxscore": 0, "totalMasterDeluxscore": 1000, "totalReMasterDeluxscore": 0, "totalSync": 0, "totalBasicSync": 0, "totalAdvancedSync": 0, "totalExpertSync": 0, "totalMasterSync": 0, "totalReMasterSync": 0, "totalAchievement": 1005000, "totalBasicAchievement": 0, "totalAdvancedAchievement": 0, "totalExpertAchievement": 0, "totalMasterAchievement": 1005000, "totalReMasterAchievement": 0, "playerOldRating": 3000, "playerNewRating": 21, "dateTime": 1704189600, "friendRegistSkip": null, "banState": 0}}`

func put(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestReader(t *testing.T) {
	data, d := testEnv(t)
	defer d.Close()
	ctx := context.Background()
	const ver = VerMaimaiDXCircle
	clean := func() {
		d.Run(ctx, `DELETE FROM mai2_static_event WHERE "eventId" IN (99000001, 99000002)`)
		d.Run(ctx, `DELETE FROM mai2_static_music WHERE "songId" = 99100`)
		d.Run(ctx, `DELETE FROM mai2_static_ticket WHERE "ticketId" = 99005`)
	}
	clean()
	defer clean()

	t.Chdir(t.TempDir()) // the reader creates titles/mai2/img/* in the working directory
	bin := t.TempDir()
	a := filepath.Join(bin, "A000")
	put(t, filepath.Join(a, "event/event99000001/Event.xml"), `<?xml version="1.0" encoding="utf-8"?>
<EventData><name><id>99000001</id><str>Test Event</str></name><infoType>1</infoType></EventData>`)
	put(t, filepath.Join(a, "event/event99000002/Event.xml"), `<?xml version="1.0" encoding="utf-8"?>
<EventData><name><id>99000002</id><str>Info Event</str></name><infoType>2</infoType></EventData>`)
	put(t, filepath.Join(a, "information/information99000002/Information.xml"), `<?xml version="1.0" encoding="utf-8"?>
<InformationData><name><id>99000002</id><str>info</str></name></InformationData>`)
	put(t, filepath.Join(a, "music/music099100/Music.xml"), `<?xml version="1.0" encoding="utf-8"?>
<MusicData>
  <name><id>99100</id><str>テスト曲</str></name>
  <artistName><id>1</id><str>Artist</str></artistName>
  <genreName><id>101</id><str>POPS＆ANIME</str></genreName>
  <bpm>150</bpm>
  <AddVersion><id>25</id><str>CiRCLE</str></AddVersion>
  <notesData>
    <Notes><file><path>099100_00.ma2</path></file><level>5</level><levelDecimal>7</levelDecimal><notesDesigner><id>0</id><str>-</str></notesDesigner></Notes>
    <Notes><file><path>099100_03.ma2</path></file><level>13</level><levelDecimal>2</levelDecimal><notesDesigner><id>1</id><str>Designer</str></notesDesigner></Notes>
    <Notes><file><path>099100_04.ma2</path></file><level>0</level><levelDecimal>0</levelDecimal><notesDesigner><id>0</id><str></str></notesDesigner></Notes>
  </notesData>
</MusicData>`)
	put(t, filepath.Join(a, "music/music099100/099100_00.ma2"), "chart")
	put(t, filepath.Join(a, "music/music099100/099100_03.ma2"), "chart")
	put(t, filepath.Join(a, "ticket/ticket99005/Ticket.xml"), `<?xml version="1.0" encoding="utf-8"?>
<TicketData><name><id>99005</id><str>Test Ticket</str></name><ticketKind><id>3</id><str>x</str></ticketKind><creditNum>2</creditNum></TicketData>`)

	env := &title.Env{Core: testCore(t.TempDir()), CfgDir: t.TempDir(), Data: data}
	log := logging.Nop()
	if err := Read(ctx, env, log, title.ReaderArgs{Version: ver, BinDir: bin}); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{"chara", "jacket", "plate", "frame", "icon"} {
		if _, err := os.Stat(filepath.Join("titles/mai2/img", p)); err != nil {
			t.Errorf("img dir %s: %v", p, err)
		}
	}
	check := func(sql, want string) {
		t.Helper()
		rows := d.All(ctx, sql)
		if got := jsonx.Dumps(rows); got != want {
			t.Errorf("%s\n got %s\nwant %s", sql, got, want)
		}
	}
	check(`SELECT "version","eventId","type","name","enabled" FROM mai2_static_event WHERE "eventId" IN (99000001, 99000002) ORDER BY "eventId"`,
		`[{"version":25,"eventId":99000001,"type":1,"name":"Test Event","enabled":true},{"version":25,"eventId":99000002,"type":2,"name":"Info Event","enabled":false}]`)
	check(`SELECT "version","chartId","title","artist","genre","bpm","addedVersion","difficulty","noteDesigner" FROM mai2_static_music WHERE "songId" = 99100 ORDER BY "chartId"`,
		`[{"version":25,"chartId":0,"title":"テスト曲","artist":"Artist","genre":"POPS＆ANIME","bpm":150,"addedVersion":"CiRCLE","difficulty":5.7,"noteDesigner":"-"},{"version":25,"chartId":3,"title":"テスト曲","artist":"Artist","genre":"POPS＆ANIME","bpm":150,"addedVersion":"CiRCLE","difficulty":13.2,"noteDesigner":"Designer"}]`)
	check(`SELECT "version","kind","name","price","enabled" FROM mai2_static_ticket WHERE "ticketId" = 99005`,
		`[{"version":25,"kind":3,"name":"Test Ticket","price":2,"enabled":true}]`)

	// Running again has nothing to write.
	again, skip := db.SkipUnchanged(ctx)
	if err := Read(again, env, log, title.ReaderArgs{Version: ver, BinDir: bin}); err != nil {
		t.Fatal(err)
	}
	if created, changed, same := skip.Counts(); created != 0 || changed != 0 || same != 5 {
		t.Errorf("second import: %d new, %d changed, %d the same", created, changed, same)
	}
	check(`SELECT "eventId" FROM mai2_static_event WHERE "eventId" IN (99000001, 99000002) AND enabled`, `[{"eventId":99000001}]`)
	check(`SELECT count(*) AS n FROM mai2_static_music WHERE "songId" = 99100`, `[{"n":2}]`)

	outOfRange := len(VersionString)
	if err := Read(ctx, env, log, title.ReaderArgs{Version: outOfRange}); err == nil {
		t.Errorf("version %d should be rejected", outOfRange)
	}
	// Old versions need a tables directory; without it the reader logs and stops.
	if err := Read(ctx, env, log, title.ReaderArgs{Version: VerMaimaiFinale, BinDir: bin}); err != nil {
		t.Error(err)
	}
}

func TestAllnetInfoHTTPS(t *testing.T) {
	makeServlet := func(t *testing.T, coreServer map[string]any, mai2YAML string) *Servlet {
		t.Helper()
		dir := t.TempDir()
		if mai2YAML != "" {
			if err := os.WriteFile(filepath.Join(dir, ConfigName), []byte(mai2YAML), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		coreServer["log_dir"] = dir
		core := config.NewCore(config.FromMap("core", map[string]any{"server": coreServer}))
		s, err := NewServlet(&title.Env{Core: core, CfgDir: dir, Data: &store.Data{Log: logging.Nop()}})
		if err != nil {
			t.Fatal(err)
		}
		return s
	}

	t.Run("global core use_https with proxied 443", func(t *testing.T) {
		s := makeServlet(t, map[string]any{
			"hostname":       "allnet.example.com",
			"title_hostname": "title.example.com",
			"port":           8080,
			"use_https":      true,
			"is_using_proxy": true,
			"proxy_port_ssl": 443,
		}, "")

		// Legacy maimai FiNALE stays HTTP.
		uri, host := s.AllnetInfo(GameCodeFinale, 197, "A63E01A0000")
		if uri != "http://title.example.com/SDEY/197/" || host != "title.example.com" {
			t.Errorf("SDEY 197 = (%q, %q)", uri, host)
		}
		// DX game codes use HTTPS.
		for _, tc := range []struct {
			code string
			ver  int
			want string
		}{
			{GameCodeDX, 165, "https://title.example.com/SDEZ/165/"},
			{GameCodeDXInt, 165, "https://title.example.com/SDGA/165/"},
			{GameCodeDXCN, 150, "https://title.example.com/SDGB/150/"},
		} {
			uri, host := s.AllnetInfo(tc.code, tc.ver, "A63E01A0000")
			if uri != tc.want || host != "title.example.com" {
				t.Errorf("%s %d = (%q, %q)", tc.code, tc.ver, uri, host)
			}
		}
	})

	t.Run("per-title mai2.yaml use_https", func(t *testing.T) {
		s := makeServlet(t, map[string]any{
			"hostname": "title.example.com",
			"port":     8080,
			"ssl_port": 8443,
		}, "server:\n  use_https: true\n")
		uri, host := s.AllnetInfo(GameCodeDX, 165, "A63E01A0000")
		if uri != "https://title.example.com:8443/SDEZ/165/" || host != "title.example.com:8443" {
			t.Errorf("SDEZ 165 = (%q, %q)", uri, host)
		}
	})
}
