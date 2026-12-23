package chimedb

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

func setup(t *testing.T, key string, allowRegistration, withDB bool) (*Servlet, *db.DB, error) {
	cfg := config.NewCore(config.FromMap("core", map[string]any{
		"server":  map[string]any{"log_dir": t.TempDir(), "allow_user_registration": allowRegistration},
		"chimedb": map[string]any{"enable": true, "key": key},
	}))
	d := &db.DB{Log: logging.Nop()}
	if withDB {
		dsn := os.Getenv("DIANA_TEST_PG")
		if dsn == "" {
			t.Skip("DIANA_TEST_PG not set")
		}
		var err error
		if d, err = db.OpenDSN(context.Background(), dsn, logging.New("", "", "Database", logging.Info)); err != nil {
			t.Fatal(err)
		}
		if _, err := d.MigrateUp(context.Background(), 0); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Close)
	}
	s, err := New(cfg, store.New(d, cfg))
	return s, d, err
}

// pyVectors: timestamp JSON in, the Python reply for user 5 and key
// "testkey" out (json.dumps and hashlib run under the project's Python).
var pyVectors = [][2]string{
	{`1700000000`, `{"userID": 5, "errorID": 0, "timestamp": 1700000000, "key": "602317D2ACD14253796D8CDD0632F684CB833B5A0735C6DF450D70C22C04230E"}`},
	{`1.5`, `{"userID": 5, "errorID": 0, "timestamp": 1.5, "key": "D076EB721E087F308F1200E544F3F59E3D93318AD30A80DB40925AD5B11871B4"}`},
	{`"2024-01-02 03:04:05"`, `{"userID": 5, "errorID": 0, "timestamp": "2024-01-02 03:04:05", "key": "1D7F3A699467C3667A9FF8AC9A445EC9A6935A7EC6AD2E51EF53583B57D326A5"}`},
	{`"\u00e9\ud83d\ude00\n\u007f~"`, `{"userID": 5, "errorID": 0, "timestamp": "\u00e9\ud83d\ude00\n\u007f~", "key": "0DA9455C82143B65E4FAE1BEB5F88F77CAEFA7E739E02567639EF95575FBE760"}`},
	{`true`, `{"userID": 5, "errorID": 0, "timestamp": true, "key": "6364CE28709D5B454CD56E37577E4655235261E62285A8D61C275B23A203AB0B"}`},
	{`null`, `{"userID": 5, "errorID": 0, "timestamp": null, "key": "367B71EE4B9104A777EC87A2653F7168B86C116A1B51B3329BCE308B56F0A057"}`},
	{`[1, "a", false]`, `{"userID": 5, "errorID": 0, "timestamp": [1, "a", false], "key": "62EEA160B598F22BD1BF032D031BA151A2DEC058C637B5038F55B51236BF4A22"}`},
	{`{"x": 1.0, "y": "z"}`, `{"userID": 5, "errorID": 0, "timestamp": {"x": 1.0, "y": "z"}, "key": "09AB336AE320C3F2D03AE8A678AA7EC951CFDF19383FD9234EC0B19209D3C0FF"}`},
	{`1e2`, `{"userID": 5, "errorID": 0, "timestamp": 100.0, "key": "7D6FB4186CE08C1C93ACE814E42920A3F5235767516B5D203A80B4EB013423A7"}`},
	{`-0.0`, `{"userID": 5, "errorID": 0, "timestamp": -0.0, "key": "1243C77D8454F2BF877DED6F5C4F9A3A88037195D442A897657F1F51117ABF88"}`},
	{`12345678901234567890`, `{"userID": 5, "errorID": 0, "timestamp": 12345678901234567890, "key": "C3655C53CE629F8F007600693F832438329299CCAD9F67C2E2C71E7A99AB15F8"}`},
	{`1.0e-7`, `{"userID": 5, "errorID": 0, "timestamp": 1e-07, "key": "EBD5683C2DDC13DB31E493288F0F0826116F2B8F7A2348D0343F7689F4AC674C"}`},
	{`0.1`, `{"userID": 5, "errorID": 0, "timestamp": 0.1, "key": "2711A4FDDF5196E9ABC6EB37A2BC09DFE40F5FEBE6DD6DE955E4F653C5DC0870"}`},
}

