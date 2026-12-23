package server

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/allnet"
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// fakeTitle is a title servlet serving SDBT.
type fakeTitle struct{ core *config.Core }

func (f *fakeTitle) Routes() []router.Route {
	return []router.Route{router.R("/SDBT/{version}/{endpoint}", func(w http.ResponseWriter, r *http.Request) {
		httpx.Text(w, 200, "title "+r.PathValue("version")+" "+r.PathValue("endpoint"))
	}, "POST")}
}
func (f *fakeTitle) Setup() error { return nil }
func (f *fakeTitle) AllnetInfo(code string, ver int, keychip string) (string, string) {
	return title.DefaultAllnetInfo(f.core, code, ver)
}

func testCore(t *testing.T, extra map[string]any) *config.Core {
	server := map[string]any{
		"log_dir": t.TempDir(), "hostname": "10.0.0.5", "port": 8080, "is_develop": false,
		"allow_unregistered_serials": false,
	}
	m := map[string]any{"server": server, "chimedb": map[string]any{"enable": false}}
	for k, v := range extra {
		if sub, ok := v.(map[string]any); ok {
			if cur, ok := m[k].(map[string]any); ok {
				for kk, vv := range sub {
					cur[kk] = vv
				}
				continue
			}
		}
		m[k] = v
	}
	return config.NewCore(config.FromMap("core", m))
}

