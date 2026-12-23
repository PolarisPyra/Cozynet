package eamuse

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse/eaapi"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

const testModel = "TST:J:A:A:2022091200"

type testHandler struct{ Base }

func (h *testHandler) HandleTestPanic(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	panic("boom")
}

func (h *testHandler) HandleTestError(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return nil, errors.New("bad")
}

func (h *testHandler) HandleTestWrapped(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("response", "x", "1").Append(eaapi.V("test", "status", "5")), nil
}

type testDispatcher struct{ env *title.Env }

func (d *testDispatcher) GameVersion(p *Protocol) int {
	switch {
	case p.Model.Ext < 2020000000:
		return -1
	case p.Model.Ext > 2030000000:
		return -2
	}
	return 1
}

func (d *testDispatcher) Dispatch(ctx context.Context, p *Protocol, ver int) (*eaapi.Node, error) {
	h := &testHandler{Base{Core: d.env.Core, Data: d.env.Data, Log: logging.Nop(), Proto: p, Game: "TST", Version: ver,
		ExtraServices: []Service{{"local", ""}, {"lobby", "http://lobby/"}}}}
	h.Self = h
	n, found, err := Call(ctx, h, p)
	if !found {
		return nil, nil
	}
	return n, err
}

func testEnv(t *testing.T, core map[string]any, withDB bool) *title.Env {
	server := map[string]any{"log_dir": t.TempDir(), "hostname": "10.0.0.5", "port": 8080, "is_develop": false}
	m := map[string]any{"server": server, "eamuse": map[string]any{}}
	for k, v := range core {
		for kk, vv := range v.(map[string]any) {
			m[k].(map[string]any)[kk] = vv
		}
	}
	cfg := config.NewCore(config.FromMap("core", m))
	env := &title.Env{Core: cfg, CfgDir: t.TempDir()}
	if !withDB {
		env.Data = store.New(&db.DB{Log: logging.Nop()}, cfg)
		return env
	}
	dsn := os.Getenv("DIANA_TEST_PG")
	if dsn == "" {
		t.Skip("DIANA_TEST_PG not set")
	}
	d, err := db.OpenDSN(context.Background(), dsn, logging.Nop())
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

func testServer(t *testing.T, env *title.Env) *router.Router {
	s, err := New(env)
	if err != nil {
		t.Fatal(err)
	}
	s.dispatchers["TST"] = &testDispatcher{env}
	rt := router.New(logging.Nop())
	rt.Add(s.Routes()...)
	return rt
}

// call builds <call model srcid><module method attrs...>children</module></call>.
func call(pcbid, method string, attrs []string, children ...*eaapi.Node) *eaapi.Node {
	mod, meth, _ := strings.Cut(method, ".")
	root := eaapi.V("call", "model", testModel)
	if pcbid != "" {
		root.Set("srcid", pcbid)
	}
	root.Set("tag", "tag1")
	n := eaapi.V(mod, append([]string{"method", meth}, attrs...)...)
	n.Append(children...)
	return root.Append(n)
}

type reply struct {
	code int
	hdr  http.Header
	raw  []byte
	root *eaapi.Node
}

func post(t *testing.T, h http.Handler, path string, body []byte, hdr map[string]string) reply {
	t.Helper()
	r := httptest.NewRequest("POST", path, bytes.NewReader(body))
	for k, v := range hdr {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	raw, _ := io.ReadAll(w.Body)
	out := reply{code: w.Code, hdr: w.Header(), raw: raw}
	if w.Code == 200 && hdr["x-eamuse-info"] == "" {
		root, _, err := eaapi.Decode(raw)
		if err != nil {
			t.Fatalf("%s: decode reply: %v (%x)", path, err, raw)
		}
		out.root = root
	}
	return out
}

func send(t *testing.T, h http.Handler, req *eaapi.Node) reply {
	t.Helper()
	b, err := eaapi.Encode(req, eaapi.EncShiftJIS)
	if err != nil {
		t.Fatal(err)
	}
	mod := req.Children[0]
	return post(t, h, "//"+req.Attr("model")+"/"+mod.Name+"/"+mod.Attr("method"), b, nil)
}

func TestHandlerName(t *testing.T) {
	for in, want := range map[string]string{
		"services.get": "HandleServicesGet", "player24.read_score": "HandlePlayer24ReadScore",
		"lobby24.getList": "HandleLobby24GetList", "cardmng.getrefid": "HandleCardmngGetrefid",
	} {
		if got := HandlerName(in); got != want {
			t.Errorf("%s: %s, want %s", in, got, want)
		}
	}
}

func TestFaults(t *testing.T) {
	h := testServer(t, testEnv(t, nil, false))
	fault := func(r reply) string {
		t.Helper()
		if r.root == nil || r.root.Name != "response" {
			t.Fatalf("no response: %x", r.raw)
		}
		return r.root.Attr("fault")
	}
	if f := fault(post(t, h, "//"+testModel+"/pcbtracker/alive", []byte("garbage"), nil)); f != eaapi.FaultMalformedRequest {
		t.Errorf("garbage: %q", f)
	}
	b, _ := eaapi.Encode(call("PCB", "pcbtracker.alive", nil), eaapi.EncShiftJIS)
	if f := fault(post(t, h, "//TST:J:A:A/pcbtracker/alive", b, nil)); f != eaapi.FaultMalformedRequest {
		t.Errorf("no datecode: %q", f)
	}
	if f := fault(post(t, h, "//ZZZ:J:A:A:2022091200/pcbtracker/alive", b, nil)); f != eaapi.FaultGameUnsupported {
		t.Errorf("unknown game: %q", f)
	}
	if f := fault(post(t, h, "//TST:J:A:A:2010010100/pcbtracker/alive", b, nil)); f != eaapi.FaultGameOld {
		t.Errorf("old: %q", f)
	}
	if f := fault(post(t, h, "//TST:J:A:A:2040010100/pcbtracker/alive", b, nil)); f != eaapi.FaultGameUnsupported {
		t.Errorf("new: %q", f)
	}
	for _, m := range []string{"test.panic", "test.error"} {
		if f := fault(send(t, h, call("PCB", m, nil))); f != eaapi.FaultBadGame {
			t.Errorf("%s: %q", m, f)
		}
	}
	r := send(t, h, call("PCB", "nothing.here", nil))
	if r.root.Attr("fault") != "" || r.root.Child("nothing") == nil || len(r.root.Attrs) != 0 {
		t.Errorf("empty response: %s", r.root)
	}
}

func TestAliveAndWrapping(t *testing.T) {
	h := testServer(t, testEnv(t, nil, false))
	r := send(t, h, call("PCB01", "pcbtracker.alive", nil))
	if r.hdr.Get("x-compress") != "none" {
		t.Errorf("x-compress %q", r.hdr.Get("x-compress"))
	}
	if r.root.Attr("dstid") != "PCB01" {
		t.Errorf("dstid: %s", r.root)
	}
	pt := r.root.Child("pcbtracker")
	if pt.Attr("ecenable") != "1" || pt.Attr("status") != "0" || pt.Attr("time") == "" {
		t.Errorf("alive: %s", r.root)
	}
	// No srcid: no dstid on the wrapper.
	if r := send(t, h, call("", "pcbtracker.alive", nil)); len(r.root.Attrs) != 0 {
		t.Errorf("no srcid: %s", r.root)
	}
	// A handler's own response node gets dstid but keeps its children.
	r = send(t, h, call("PCB01", "test.wrapped", nil))
	if r.root.Attr("dstid") != "PCB01" || r.root.Attr("x") != "1" || r.root.Child("test").Attr("status") != "5" {
		t.Errorf("wrapped: %s", r.root)
	}
}

func TestTextAndQueryRoute(t *testing.T) {
	h := testServer(t, testEnv(t, nil, false))
	body := []byte(`<?xml version="1.0" encoding="SHIFT_JIS"?><call model="` + testModel + `" srcid="PCB02"><pcbtracker method="alive"/></call>`)
	r := httptest.NewRequest("POST", "/?model="+testModel+"&f=pcbtracker.alive", bytes.NewReader(body))
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if !strings.HasPrefix(w.Body.String(), "<?xml") || !strings.Contains(w.Body.String(), `dstid="PCB02"`) {
		t.Fatalf("text reply: %q", w.Body.String())
	}
	b, _ := eaapi.Encode(call("PCB02", "pcbtracker.alive", nil), eaapi.EncShiftJIS)
	rr := post(t, h, "/?model="+testModel+"&module=pcbtracker&method=alive", b, nil)
	if rr.root.Child("pcbtracker") == nil {
		t.Fatalf("query module/method: %s", rr.root)
	}
}

func TestCrypt(t *testing.T) {
	secret := "69d74627d985ee2187161570d08d93b12455035b6df0d8205df5"
	h := testServer(t, testEnv(t, map[string]any{"eamuse": map[string]any{"shared_secret": secret}}, false))
	key, _ := hex.DecodeString(secret)
	info := "1-5f1b2c3d-1234"
	b, _ := eaapi.Encode(call("PCB03", "pcbtracker.alive", nil), eaapi.EncShiftJIS)
	enc, err := eaapi.Crypt(b, info, key)
	if err != nil {
		t.Fatal(err)
	}
	r := post(t, h, "//"+testModel+"/pcbtracker/alive", enc, map[string]string{"x-eamuse-info": info})
	if r.hdr.Get("x-eamuse-info") != info {
		t.Fatalf("info header %q", r.hdr.Get("x-eamuse-info"))
	}
	dec, _ := eaapi.Crypt(r.raw, info, key)
	root, _, err := eaapi.Decode(dec)
	if err != nil || root.Child("pcbtracker") == nil {
		t.Fatalf("crypted reply: %v %x", err, dec)
	}
}

func TestRedactEamuseXML(t *testing.T) {
	in := `<call><cardmng pass="1234" passwd="5678" pin="9999"/><eacoin><passwd __type="str">4321</passwd><pin>0000</pin></eacoin></call>`
	out := redactEamuseXML(in)
	for _, secret := range []string{"1234", "5678", "9999", "4321", "0000"} {
		if strings.Contains(out, secret) {
			t.Errorf("secret %q leaked in redacted XML: %s", secret, out)
		}
	}
}

func TestPinRateLimit(t *testing.T) {
	const cardID int64 = 9999991
	clearPinFailures(cardID)
	t.Cleanup(func() { clearPinFailures(cardID) })

	for i := 0; i < pinMaxFailures; i++ {
		if ok, limited := verifyCardPin(cardID, "1234", "0000"); ok || limited {
			t.Fatalf("attempt %d: ok=%v limited=%v", i, ok, limited)
		}
	}
	// Even the right PIN must be blocked once the limit is reached.
	if ok, limited := verifyCardPin(cardID, "1234", "1234"); ok || !limited {
		t.Fatalf("after limit: ok=%v limited=%v, want false/true", ok, limited)
	}
	clearPinFailures(cardID)
	if ok, limited := verifyCardPin(cardID, "1234", "1234"); !ok || limited {
		t.Fatalf("after reset: ok=%v limited=%v, want true/false", ok, limited)
	}
}

func randHexT(n int) string {
	b := make([]byte, n/2)
	rand.Read(b)
	return strings.ToUpper(hex.EncodeToString(b))
}

// TestCardAndPaseli runs the card registration and PASELI flow against a
// database (DIANA_TEST_PG).
func TestCardAndPaseli(t *testing.T) {
	env := testEnv(t, map[string]any{
		"server": map[string]any{"allow_user_registration": true, "allow_unregistered_serials": false},
		"eamuse": map[string]any{"card_key": "0123456789ABCDEFGHIJKLMN"},
	}, true)
	h := testServer(t, env)
	ctx := context.Background()
	d := env.Data

	uid, ok := d.User.CreateUser(ctx, nil, nil, nil, nil, 1)
	if !ok {
		t.Fatal("user")
	}
	name := "Test Arcade"
	arcade, ok := d.Arcade.CreateArcade(ctx, &name, nil, "JPN", 1, "", "", 3)
	if !ok {
		t.Fatal("arcade")
	}
	d.Arcade.AddArcadeOwner(ctx, arcade, uid, 1)
	pcbid := "01201000" + randHexT(12)
	if _, ok := d.Arcade.CreateMachine(ctx, arcade, "A69E"+randHexT(8), nil, nil, true, &pcbid); !ok {
		t.Fatal("machine")
	}

	// An unknown cabinet is refused before dispatch.
	if r := send(t, h, call("0120100000000000000000", "services.get", nil)); r.root.Attr("fault") != eaapi.FaultEARegistrationNeeded {
		t.Fatalf("unregistered: %s", r.root)
	}

	r := send(t, h, call(pcbid, "services.get", nil))
	sv := r.root.Child("services")
	items := map[string]string{}
	var order []string
	for _, it := range sv.All("item") {
		items[it.Attr("name")] = it.Attr("url")
		order = append(order, it.Attr("name"))
	}
	if strings.Join(order, ",") != "cardmng,dlstatus,eacoin,facility,message,package,pcbevent,pcbtracker,pkglist,posevent,local,lobby,ntp,keepalive" {
		t.Errorf("service order %v", order)
	}
	if items["cardmng"] != "http://10.0.0.5:8080/" || items["local"] != "http://10.0.0.5:8080/" || items["lobby"] != "http://lobby/" {
		t.Errorf("urls %v", items)
	}
	if !strings.Contains(items["keepalive"], "ia=192.0.2.1&") {
		t.Errorf("keepalive %q", items["keepalive"])
	}

	fac := send(t, h, call(pcbid, "facility.get", nil)).root.Child("facility")
	loc := fac.Child("location")
	if v, _ := loc.ChildText("name"); v != name {
		t.Errorf("facility name %q", v)
	}
	if v, _ := loc.ChildText("region"); v != "JP-3" {
		t.Errorf("facility region %q", v)
	}
	if v, _ := loc.ChildText("countryname"); v != "JAPAN" {
		t.Errorf("facility country %q", v)
	}

	// cardtype 2 (FeliCa) cards become 20-digit access codes, which don't fit
	// eamuse_card.access_code (as in Python), so the test uses an E004 pass.
	cardid := "E004" + randHexT(12)
	cm := func(method string, attrs ...string) *eaapi.Node {
		t.Helper()
		return send(t, h, call(pcbid, method, attrs)).root.Child("cardmng")
	}
	if n := cm("cardmng.inquire", "cardid", cardid, "cardtype", "1"); n.Attr("status") != "112" {
		t.Fatalf("inquire unknown: %s", n)
	}
	if n := cm("cardmng.getrefid", "cardid", cardid, "cardtype", "1", "passwd", "12a4"); n.Attr("status") != "116" {
		t.Fatalf("bad pin: %s", n)
	}
	n := cm("cardmng.getrefid", "cardid", cardid, "cardtype", "1", "passwd", "1234")
	refid := n.Attr("refid")
	if len(refid) != 16 || n.Attr("dataid") != refid {
		t.Fatalf("getrefid: %s", n)
	}
	n = cm("cardmng.inquire", "cardid", cardid, "cardtype", "1")
	want := []string{"binded", "dataid", "ecflag", "expired", "extidflag", "newflag", "refid", "status", "useridflag"}
	var got []string
	for _, a := range n.Attrs {
		got = append(got, a.Name)
	}
	if strings.Join(got, ",") != strings.Join(want, ",") || n.Attr("refid") != refid || n.Attr("binded") != "0" || n.Attr("newflag") != "1" {
		t.Fatalf("inquire: %s", n)
	}
	if n := cm("cardmng.authpass", "refid", refid, "pass", "9999"); n.Attr("status") != "116" {
		t.Fatalf("authpass wrong: %s", n)
	}
	if n := cm("cardmng.authpass", "refid", refid, "pass", "1234"); n.Attr("status") != "0" {
		t.Fatalf("authpass: %s", n)
	}
	if n := cm("cardmng.bindmodel", "refid", refid); n.Attr("refid") != refid {
		t.Fatalf("bindmodel: %s", n)
	}

	ea := func(method string, kids ...*eaapi.Node) *eaapi.Node {
		t.Helper()
		return send(t, h, call(pcbid, method, nil, kids...)).root.Child("eacoin")
	}
	if n := ea("eacoin.checkin", eaapi.New("cardid", eaapi.Str, cardid), eaapi.New("passwd", eaapi.Str, "0000")); n.Attr("status") != "116" {
		t.Fatalf("checkin wrong pin: %s", n)
	}
	n = ea("eacoin.checkin", eaapi.New("cardid", eaapi.Str, cardid), eaapi.New("passwd", eaapi.Str, "1234"))
	sess, _ := n.ChildText("sessid")
	if bal, _ := n.ChildInt("balance"); bal != InfinitePaseliBalance || len(sess) != 16 {
		t.Fatalf("checkin: %s", n)
	}
	n = ea("eacoin.consume", eaapi.New("sessid", eaapi.Str, sess), eaapi.New("sequence", eaapi.S16, 1),
		eaapi.New("payment", eaapi.S32, 100), eaapi.New("detail", eaapi.Str, "/eacoin/start"))
	if bal, _ := n.ChildInt("balance"); bal != InfinitePaseliBalance-100 {
		t.Fatalf("consume: %s", n)
	}
	tx := env.DB.One(ctx, `SELECT * FROM paseli_transaction WHERE sesh_id = $1`, sess)
	if tx == nil || tx.Int("ammount") != -100 || tx.Str("detail_readable") != "Start" {
		t.Fatalf("transaction %v", tx)
	}
	ea("eacoin.checkout", eaapi.New("sessid", eaapi.Str, sess))
	n = ea("eacoin.consume", eaapi.New("sessid", eaapi.Str, sess), eaapi.New("sequence", eaapi.S16, 2),
		eaapi.New("payment", eaapi.S32, 100), eaapi.New("detail", eaapi.Str, "x"))
	if st, _ := n.ChildInt("acstatus"); st != 1 {
		t.Fatalf("consume after checkout: %s", n)
	}

	ev := eaapi.V("item")
	ev.Add("name", eaapi.Str, "coin.i")
	ev.Add("value", eaapi.U32, 2)
	send(t, h, call(pcbid, "pcbevent.put", nil, ev))
	row := env.DB.One(ctx, `SELECT * FROM event_log WHERE system = 'eamuse' AND type = 'PCBEVENT' AND ip = '192.0.2.1' ORDER BY id DESC LIMIT 1`)
	if row == nil || row.Str("message") != "2 Coin(s) inserted" || row.Str("game") != "TST" || row.Str("version") != "2022091200" {
		t.Fatalf("event %v", row)
	}
}
