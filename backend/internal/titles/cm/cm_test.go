package cm

import (
	"bytes"
	"compress/zlib"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

func newTestServer(t *testing.T, yaml string) http.Handler {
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
	s, err := New(&title.Env{Core: core, CfgDir: dir})
	if err != nil {
		t.Fatal(err)
	}
	rt := router.New(nil)
	for _, r := range s.Routes() {
		rt.Add(r)
	}
	return rt
}

func call(t *testing.T, h http.Handler, path string, body []byte) (int, []byte) {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("POST", path, bytes.NewReader(body)))
	out := rec.Body.Bytes()
	if rec.Code == 200 {
		zr, err := zlib.NewReader(bytes.NewReader(out))
		if err != nil {
			t.Fatalf("%s: response not zlib: %v", path, err)
		}
		out, _ = io.ReadAll(zr)
	}
	return rec.Code, out
}

func z(s string) []byte {
	var b bytes.Buffer
	w := zlib.NewWriter(&b)
	w.Write([]byte(s))
	w.Close()
	return b.Bytes()
}

func TestGameConnectAndSettings(t *testing.T) {
	h := newTestServer(t, "version:\n  1:\n    ongeki: 1.45.01\n    chuni: 2.25.00\n    maimai: 1.45.00\n")
	code, body := call(t, h, "/SDED/135/GetGameConnectApi", z("{}"))
	want := `{"length":3,"gameConnectList":[{"modelKind":0,"type":1,"titleUri":"http://example.test:8080/SDHD/225/ChuniServlet/"},{"modelKind":1,"type":1,"titleUri":"http://example.test:8080/SDEZ/145/Maimai2Servlet/"},{"modelKind":2,"type":1,"titleUri":"http://example.test:8080/SDDT/145/"}]}`
	if code != 200 || string(body) != want {
		t.Fatalf("connect: %d %s", code, body)
	}
	_, body = call(t, h, "/SDED/135/GetGameSettingApi", z("{}"))
	o, err := jsonx.DecodeObj(body)
	if err != nil {
		t.Fatal(err)
	}
	gs := o.Obj("gameSetting")
	if gs.Str("dataVersion") != "1.35.00" || gs.Str("chuniCmVersion") != "2.25.00" || len(gs.Str("rebootStartTime")) != 19 {
		t.Fatalf("settings: %s", body)
	}
	if got := jsonx.Dumps(o.Keys()); got != `["gameSetting","isDumpUpload","isAou"]` {
		t.Fatalf("keys %s", got)
	}
}

func TestDefaultsFallbacksAndErrors(t *testing.T) {
	h := newTestServer(t, "")
	// v130 uses the base version and the default version map.
	_, body := call(t, h, "/SDED/130/GetGameSettingApi", z("{}"))
	o, _ := jsonx.DecodeObj(body)
	if o.Obj("gameSetting").Str("dataVersion") != "1.30.00" || o.Obj("gameSetting").Str("ongekiCmVersion") != "1.30.01" {
		t.Fatalf("base settings: %s", body)
	}
	_, body = call(t, h, "/SDED/130/GetClientBookkeepingApi", z(`{"placeId": "123"}`))
	if string(body) != `{"placeId":"123","length":0,"clientBookkeepingList":[]}` {
		t.Fatalf("bookkeeping: %s", body)
	}
	_, body = call(t, h, "/SDED/130/UpsertClientSettingApi", z(`{}`))
	if string(body) != `{"returnCode":1,"apiName":"UpsertClientSettingApi"}` {
		t.Fatalf("upsert setting: %s", body)
	}
	_, body = call(t, h, "/SDED/130/NoSuchApi", z(`{}`))
	if string(body) != `{"returnCode": 1}` {
		t.Fatalf("unhandled: %s", body)
	}
	_, body = call(t, h, "/SDED/130/GetGameSettingApi", []byte("not zlib"))
	if string(body) != `{"stat": "0"}` {
		t.Fatalf("bad zlib: %s", body)
	}
	if code, _ := call(t, h, "/SDED/130/GetClientBookkeepingApi", z(`{}`)); code != 500 {
		t.Fatalf("missing placeId: %d", code)
	}
	if code, _ := call(t, h, "/SDED/abc/GetGameSettingApi", z(`{}`)); code != 404 {
		t.Fatalf("non-int version: %d", code)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/SDED/130/GetGameSettingApi", nil))
	if rec.Code != 405 {
		t.Fatalf("GET: %d", rec.Code)
	}
}

func TestHTTPS(t *testing.T) {
	dir := t.TempDir()
	yaml := "server:\n  use_https: true\nversion:\n  1:\n    ongeki: 1.45.01\n    chuni: 2.25.00\n    maimai: 1.45.00\n"
	if err := os.WriteFile(filepath.Join(dir, ConfigName), []byte(yaml), 0o644); err != nil {
		t.Fatal(err)
	}
	core := config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{
			"hostname":       "allnet.example.com",
			"title_hostname": "title.example.com",
			"port":           8080,
			"is_using_proxy": true,
			"proxy_port_ssl": 443,
			"log_dir":        dir,
		},
	}))
	s, err := New(&title.Env{Core: core, CfgDir: dir})
	if err != nil {
		t.Fatal(err)
	}
	uri, host := s.AllnetInfo(GameCode, 135, "A69E01A8888")
	if uri != "https://title.example.com/SDED/135/" || host != "" {
		t.Fatalf("AllnetInfo = (%q, %q)", uri, host)
	}
	rt := router.New(nil)
	for _, r := range s.Routes() {
		rt.Add(r)
	}
	code, body := call(t, rt, "/SDED/135/GetGameConnectApi", z("{}"))
	want := `{"length":3,"gameConnectList":[{"modelKind":0,"type":1,"titleUri":"https://title.example.com/SDHD/225/ChuniServlet/"},{"modelKind":1,"type":1,"titleUri":"https://title.example.com/SDEZ/145/Maimai2Servlet/"},{"modelKind":2,"type":1,"titleUri":"https://title.example.com/SDDT/145/"}]}`
	if code != 200 || string(body) != want {
		t.Fatalf("connect: %d %s", code, body)
	}
}