func testEnv(t *testing.T, cfg *config.Core, withDB bool) *title.Env {
	env := &title.Env{Core: cfg, CfgDir: t.TempDir()}
	if !withDB {
		// Constructors only need the logger; no query runs in these tests.
		env.Data = store.New(&db.DB{Log: logging.Nop()}, cfg)
		return env
	}
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	d, err := db.OpenDSN(context.Background(), dsn, logging.New("", "", "Database", logging.Info))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.MigrateUp(context.Background(), 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	env.DB = d
	env.Data = store.New(d, cfg)
	return env
}

func registry(cfg *config.Core) *title.Registry {
	return &title.Registry{Servlets: map[string]title.Servlet{"SDBT": &fakeTitle{cfg}}, Codes: []string{"SDBT"}}
}

func do(h http.Handler, method, path, body string, hdr map[string]string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	for k, v := range hdr {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestMainRouteOrder(t *testing.T) {
	cfg := testCore(t, map[string]any{
		"billing": map[string]any{"standalone": false},
		"allnet":  map[string]any{"allow_online_updates": true},
		"chimedb": map[string]any{"enable": true, "key": "k"},
	})
	env := testEnv(t, cfg, false)
	m, err := NewMain(env, registry(cfg), logging.Nop())
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"POST /mucha_front/boardauth.do", "POST /mucha_front/updatacheck.do", "POST /mucha_front/downloadstate.do",
		"GET,HEAD /robots.txt",
		"POST /request", "POST /request/",
		"GET,POST,HEAD /sys/servlet/PowerOn", "GET,POST,HEAD /net/initialize", "GET,POST,HEAD /sys/servlet/DownloadOrder",
		"GET,POST,HEAD /net/delivery/instruction", "GET,POST,HEAD /sys/servlet/LoaderStateRecorder", "GET,POST,HEAD /sys/servlet/Alive",
		"GET,HEAD /naomitest.html", "POST /report-api/Report", "GET,HEAD /dl/ini/{file:str}",
		"POST /wc_aime/api/alive_check", "POST /qrcode/api/alive_check", "POST /wc_aime/api/get_data",
		"POST //{model:str}/{module:str}/{method:str}", "POST /",
		"GET,HEAD /", "POST /SDBT/{version}/{endpoint}",
	}
	got := m.Router.Routes()
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("routes:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}

	if w := do(m.Router, "GET", "/robots.txt", "", nil); w.Body.String() != RobotsTxt || w.Header().Get("Content-Type") != "text/plain; charset=utf-8" {
		t.Fatalf("robots: %q %q", w.Body.String(), w.Header().Get("Content-Type"))
	}
	if w := do(m.Router, "GET", "/", "", nil); w.Body.String() != "Service OK" {
		t.Fatalf("dummy: %q", w.Body.String())
	}
	if w := do(m.Router, "POST", "/SDBT/130/ping", "", nil); w.Body.String() != "title 130 ping" {
		t.Fatalf("title route: %q", w.Body.String())
	}
	if w := do(m.Router, "POST", "/wc_aime/api/alive_check", "", nil); w.Body.String() != "alive" {
		t.Fatalf("chimedb alive: %q", w.Body.String())
	}
	if w := do(m.Router, "POST", "/mucha_front/downloadstate.do", "gameCd=SDBT", nil); w.Body.String() != "RESULTS=001" {
		t.Fatalf("dlstate: %q", w.Body.String())
	}
	if w := do(m.Router, "GET", "/naomitest.html", "", nil); w.Body.String() != "naomi ok" {
		t.Fatalf("naomitest: %q", w.Body.String())
	}
}

func TestStandaloneDefaults(t *testing.T) {
	// Defaults: billing standalone, allnet in the main app, chimedb off.
	cfg := testCore(t, nil)
	env := testEnv(t, cfg, false)
	m, err := NewMain(env, registry(cfg), logging.Nop())
	if err != nil {
		t.Fatal(err)
	}
	if m.Billing != nil || m.Allnet == nil || m.Chimedb != nil {
		t.Fatalf("billing %v allnet %v chimedb %v", m.Billing, m.Allnet, m.Chimedb)
	}
	if w := do(m.Router, "POST", "/request", "", nil); w.Code != 404 {
		t.Fatalf("billing route present in main app: %d", w.Code)
	}
	b, _ := NewBillingApp(env, logging.Nop())
	if got := strings.Join(b.Router.Routes(), ","); got != "POST /request,POST /request/" {
		t.Fatal(got)
	}
	a, _ := NewAllnetApp(env, registry(cfg), logging.Nop())
	want := "GET,POST,HEAD /sys/servlet/PowerOn,GET,POST,HEAD /sys/servlet/DownloadOrder,GET,POST,HEAD /sys/servlet/LoaderStateRecorder,GET,POST,HEAD /sys/servlet/Alive,GET,HEAD /naomitest.html"
	if got := strings.Join(a.Router.Routes(), ","); got != want {
		t.Fatal(got)
	}
}

func TestChimedbKeyMissing(t *testing.T) {
	cfg := testCore(t, map[string]any{"chimedb": map[string]any{"enable": true}})
	if _, err := NewMain(testEnv(t, cfg, false), registry(cfg), logging.Nop()); err == nil {
		t.Fatal("expected an error without chimedb.key")
	}
}

// TestPowerOnDFI registers an arcade and a machine, then authenticates it
// through the main router with a DFI (zlib + base64) request.
func TestPowerOnDFI(t *testing.T) {
	cfg := testCore(t, nil)
	env := testEnv(t, cfg, true)
	ctx := context.Background()
	const serial = "A69E01A9871"
	env.DB.Run(ctx, "DELETE FROM machine WHERE serial LIKE 'A69E01A9871%'")
	env.DB.Run(ctx, "DELETE FROM arcade WHERE name = 'PowerOn Test Arcade'")
	name := "PowerOn Test Arcade"
	arcadeID, ok := env.Data.Arcade.CreateArcade(ctx, &name, nil, "JPN", 0, "Tokyo", "Shibuya", 13)
	if !ok {
		t.Fatal("create arcade")
	}
	game := "SDBT"
	machineID, ok := env.Data.Arcade.CreateMachine(ctx, arcadeID, serial, nil, &game, false, nil)
	if !ok {
		t.Fatal("create machine")
	}
	t.Cleanup(func() {
		env.DB.Run(ctx, "DELETE FROM event_log WHERE machine = $1", machineID)
		env.DB.Run(ctx, "DELETE FROM machine WHERE id = $1", machineID)
		env.DB.Run(ctx, "DELETE FROM arcade WHERE id = $1", arcadeID)
	})

	m, err := NewMain(env, registry(cfg), logging.Nop())
	if err != nil {
		t.Fatal(err)
	}
	req := "game_id=SDBT&ver=1.30&serial=" + serial + "&ip=192.168.1.10&firm_ver=60001&boot_ver=0000&encode=UTF-8&format_ver=3&hops=1&token=9876"
	w := do(m.Router, "POST", "/sys/servlet/PowerOn", string(allnet.ToDfi(req+"\r\n")), map[string]string{
		"Pragma": "DFI", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ALL.Net_PC_Win2/ver1.0",
	})
	if w.Code != 200 || w.Header().Get("Pragma") != "DFI" {
		t.Fatalf("status %d pragma %q body %q", w.Code, w.Header().Get("Pragma"), w.Body.String())
	}
	raw, _ := io.ReadAll(w.Body)
	if !strings.HasSuffix(string(raw), "\r\n") {
		t.Fatalf("missing CRLF: %q", raw)
	}
	plain, err := allnet.FromDfi([]byte(strings.TrimSuffix(string(raw), "\r\n")))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(plain, "\n") {
		t.Fatalf("missing LF: %q", plain)
	}
	var keys []string
	vals := map[string]string{}
	for _, kv := range strings.Split(strings.TrimSuffix(plain, "\n"), "&") {
		k, v, _ := strings.Cut(kv, "=")
		keys = append(keys, k)
		vals[k] = v // sent unquoted: spaces as "+", "+" as is
	}
	wantKeys := "stat,uri,host,place_id,name,nickname,region0,region_name0,region_name1,region_name2,region_name3,setting,country,allnet_id,client_timezone,utc_time,res_ver,token"
	if strings.Join(keys, ",") != wantKeys {
		t.Fatalf("keys %s\nwant %s", strings.Join(keys, ","), wantKeys)
	}
	want := map[string]string{
		"stat": "1", "uri": "http://10.0.0.5:8080/SDBT/130/", "host": "",
		"place_id": fmt.Sprintf("%04X", arcadeID), "name": "PowerOn+Test+Arcade", "nickname": "PowerOn+Test+Arcade",
		"region0": "13", "region_name0": "Tokyo", "region_name1": "JPN", "region_name2": "Shibuya", "region_name3": "",
		"setting": "1", "country": "JPN", "allnet_id": fmt.Sprint(machineID), "client_timezone": "+0900",
		"res_ver": "3", "token": "9876",
	}
	for k, v := range want {
		if vals[k] != v {
			t.Errorf("%s = %q, want %q", k, vals[k], v)
		}
	}
	if len(vals["utc_time"]) != len("2006-01-02T15:04:05Z") {
		t.Errorf("utc_time %q", vals["utc_time"])
	}
	t.Logf("response: %s", plain)

	row := env.DB.One(ctx, "SELECT type, arcade, machine, game, version FROM event_log WHERE machine = $1 ORDER BY id DESC LIMIT 1", machineID)
	if row == nil || row.Str("type") != "ALLNET_AUTH_SUCCESS" || row.Int("arcade") != arcadeID || row.Str("game") != "SDBT" || row.Str("version") != "1.30" {
		t.Fatalf("event row %v", row)
	}

	// Same machine, wrong game: stat -1 (bad_game) as plain text, never DFI.
	req2 := strings.Replace(req, "SDBT", "SDHD", 1)
	w = do(m.Router, "POST", "/sys/servlet/PowerOn", string(allnet.ToDfi(req2)), map[string]string{
		"Pragma": "DFI", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ALL.Net_PC_Win2/ver1.0",
	})
	if !strings.HasPrefix(w.Body.String(), "stat=-1&") || w.Header().Get("Pragma") != "" {
		t.Fatalf("bad game: %q", w.Body.String())
	}

	// Unknown serial with allow_unregistered_serials off: stat -2.
	req3 := strings.Replace(req, serial, "A69E01A9870", 1)
	w = do(m.Router, "POST", "/sys/servlet/PowerOn", req3, map[string]string{
		"Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ALL.Net_PC_Win2/ver1.0",
	})
	if !strings.HasPrefix(w.Body.String(), "stat=-2&") {
		t.Fatalf("unknown serial: %q", w.Body.String())
	}
}
