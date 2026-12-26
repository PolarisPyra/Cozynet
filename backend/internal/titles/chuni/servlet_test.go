package chuni

import (
	"bytes"
	"compress/zlib"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
)

// Test crypto material (not real game keys).
const (
	testKey  = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
	testIV   = "0f0e0d0c0b0a09080706050403020100"
	testSalt = "00112233445566778899aabbccddeeff"
)

var testYAML = fmt.Sprintf(`server:
  enable: True
crypto:
  encrypted_only: False
  keys:
    "11": ["%[1]s", "%[2]s", "%[3]s"]
    "13": ["%[1]s", "%[2]s", "%[3]s", 70]
    "13_int": ["%[1]s", "%[2]s", "%[3]s"]
    "21": ["%[1]s", "%[2]s", "%[3]s", 77]
version:
  11: {rom: "2.00.00", data: "data-11"}
  12: {rom: "2.05.00", data: "data-12"}
  13: {rom: "2.10.00", data: "data-13"}
  14: {rom: "2.15.00", data: "data-14"}
  15: {rom: "2.20.00", data: "data-15"}
  16: {rom: "2.25.00", data: "data-16"}
  17: {rom: "2.30.00", data: "data-17"}
  18: {rom: "2.35.00", data: "data-18"}
  19: {rom: "2.45.00", data: "data-19"}
  20: {rom: "2.50.00", data: "data-20"}
  21: {rom: "2.55.00", data: "data-21"}
`, testKey, testIV, testSalt)

// testDB opens DIANA_TEST_PG (a migrated scratch database), e.g.
// DIANA_TEST_PG="host=127.0.0.1 port=55432 user=postgres dbname=diana_t_chuni sslmode=disable"
func testDB(t *testing.T) *chunidb.Data {
	t.Helper()
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	d, err := db.OpenDSN(context.Background(), dsn, logging.New("", "", "chuni-test", logging.Warn))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.MigrateUp(context.Background(), 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	return chunidb.New(store.New(d, nil))
}

func newTestServlet(t *testing.T, data *chunidb.Data) (*ChuniServlet, http.Handler) {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, chuniconst.ConfigName), []byte(testYAML), 0o644); err != nil {
		t.Fatal(err)
	}
	core := config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{"hostname": "example.test", "port": 8080, "log_dir": dir},
	}))
	s, err := NewChuniServlet(core, dir, data)
	if err != nil {
		t.Fatal(err)
	}
	rt := router.New(nil)
	rt.Add(s.Routes()...)
	return s, rt
}

func zlibBytes(b []byte) []byte {
	var buf bytes.Buffer
	w := zlib.NewWriter(&buf)
	w.Write(b)
	w.Close()
	return buf.Bytes()
}

func inflate(t *testing.T, b []byte) []byte {
	t.Helper()
	zr, err := zlib.NewReader(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("response is not zlib: %v (%q)", err, b)
	}
	out, err := io.ReadAll(zr)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// post sends a plain zlib request and returns the inflated response body.
func post(t *testing.T, h http.Handler, path string, body any) string {
	t.Helper()
	req := httptest.NewRequest("POST", path, bytes.NewReader(zlibBytes([]byte(jsonx.Dumps(body)))))
	req.Header.Set("Content-Encoding", "deflate")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("%s: status %d: %s", path, rec.Code, rec.Body.Bytes())
	}
	if rec.Header().Get("Content-Encoding") != "deflate" {
		t.Fatalf("%s: no Content-Encoding deflate", path)
	}
	return string(inflate(t, rec.Body.Bytes()))
}

func decodeObj(t *testing.T, s string) *jsonx.Obj {
	t.Helper()
	o, err := jsonx.DecodeObj([]byte(s))
	if err != nil {
		t.Fatalf("decode %q: %v", s, err)
	}
	return o
}

// Expected hashes computed with the reference implementation:
// PBKDF2(name, bytes.fromhex(testSalt), 128, count=iter, hmac_hash_module=SHA1).hex()[:32]
var pyHashes = []struct {
	name string
	iter int
	hash string
}{
	{"GameLoginApi", 54, "ff924eceb01d9c16c6bc28f8a64644c4"},
	{"GetUserPreviewApi", 54, "66ededf02768a35bf6eae6f3b477e223"},
	{"UpsertUserAllApi", 54, "d786268a8e9e5db91d651e0204d34d38"},
	{"GetGameIdlistApi", 54, "fbc65f54bf948f0adf590f13f05311a8"},
	{"GetUserDataApi", 70, "36b44dc33207cefc4824d43cdcecdd06"},
	{"GetUserPreviewApiC3Exp", 35, "c74dce8abf7d35f7e30de6c85bee7b3d"},
	{"GetGameSettingApiC3Exp", 35, "961faac20d18ebf3c1cd9b7edfc228af"},
}