func TestDumpsAndHashMatchPython(t *testing.T) {
	s, _, err := setup(t, "testkey", true, false)
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range pyVectors {
		ts, err := jsonx.Decode([]byte(v[0]))
		if err != nil {
			t.Fatal(err)
		}
		ts = normalise(ts)
		var b strings.Builder
		b.WriteString("{\"userID\": 5, \"errorID\": 0, \"timestamp\": ")
		dumps(&b, ts)
		b.WriteString(", \"key\": ")
		dumps(&b, s.hashKey(5, ts))
		b.WriteString("}")
		if b.String() != v[1] {
			t.Errorf("%s:\n got %s\nwant %s", v[0], b.String(), v[1])
		}
	}
}

func TestKeyMissingAndAlive(t *testing.T) {
	if _, _, err := setup(t, "", true, false); err != ErrKeyNotSet {
		t.Fatalf("%v", err)
	}
	s, _, _ := setup(t, "k", true, false)
	w := httptest.NewRecorder()
	s.HandleQrAlive(w, httptest.NewRequest("POST", "/wc_aime/api/alive_check", nil))
	if w.Code != 200 || w.Body.String() != "alive" {
		t.Fatalf("%d %q", w.Code, w.Body.String())
	}
	for _, body := range []string{"not json", "[1]", `{"qrCode": 5, "timestamp": 1}`, `{"qrCode": "x"}`} {
		w := httptest.NewRecorder()
		s.HandleQrLookup(w, httptest.NewRequest("POST", "/wc_aime/api/get_data", strings.NewReader(body)))
		if w.Code != 500 {
			t.Errorf("%s: %d", body, w.Code)
		}
	}
}

func lookup(s *Servlet, body string) (int, map[string]any, string) {
	w := httptest.NewRecorder()
	s.HandleQrLookup(w, httptest.NewRequest("POST", "/wc_aime/api/get_data", strings.NewReader(body)))
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out, w.Body.String()
}

func TestLookupRegister(t *testing.T) {
	s, d, _ := setup(t, "testkey", true, true)
	ctx := context.Background()
	const ac = "01035000000000098711"
	cleanup := func() {
		if row := d.One(ctx, "SELECT \"user\" FROM aime_card WHERE access_code = $1", ac); row != nil {
			d.Run(ctx, "DELETE FROM aime_card WHERE access_code = $1", ac)
			d.Run(ctx, "DELETE FROM aime_user WHERE id = $1", row.Int("user"))
		}
	}
	cleanup()
	t.Cleanup(cleanup)

	// The last 20 characters of qrCode are the access code; an unknown
	// card is registered.
	code, out, raw := lookup(s, `{"qrCode": "WCAIMEQR`+ac+`", "timestamp": "20240102030405"}`)
	if code != 200 {
		t.Fatalf("%d %s", code, raw)
	}
	uid, _ := out["userID"].(float64)
	card := d.One(ctx, "SELECT \"user\" FROM aime_card WHERE access_code = $1", ac)
	if uid <= 0 || card == nil || card.Int("user") != int64(uid) {
		t.Fatalf("%s card %v", raw, card)
	}
	want := "{\"userID\": " + strconv.FormatInt(int64(uid), 10) + ", \"errorID\": 0, \"timestamp\": \"20240102030405\", \"key\": \"" +
		s.hashKey(int64(uid), "20240102030405") + "\"}"
	if raw != want {
		t.Fatalf("got %s\nwant %s", raw, want)
	}

	// Second lookup finds the same user.
	if _, out, raw = lookup(s, `{"qrCode": "`+ac+`", "timestamp": 1}`); out["userID"] != uid {
		t.Fatalf("%s", raw)
	}

	// Registration blocked: -1 and no new rows.
	s.Cfg = config.NewCore(config.FromMap("core", map[string]any{
		"server":  map[string]any{"allow_user_registration": false},
		"chimedb": map[string]any{"key": "testkey"},
	}))
	if _, out, raw = lookup(s, `{"qrCode": "01035000000000098712", "timestamp": 1}`); out["userID"] != float64(-1) {
		t.Fatalf("%s", raw)
	}
	if d.One(ctx, "SELECT id FROM aime_card WHERE access_code = '01035000000000098712'") != nil {
		t.Fatal("card created while registration is blocked")
	}
}