func TestEndpointHashes(t *testing.T) {
	salt, _ := hex.DecodeString(testSalt)
	for _, c := range pyHashes {
		if got := HashEndpoint(c.name, salt, c.iter); got != c.hash {
			t.Errorf("HashEndpoint(%s, %d) = %s, want %s", c.name, c.iter, got, c.hash)
		}
	}

	s, _ := newTestServlet(t, nil)
	check := func(table, hash, want string) {
		t.Helper()
		if got, ok := s.HashTable[table][hash]; !ok || got != want {
			t.Errorf("HashTable[%s][%s] = %q, %v; want %q", table, hash, got, ok, want)
		}
	}
	// "11": known iteration count 54; "13": explicit 70 from the config;
	// "13_int": known 35 with the C3Exp suffix.
	check("11", pyHashes[0].hash, "GameLoginApi")
	check("11", pyHashes[1].hash, "GetUserPreviewApi")
	check("11", pyHashes[2].hash, "UpsertUserAllApi")
	check("11", pyHashes[3].hash, "GetGameIdlistApi")
	check("13", pyHashes[4].hash, "GetUserDataApi")
	check("13_int", pyHashes[5].hash, "GetUserPreviewApiC3Exp")
	check("13_int", pyHashes[6].hash, "GetGameSettingApiC3Exp")
	// MATE PLUS (21): the hash table is built and covers the 2.55 endpoints.
	for _, name := range []string{"GetUserLoginChallengeApi", "GetMatchingCrowdedApi", "UpsertClientUploadApi", "GetUserMateApi", "GameLoginApi"} {
		check("21", HashEndpoint(name, salt, 77), name)
	}
	if len(s.HashTable) != 4 {
		t.Errorf("hash tables: %d", len(s.HashTable))
	}
	// SUN has 73 handlers in Python (UpsertClientDevelop etc. included).
	if n := len(s.HashTable["13"]); n != 73 {
		t.Errorf("v13 hashed %d endpoints, want 73", n)
	}
}

func encrypt(t *testing.T, plain []byte) []byte {
	t.Helper()
	key, _ := hex.DecodeString(testKey)
	iv, _ := hex.DecodeString(testIV)
	block, err := aes.NewCipher(key)
	if err != nil {
		t.Fatal(err)
	}
	padded := pkcs7Pad(plain, aes.BlockSize)
	out := make([]byte, len(padded))
	cipher.NewCBCEncrypter(block, iv).CryptBlocks(out, padded)
	return out
}

// encryptRaw is AES-CBC without padding (len(plain) must be a multiple of 16).
func encryptRaw(t *testing.T, plain []byte) []byte {
	t.Helper()
	key, _ := hex.DecodeString(testKey)
	iv, _ := hex.DecodeString(testIV)
	block, err := aes.NewCipher(key)
	if err != nil {
		t.Fatal(err)
	}
	out := make([]byte, len(plain))
	cipher.NewCBCEncrypter(block, iv).CryptBlocks(out, plain)
	return out
}

func decrypt(t *testing.T, enc []byte) []byte {
	t.Helper()
	key, _ := hex.DecodeString(testKey)
	iv, _ := hex.DecodeString(testIV)
	block, _ := aes.NewCipher(key)
	if len(enc) == 0 || len(enc)%aes.BlockSize != 0 {
		t.Fatalf("ciphertext length %d", len(enc))
	}
	out := make([]byte, len(enc))
	cipher.NewCBCDecrypter(block, iv).CryptBlocks(out, enc)
	n := int(out[len(out)-1])
	if n < 1 || n > aes.BlockSize {
		t.Fatalf("bad padding %d", n)
	}
	return out[:len(out)-n]
}

func TestAESRoundTrip(t *testing.T) {
	_, h := newTestServlet(t, nil)
	salt, _ := hex.DecodeString(testSalt)

	send := func(path string, deflate bool) *httptest.ResponseRecorder {
		body := encrypt(t, zlibBytes([]byte(`{"type": 1}`)))
		req := httptest.NewRequest("POST", path, bytes.NewReader(body))
		req.Header.Set("Chuni-Encoding", "chuni")
		if deflate {
			req.Header.Set("Content-Encoding", "deflate")
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	const want = `{"type": 1, "length": 0, "gameIdlistList": []}`

	// NEW (SDHD 200) with crypto key "11".
	for _, path := range []string{
		"/SDHD/200/A69E01A8888/ChuniServlet/fbc65f54bf948f0adf590f13f05311a8",
		// the endpoint is lowercased before the lookup
		"/SDHD/200/A69E01A8888/ChuniServlet/FBC65F54BF948F0ADF590F13F05311A8",
		// SDGS 120 (SUN international, key "13_int", C3Exp stripped)
		"/SDGS/120/A69E01A8888/ChuniServlet/" + HashEndpoint("GetGameIdlistApiC3Exp", salt, 35),
	} {
		rec := send(path, true)
		if rec.Code != 200 || rec.Header().Get("Chuni-Encoding") != "chuni" {
			t.Fatalf("%s: %d %v", path, rec.Code, rec.Header())
		}
		if got := string(inflate(t, decrypt(t, rec.Body.Bytes()))); got != want {
			t.Fatalf("%s: got %s", path, got)
		}
	}

	// Unknown hash: the default error response, unencrypted.
	rec := send("/SDHD/200/A69E01A8888/ChuniServlet/00000000000000000000000000000000", true)
	if rec.Code != 200 || string(inflate(t, rec.Body.Bytes())) != `{"returnCode": 0}` {
		t.Fatalf("unknown hash: %d %q", rec.Code, rec.Body.Bytes())
	}
	// Version without keys ("12"): the default error response.
	rec = send("/SDHD/205/A69E01A8888/ChuniServlet/fbc65f54bf948f0adf590f13f05311a8", true)
	if rec.Code != 200 || string(inflate(t, rec.Body.Bytes())) != `{"returnCode": 0}` {
		t.Fatalf("no keys: %d %q", rec.Code, rec.Body.Bytes())
	}
	// Encrypted, not deflated, padded plaintext: the padding is not removed
	// so json.loads fails and the default error response is sent.
	body := encrypt(t, []byte(`{"type": 1}`))
	req := httptest.NewRequest("POST", "/SDHD/200/A69E01A8888/ChuniServlet/fbc65f54bf948f0adf590f13f05311a8", bytes.NewReader(body))
	req.Header.Set("Chuni-Encoding", "chuni")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 || string(inflate(t, rec.Body.Bytes())) != `{"returnCode": 0}` {
		t.Fatalf("encrypted padded without deflate: %d %q", rec.Code, rec.Body.Bytes())
	}
	// Encrypted, not deflated, block-aligned JSON: the handler runs, then
	// Python's del headers["Content-Encoding"] raised KeyError, a 500.
	body = encryptRaw(t, []byte(`{"type": 1}     `))
	req = httptest.NewRequest("POST", "/SDHD/200/A69E01A8888/ChuniServlet/fbc65f54bf948f0adf590f13f05311a8", bytes.NewReader(body))
	req.Header.Set("Chuni-Encoding", "chuni")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 500 {
		t.Fatalf("encrypted without deflate: %d", rec.Code)
	}
}

func TestVersionRouting(t *testing.T) {
	cases := []struct {
		game    string
		version int
		want    int
	}{
		{"SDBT", 100, chuniconst.VerChunithm},
		{"SDBT", 107, chuniconst.VerChunithmPlus},
		{"SDBT", 149, chuniconst.VerChunithmCrystalPlus},
		{"SDBT", 150, chuniconst.VerChunithmParadise},
		{"SDHD", 200, chuniconst.VerChunithmNew},
		{"SDHD", 212, chuniconst.VerChunithmSun},
		{"SDHD", 239, chuniconst.VerChunithmVerse},
		{"SDHD", 240, chuniconst.VerChunithmXVerse},
		{"SDHD", 245, chuniconst.VerChunithmXVerseX},
		{"SDHD", 250, chuniconst.VerChunithmMate},
		{"SDHD", 255, chuniconst.VerChunithmMatePlus},
		{"SDHD", 259, chuniconst.VerChunithmMatePlus},
		{"SDGS", 100, chuniconst.VerChunithmCrystalPlus},
		{"SDGS", 105, chuniconst.VerChunithmParadise},
		{"SDGS", 110, chuniconst.VerChunithmNew},
		{"SDGS", 150, chuniconst.VerChunithmXVerse},
		{"SDGS", 155, chuniconst.VerChunithmXVerseX},
		{"SDGS", 160, chuniconst.VerChunithmMate},
		{"SDGS", 165, chuniconst.VerChunithmMatePlus},
		{"SDHJ", 125, chuniconst.VerChunithmLuminous},
	}
	for _, c := range cases {
		if got, ok := InternalVersion(c.game, c.version); !ok || got != c.want {
			t.Errorf("InternalVersion(%s, %d) = %d, %v; want %d", c.game, c.version, got, ok, c.want)
		}
	}
	for _, bad := range []struct {
		game    string
		version int
	}{
		{"SDXX", 100},
		{"SDBT", 99},
		{"SDHD", 260},
		{"SDGS", 170},
	} {
		if got, ok := InternalVersion(bad.game, bad.version); ok || got != -1 {
			t.Errorf("InternalVersion(%s, %d) = %d, %v; want -1, false", bad.game, bad.version, got, ok)
		}
	}

	s, h := newTestServlet(t, nil)
	types := map[int]string{
		chuniconst.VerChunithm:             "*chuni.ChuniBase",
		chuniconst.VerChunithmParadise:     "*chuni.ChuniParadise",
		chuniconst.VerChunithmNew:          "*chuni.ChuniNew",
		chuniconst.VerChunithmSun:          "*chuni.ChuniSun",
		chuniconst.VerChunithmLuminous:     "*chuni.ChuniLuminous",
		chuniconst.VerChunithmVerse:        "*chuni.ChuniVerse",
		chuniconst.VerChunithmXVerse:       "*chuni.ChuniXVerse",
		chuniconst.VerChunithmXVerseX:      "*chuni.ChuniXVerseX",
		chuniconst.VerChunithmMate:         "*chuni.ChuniMate",
		chuniconst.VerChunithmMatePlus:     "*chuni.ChuniMatePlus",
		chuniconst.VerChunithmAmazon:       "*chuni.ChuniAmazon",
		chuniconst.VerChunithmNewPlus:      "*chuni.ChuniNewPlus",
		chuniconst.VerChunithmSunPlus:      "*chuni.ChuniSunPlus",
		chuniconst.VerChunithmAirPlus:      "*chuni.ChuniAirPlus",
		chuniconst.VerChunithmStarPlus:     "*chuni.ChuniStarPlus",
		chuniconst.VerChunithmCrystal:      "*chuni.ChuniCrystal",
		chuniconst.VerChunithmPlus:         "*chuni.ChuniPlus",
		chuniconst.VerChunithmAir:          "*chuni.ChuniAir",
		chuniconst.VerChunithmStar:         "*chuni.ChuniStar",
		chuniconst.VerChunithmAmazonPlus:   "*chuni.ChuniAmazonPlus",
		chuniconst.VerChunithmCrystalPlus:  "*chuni.ChuniCrystalPlus",
		chuniconst.VerChunithmLuminousPlus: "*chuni.ChuniLuminousPlus",
	}
	for v, want := range types {
		if got := fmt.Sprintf("%T", s.NewVersion(v)); got != want {
			t.Errorf("NewVersion(%d) = %s, want %s", v, got, want)
		}
	}

	// Over HTTP: the pre-NEW GetGameSettingApi handlers need no database.
	for _, c := range []struct {
		path, dataVersion string
	}{
		{"/SDBT/100/K/ChuniServlet/GetGameSettingApi", "1.00.00"},
		{"/SDBT/105/K/ChuniServlet/GetGameSettingApi", "1.05.00"},
		{"/SDBT/112/K/ChuniServlet/GetGameSettingApi", "1.10.00"},
		{"/SDBT/138/K/ChuniServlet/GetGameSettingApi", "1.35.00"},
		{"/SDBT/199/K/ChuniServlet/GetGameSettingApi", "1.50.00"},
		{"/SDGS/100/K/ChuniServlet/GetGameSettingApiExp", "1.45.00"},
		{"/SDGS/107/K/ChuniServlet/GetGameSettingApiExp", "1.50.00"},
	} {
		o := decodeObj(t, post(t, h, c.path, jsonx.O()))
		if got := o.Obj("gameSetting").Str("dataVersion"); got != c.dataVersion {
			t.Errorf("%s: dataVersion %q, want %q", c.path, got, c.dataVersion)
		}
	}
	if got := post(t, h, "/SDBT/42/K/ChuniServlet/GetGameSettingApi", jsonx.O()); got != `{"returnCode": 0}` {
		t.Errorf("unmapped SDBT version should fail closed: %s", got)
	}
	if got := post(t, h, "/SDXX/100/K/ChuniServlet/GetGameSettingApi", jsonx.O()); got != `{"returnCode": 0}` {
		t.Errorf("unknown game: %s", got)
	}
	if got := post(t, h, "/SDHD/200/K/ChuniServlet/NoSuchApi", jsonx.O()); got != `{"returnCode": 1}` {
		t.Errorf("unhandled: %s", got)
	}
	if got := post(t, h, "/SDHD/200/K/ChuniServlet/MatchingServer/Ping", jsonx.O()); got != `{"returnCode": "1"}` {
		t.Errorf("ping: %s", got)
	}
}

// TestVersionRoutingNew checks the NEW+ GetGameSettingApi (which reads the
// client settings table) for each SDHD/SDGS version range.
func TestVersionRoutingNew(t *testing.T) {
	data := testDB(t)
	// A stored client setting would override the configured versions (the
	// chunidb tests leave one for this machine), so start without one.
	data.DB.Run(context.Background(), `DELETE FROM chuni_client_setting WHERE "clientId" = $1`, "A69E01A8888")
	_, h := newTestServlet(t, data)
	for _, c := range []struct {
		game    string
		version int
		want    string
	}{
		{"SDHD", 200, "data-11"}, {"SDHD", 207, "data-12"}, {"SDHD", 210, "data-13"},
		{"SDHD", 215, "data-14"}, {"SDHD", 220, "data-15"}, {"SDHD", 225, "data-16"},
		{"SDHD", 230, "data-17"}, {"SDHD", 240, "data-18"}, {"SDHD", 245, "data-19"},
		{"SDHD", 250, "data-20"}, {"SDHD", 255, "data-21"},
		{"SDGS", 115, "data-12"}, {"SDGS", 150, "data-18"},
	} {
		ep := "GetGameSettingApi"
		if c.game == "SDGS" {
			ep += "C3Exp"
		}
		path := fmt.Sprintf("/%s/%d/A69E01A8888/ChuniServlet/%s", c.game, c.version, ep)
		o := decodeObj(t, post(t, h, path, jsonx.O("placeId", 1, "clientId", "A69E01A8888")))
		if got := o.Obj("gameSetting").Str("dataVersion"); got != c.want {
			t.Errorf("%s: dataVersion %q, want %q", path, got, c.want)
		}
	}
	if got := post(t, h, "/SDHD/290/A69E01A8888/ChuniServlet/GetGameSettingApi", jsonx.O("placeId", 1, "clientId", "A69E01A8888")); got != `{"returnCode": 0}` {
		t.Errorf("unmapped future SDHD/290 should fail closed, got %s", got)
	}
}

func TestSession(t *testing.T) {
	data := testDB(t)
	ctx := context.Background()
	const name = "chuni_servlet_test"
	data.DB.Run(ctx, `DELETE FROM aime_user WHERE username = $1`, name)
	uid, ok := data.DB.Insert(ctx, "aime_user", jsonx.O("username", name))
	if !ok || uid == 0 {
		t.Fatalf("create user: %v %v", uid, ok)
	}
	t.Cleanup(func() { data.DB.Run(ctx, `DELETE FROM aime_user WHERE id = $1`, uid) })

	_, h := newTestServlet(t, data)
	base := "/SDHD/210/A69E01A8888/ChuniServlet/"

	if got := post(t, h, base+"GameLoginApi", jsonx.O("userId", uid)); got != `{"returnCode": 1}` {
		t.Fatalf("GameLoginApi: %s", got)
	}
	if got := post(t, h, base+"GetUserPreviewApi", jsonx.O("userId", uid)); got != `{"returnCode": 1}` {
		t.Fatalf("GetUserPreviewApi (new user): %s", got)
	}

	upsert := jsonx.O(
		"userId", uid,
		"upsertUserAll", jsonx.O(
			"userData", []any{jsonx.O(
				"userName", "ＴＥＳＴ",
				"level", "12",
				"exp", "345",
				"playerRating", "1234",
				"highestRating", "1300",
				"characterId", "101",
				"stageId", "3",
				"isMaimai", "false",
				"lastPlayDate", "2026-01-02 03:04:05",
				"playCount", "7",
			)},
			"userGameOption", []any{jsonx.O("speed", "50", "bgInfo", "1", "rating", "1", "privacy", "0", "playerLevel", "1")},
			"userMusicDetailList", []any{
				jsonx.O("musicId", "100", "level", "3", "playCount", "2", "scoreMax", "1005000",
					"isFullCombo", "true", "isAllJustice", "false", "scoreRank", "11", "isLock", "false"),
				jsonx.O("musicId", "100", "level", "2", "playCount", "1", "scoreMax", "990000",
					"isFullCombo", "false", "isAllJustice", "false", "scoreRank", "9", "isLock", "false"),
				jsonx.O("musicId", "200", "level", "3", "playCount", "1", "scoreMax", "900000",
					"isFullCombo", "false", "isAllJustice", "false", "scoreRank", "7", "isLock", "false"),
			},
			"userItemList", []any{
				jsonx.O("itemId", "8000", "itemKind", "2", "stock", "1", "isValid", "true"),
				jsonx.O("itemId", "8001", "itemKind", "2", "stock", "3", "isValid", "true"),
				jsonx.O("itemId", "42", "itemKind", "1", "stock", "1", "isValid", "true"),
			},
			"userCharacterList", []any{
				jsonx.O("characterId", "101", "level", "5", "playCount", "4", "isValid", "true",
					"isNewMark", "false", "skillId", "0", "friendshipExp", "10", "assignIllust", "101",
					"param1", "0", "param2", "0", "exMaxLv", "0"),
			},
		),
	)
	if got := post(t, h, base+"UpsertUserAllApi", upsert); got != `{"returnCode": "1"}` {
		t.Fatalf("UpsertUserAllApi: %s", got)
	}

	// GetUserDataApi
	o := decodeObj(t, post(t, h, base+"GetUserDataApi", jsonx.O("userId", uid)))
	if o.Int("userId") != uid {
		t.Errorf("userData userId: %v", o.Get("userId"))
	}
	ud := o.Obj("userData")
	if ud == nil || ud.Str("userName") != "ＴＥＳＴ" || ud.Int("level") != 12 || ud.Int("playerRating") != 1234 ||
		ud.Int("characterId") != 101 || ud.Str("lastPlayDate") != "2026-01-02 03:04:05" || ud.Get("isMaimai") != false {
		t.Errorf("userData: %s", jsonx.Dumps(ud))
	}
	for _, k := range []string{"id", "user", "version", "trophyIdSub1", "trophyIdSub2", "stageId"} {
		if ud != nil && ud.Has(k) {
			t.Errorf("userData has popped key %s", k)
		}
	}

	// GetUserMusicApi: grouped by musicId.
	o = decodeObj(t, post(t, h, base+"GetUserMusicApi", jsonx.O("userId", uid, "nextIndex", 0, "maxCount", 300)))
	if o.Int("length") != 2 || o.Int("nextIndex") != -1 {
		t.Fatalf("GetUserMusicApi: %s", jsonx.Dumps(o))
	}
	got := map[string]int64{}
	for _, m := range jsonx.AsList(o.Get("userMusicList")) {
		mo := jsonx.AsObj(m)
		details := jsonx.AsList(mo.Get("userMusicDetailList"))
		if mo.Int("length") != int64(len(details)) {
			t.Errorf("music length mismatch: %s", jsonx.Dumps(mo))
		}
		for _, d := range details {
			do := jsonx.AsObj(d)
			if do.Has("id") || do.Has("user") {
				t.Errorf("music detail not stripped: %s", jsonx.Dumps(do))
			}
			got[fmt.Sprintf("%d/%d", do.Int("musicId"), do.Int("level"))] = do.Int("scoreMax")
			if do.Int("musicId") == 100 && do.Int("level") == 3 && do.Get("isFullCombo") != true {
				t.Errorf("isFullCombo: %s", jsonx.Dumps(do))
			}
		}
	}
	if len(got) != 3 || got["100/3"] != 1005000 || got["100/2"] != 990000 || got["200/3"] != 900000 {
		t.Errorf("music scores: %v", got)
	}

	// GetUserItemApi: nextIndex encodes the item kind.
	o = decodeObj(t, post(t, h, base+"GetUserItemApi", jsonx.O("userId", uid, "nextIndex", 2*10000000000, "maxCount", 300)))
	if o.Int("itemKind") != 2 || o.Int("length") != 2 || o.Int("nextIndex") != -1 {
		t.Fatalf("GetUserItemApi: %s", jsonx.Dumps(o))
	}
	var ids []int64
	for _, it := range jsonx.AsList(o.Get("userItemList")) {
		io := jsonx.AsObj(it)
		if io.Int("itemKind") != 2 || io.Get("isValid") != true || io.Has("id") || io.Has("user") {
			t.Errorf("item: %s", jsonx.Dumps(io))
		}
		ids = append(ids, io.Int("itemId"))
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
	if fmt.Sprint(ids) != "[8000 8001]" {
		t.Errorf("item ids: %v", ids)
	}
	// paging: maxCount 1 gives the next index within kind 2
	o = decodeObj(t, post(t, h, base+"GetUserItemApi", jsonx.O("userId", uid, "nextIndex", 2*10000000000, "maxCount", 1)))
	if o.Int("length") != 1 || o.Int("nextIndex") != 2*10000000000+1 {
		t.Errorf("GetUserItemApi paging: %s", jsonx.Dumps(o))
	}
	o = decodeObj(t, post(t, h, base+"GetUserItemApi", jsonx.O("userId", uid, "nextIndex", 9*10000000000, "maxCount", 300)))
	if got := jsonx.Dumps(o); o.Int("length") != 0 || o.Int("nextIndex") != -1 || o.Int("itemKind") != 9 {
		t.Errorf("GetUserItemApi empty kind: %s", got)
	}

	// GetUserCharacterApi
	o = decodeObj(t, post(t, h, base+"GetUserCharacterApi", jsonx.O("userId", uid, "nextIndex", 0, "maxCount", 300)))
	chars := jsonx.AsList(o.Get("userCharacterList"))
	if o.Int("length") != 1 || o.Int("nextIndex") != -1 || len(chars) != 1 {
		t.Fatalf("GetUserCharacterApi: %s", jsonx.Dumps(o))
	}
	co := jsonx.AsObj(chars[0])
	if co.Int("characterId") != 101 || co.Int("level") != 5 || co.Int("friendshipExp") != 10 || co.Get("isValid") != true || co.Has("id") {
		t.Errorf("character: %s", jsonx.Dumps(co))
	}

	// The preview now exists and carries the selected character.
	o = decodeObj(t, post(t, h, base+"GetUserPreviewApi", jsonx.O("userId", uid)))
	if o.Str("userName") != "ＴＥＳＴ" || o.Int("level") != 12 || o.Obj("userCharacter").Int("characterId") != 101 {
		t.Errorf("GetUserPreviewApi: %s", jsonx.Dumps(o))
	}

	// Writes landed for SUN (internal version 13).
	if p := data.Profile.GetProfileData(ctx, uid, chuniconst.VerChunithmSun); p == nil {
		t.Error("no SUN profile row")
	}
}

// pyHandlerClasses is every titles/chuni version class with its base class
// and its own handle_* methods, extracted from the Python sources with ast.
// Index i is internal version i.
var pyHandlerClasses = []struct {
	name, base string
	own        []string
}{
	{"ChuniBase", "", []string{"handle_game_login_api_request", "handle_game_logout_api_request", "handle_get_game_charge_api_request", "handle_get_game_event_api_request", "handle_get_game_idlist_api_request", "handle_get_game_message_api_request", "handle_get_game_ranking_api_request", "handle_get_game_sale_api_request", "handle_get_game_setting_api_request", "handle_get_user_activity_api_request", "handle_get_user_character_api_request", "handle_get_user_mate_api_request", "handle_get_user_charge_api_request", "handle_get_user_recent_player_api_request", "handle_get_user_course_api_request", "handle_get_user_data_api_request", "handle_get_user_data_ex_api_request", "handle_get_user_duel_api_request", "handle_get_user_rival_data_api_request", "handle_get_user_rival_music_api_request", "handle_get_user_favorite_item_api_request", "handle_get_user_favorite_collection_api_request", "handle_get_user_favorite_music_api_request", "handle_get_user_item_api_request", "handle_get_user_login_bonus_api_request", "handle_get_user_map_api_request", "handle_get_user_music_api_request", "handle_get_user_option_api_request", "handle_get_user_option_ex_api_request", "handle_get_user_preview_api_request", "handle_get_user_recent_rating_api_request", "handle_get_user_region_api_request", "handle_get_user_team_api_request", "handle_get_team_course_setting_api_request", "handle_get_team_course_setting_api_request_proto", "handle_get_team_course_rule_api_request", "handle_get_team_course_rule_api_request_proto", "handle_upsert_user_all_api_request", "handle_upsert_user_chargelog_api_request", "handle_upsert_client_bookkeeping_api_request", "handle_upsert_client_develop_api_request", "handle_upsert_client_error_api_request", "handle_upsert_client_setting_api_request", "handle_upsert_client_testmode_api_request", "handle_get_user_net_battle_data_api_request"}},
	{"ChuniPlus", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniAir", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniAirPlus", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniStar", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniStarPlus", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniAmazon", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniAmazonPlus", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniCrystal", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniCrystalPlus", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniParadise", "ChuniBase", []string{"handle_get_game_setting_api_request"}},
	{"ChuniNew", "ChuniBase", []string{"handle_get_game_setting_api_request", "handle_remove_token_api_request", "handle_delete_token_api_request", "handle_create_token_api_request", "handle_get_user_map_area_api_request", "handle_get_user_symbol_chat_setting_api_request", "handle_get_user_preview_api_request", "handle_cm_get_user_preview_api_request", "handle_printer_login_api_request", "handle_printer_logout_api_request", "handle_get_game_gacha_api_request", "handle_get_game_gacha_card_by_id_api_request", "handle_cm_get_user_data_api_request", "handle_get_user_gacha_api_request", "handle_get_user_printed_card_api_request", "handle_get_user_card_print_error_api_request", "handle_cm_get_user_character_api_request", "handle_cm_get_user_item_api_request", "handle_roll_gacha_api_request", "handle_cm_upsert_user_gacha_api_request", "handle_cm_upsert_user_printlog_api_request", "handle_cm_upsert_user_print_api_request", "handle_cm_upsert_user_print_subtract_api_request", "handle_cm_upsert_user_print_cancel_api_request", "handle_ping_request", "handle_begin_matching_api_request", "handle_end_matching_api_request", "handle_remove_matching_member_api_request", "handle_get_matching_state_api_request"}},
	{"ChuniNewPlus", "ChuniNew", []string{"handle_cm_get_user_preview_api_request"}},
	{"ChuniSun", "ChuniNewPlus", []string{"handle_cm_get_user_preview_api_request", "handle_get_user_cto_c_play_api_request"}},
	{"ChuniSunPlus", "ChuniSun", []string{"handle_cm_get_user_preview_api_request"}},
	{"ChuniLuminous", "ChuniSunPlus", []string{"handle_cm_get_user_preview_api_request", "handle_get_user_c_mission_api_request", "handle_get_user_net_battle_ranking_info_api_request", "handle_get_game_map_area_condition_api_request"}},
	{"ChuniLuminousPlus", "ChuniLuminous", []string{"handle_cm_get_user_preview_api_request", "handle_get_user_c_mission_list_api_request", "handle_get_game_map_area_condition_api_request"}},
	{"ChuniVerse", "ChuniLuminousPlus", []string{"handle_cm_get_user_preview_api_request", "handle_cm_get_user_data_api_request", "handle_get_user_data_api_request", "handle_get_user_preview_api_request", "handle_get_game_map_area_condition_api_request", "handle_get_game_course_level_api_request", "handle_get_game_u_c_condition_api_request", "handle_get_user_u_c_api_request", "handle_get_user_rec_music_api_request", "handle_get_user_rec_rating_api_request"}},
	{"ChuniXVerse", "ChuniVerse", []string{"handle_cm_get_user_preview_api_request", "handle_cm_get_user_data_api_request", "handle_get_user_data_api_request", "handle_get_user_c_mission_list_api_request", "handle_get_game_map_area_condition_api_request", "handle_get_game_course_level_api_request", "handle_get_game_l_v_condition_open_api_request", "handle_get_game_l_v_condition_unlock_api_request", "handle_get_user_l_v_api_request", "handle_begin_raid_matching_api_request", "handle_end_raid_matching_api_request", "handle_get_raid_matching_state_api_request"}},
	{"ChuniXVerseX", "ChuniXVerse", []string{"handle_cm_get_user_preview_api_request", "handle_get_game_map_area_condition_api_request", "handle_get_game_course_level_api_request", "handle_get_game_l_v_condition_open_api_request", "handle_get_game_l_v_condition_unlock_api_request"}},
	{"ChuniMate", "ChuniXVerseX", []string{"handle_cm_get_user_preview_api_request", "handle_get_user_preview_api_request", "handle_get_user_favorite_collection_api_request", "handle_get_user_mate_api_request"}},
}

func TestHandlerCoverage(t *testing.T) {
	byName := map[string]int{}
	for i, c := range pyHandlerClasses {
		byName[c.name] = i
	}
	var all func(i int) map[string]bool
	all = func(i int) map[string]bool {
		c := pyHandlerClasses[i]
		out := map[string]bool{}
		if c.base != "" {
			for k := range all(byName[c.base]) {
				out[k] = true
			}
		}
		for _, m := range c.own {
			out[title.HandlerName(m)] = true
		}
		return out
	}
	s, _ := newTestServlet(t, nil)
	for i := range pyHandlerClasses {
		want := all(i)
		got := map[string]bool{}
		for _, m := range handlerMethodNames(s.NewVersion(i)) {
			got[m] = true
		}
		var missing, extra []string
		for k := range want {
			if !got[k] {
				missing = append(missing, k)
			}
		}
		for k := range got {
			if !want[k] {
				extra = append(extra, k)
			}
		}
		if len(missing) > 0 || len(extra) > 0 {
			t.Errorf("%s (v%d): missing %v, extra %v", pyHandlerClasses[i].name, i, missing, extra)
		}
		if strings.HasPrefix(fmt.Sprintf("%T", s.NewVersion(i)), "*chuni.") == false {
			t.Errorf("v%d: %T", i, s.NewVersion(i))
		}
	}
}

// TestMatePlusLoginChallenge round-trips userLoginChallengeList through
// UpsertUserAllApi and GetUserLoginChallengeApi on MATE PLUS (SDHD 255).
func TestMatePlusLoginChallenge(t *testing.T) {
	data := testDB(t)
	ctx := context.Background()
	const name = "chuni_mateplus_test"
	data.DB.Run(ctx, `DELETE FROM aime_user WHERE username = $1`, name)
	uid, ok := data.DB.Insert(ctx, "aime_user", jsonx.O("username", name))
	if !ok || uid == 0 {
		t.Fatalf("create user: %v %v", uid, ok)
	}
	t.Cleanup(func() { data.DB.Run(ctx, `DELETE FROM aime_user WHERE id = $1`, uid) })

	_, h := newTestServlet(t, data)
	base := "/SDHD/255/A69E01A8888/ChuniServlet/"

	o := decodeObj(t, post(t, h, base+"GetUserLoginChallengeApi", jsonx.O("userId", uid)))
	if o.Int("length") != 0 {
		t.Errorf("new user login challenges: %v", o)
	}
	for _, list := range [][]any{
		{jsonx.O("challengeId", "20092", "status", "1", "count", "1", "exLoopCount", "0", "lastUpdateDate", "2026-12-01 10:00:00", "isValid", "true"),
			jsonx.O("challengeId", "20093", "status", "0", "exLoopCount", "0")},
		{jsonx.O("challengeId", "20092", "status", "2", "count", "7", "exLoopCount", "3", "lastUpdateDate", "2026-12-08 12:34:56", "isValid", "false")},
	} {
		upsert := jsonx.O("userId", uid, "upsertUserAll", jsonx.O("userLoginChallengeList", list))
		if got := post(t, h, base+"UpsertUserAllApi", upsert); got != `{"returnCode": "1"}` {
			t.Fatalf("UpsertUserAllApi: %s", got)
		}
	}
	got := post(t, h, base+"GetUserLoginChallengeApi", jsonx.O("userId", uid))
	want := fmt.Sprintf(`{"userId": %d, "length": 2, "userLoginChallengeList": [{"challengeId": 20092, "status": 2, "count": 7, "exLoopCount": 3, "lastUpdateDate": "2026-12-08 12:34:56", "isValid": false}, {"challengeId": 20093, "status": 0, "count": 0, "exLoopCount": 0, "lastUpdateDate": "2000-01-01 00:00:00", "isValid": true}]}`, uid)
	if got != want {
		t.Errorf("GetUserLoginChallengeApi:\n got %s\nwant %s", got, want)
	}

	if got := post(t, h, base+"GetMatchingCrowdedApi", jsonx.O()); got != `{"crowdedLevel": 0}` {
		t.Errorf("GetMatchingCrowdedApi: %s", got)
	}
	if got := post(t, h, base+"UpsertClientUploadApi", jsonx.O("clientUpload", jsonx.O())); got != `{"returnCode": "1"}` {
		t.Errorf("UpsertClientUploadApi: %s", got)
	}
}

func TestAllnetInfoHTTPS(t *testing.T) {
	makeServlet := func(t *testing.T, coreServer map[string]any, chuniYAML string) *ChuniServlet {
		t.Helper()
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, chuniconst.ConfigName), []byte(chuniYAML), 0o644); err != nil {
			t.Fatal(err)
		}
		coreServer["log_dir"] = dir
		core := config.NewCore(config.FromMap("core", map[string]any{"server": coreServer}))
		s, err := NewChuniServlet(core, dir, nil)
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
			"proxy_port":     80,
			"proxy_port_ssl": 443,
		}, "server:\n  enable: true\n")

		// Pre-Crystal Plus stays HTTP.
		uri, host := s.AllnetInfo(chuniconst.GameCode, 140, "A69E01A8888")
		if uri != "http://title.example.com/SDBT/140/A69E01A8888/" || host != "title.example.com" {
			t.Errorf("SDBT 140 = (%q, %q)", uri, host)
		}
		// Crystal Plus (145+), NEW (SDHD), International (SDGS) use HTTPS.
		for _, tc := range []struct {
			code string
			ver  int
			want string
		}{
			{chuniconst.GameCode, 145, "https://title.example.com/SDBT/145/A69E01A8888/"},
			{chuniconst.GameCodeNew, 250, "https://title.example.com/SDHD/250/A69E01A8888/"},
			{chuniconst.GameCodeInt, 160, "https://title.example.com/SDGS/160/A69E01A8888/"},
		} {
			uri, host := s.AllnetInfo(tc.code, tc.ver, "A69E01A8888")
			if uri != tc.want || host != "title.example.com" {
				t.Errorf("%s %d = (%q, %q), want (%q, title.example.com)", tc.code, tc.ver, uri, host, tc.want)
			}
		}
	})

	t.Run("per-title chuni.yaml use_https with custom native ssl_port", func(t *testing.T) {
		s := makeServlet(t, map[string]any{
			"hostname": "title.example.com",
			"port":     8080,
			"ssl_port": 8443,
		}, "server:\n  enable: true\n  use_https: true\n")
		uri, host := s.AllnetInfo(chuniconst.GameCodeNew, 255, "A69E01A8888")
		if uri != "https://title.example.com:8443/SDHD/255/A69E01A8888/" || host != "title.example.com:8443" {
			t.Errorf("SDHD 255 = (%q, %q)", uri, host)
		}
	})
}
