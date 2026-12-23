package allnet

import (
	"bytes"
	"compress/flate"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/x509"
	"encoding/binary"
	"encoding/hex"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

func billingSetup(t *testing.T, withDB bool) (*BillingServlet, *rsa.PrivateKey, *db.DB) {
	dir := t.TempDir()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	keyPath := filepath.Join(dir, "billing.key")
	pemBytes := pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key)})
	if err := os.WriteFile(keyPath, pemBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	cfg := config.NewCore(config.FromMap("core", map[string]any{
		"server":  map[string]any{"log_dir": dir, "allow_unregistered_serials": false},
		"billing": map[string]any{"signing_key": keyPath},
	}))
	d := &db.DB{Log: logging.Nop()}
	if withDB {
		dsn := os.Getenv("DIANA_TEST_PG")
		if dsn == "" {
			t.Skip("DIANA_TEST_PG not set")
		}
		if d, err = db.OpenDSN(context.Background(), dsn, logging.New("", "", "Database", logging.Info)); err != nil {
			t.Fatal(err)
		}
		if _, err := d.MigrateUp(context.Background(), 0); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Close)
	}
	return NewBilling(cfg, dir, store.New(d, cfg)), key, d
}

func deflateRaw(t *testing.T, s string) []byte {
	var buf bytes.Buffer
	fw, _ := flate.NewWriter(&buf, 6)
	fw.Write([]byte(s))
	fw.Close()
	return buf.Bytes()
}

func billingPost(b *BillingServlet, body []byte, ct string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("POST", "/request/", bytes.NewReader(body))
	if ct != "" {
		r.Header.Set("Content-Type", ct)
	}
	w := httptest.NewRecorder()
	b.HandleBillingRequest(w, r)
	return w
}

func billingBody(serial, playcnt string) string {
	return "keychipid=" + serial + "&functype=0&gameid=SDBT&gamever=1.30&boardid=ABLN1234567&tenpoip=192.168.1.10" +
		"&libalibver=1.110&datamax=4096&billingtype=1&protocolver=1.000&operatingfix=0&traceleft=0&requestno=7" +
		"&datesync=0&timezone=%2B0900&date=20240102030405&crcerrcnt=0&memrepair=0&playcnt=" + playcnt +
		"&playlimit=1024&nearfull=512\r\n" +
		"rn=1&sn=2&tt=0&dt=20240102030405&gv=1.30&pc=1&pl=1&ic=0&in=0&kk=0&playerno=1\r\n"
}

func TestBillingNoDB(t *testing.T) {
	b, _, _ := billingSetup(t, false)
	// Missing fields: result=5 after the signing key is loaded.
	w := billingPost(b, deflateRaw(t, "keychipid=A69E01A8888&functype=x\r\n"), "application/octet-stream")
	if w.Code != 200 || w.Body.String() != "result=5&linelimit=&message=field is missing or formatting is incorrect\r\n" {
		t.Fatalf("%d %q", w.Code, w.Body.String())
	}
	// A body that is not ASCII cannot be parsed: empty 200.
	w = billingPost(b, []byte("keychipid=\xff"), "")
	if w.Code != 200 || w.Body.Len() != 0 {
		t.Fatalf("%d %q", w.Code, w.Body.String())
	}
	// Missing signing key: 500.
	b.Cfg = config.NewCore(config.FromMap("core", map[string]any{"billing": map[string]any{"signing_key": "/nonexistent/key"}}))
	if w = billingPost(b, []byte(billingBody("A69E01A8888", "1")), ""); w.Code != 500 {
		t.Fatalf("%d", w.Code)
	}
}

func TestBillingSecurityBoundsAndKeychip(t *testing.T) {
	b, _, _ := billingSetup(t, false)
	// Negative playcnt rejected cleanly with result=5.
	w := billingPost(b, []byte(billingBody("A69E01A8888", "-5")), "")
	if w.Code != 200 || !strings.HasPrefix(w.Body.String(), "result=5&") {
		t.Fatalf("negative playcnt: %d %q", w.Code, w.Body.String())
	}
	// Huge playcnt (> uint32) rejected cleanly with result=5.
	w = billingPost(b, []byte(billingBody("A69E01A8888", "9223372036854775807")), "")
	if w.Code != 200 || !strings.HasPrefix(w.Body.String(), "result=5&") {
		t.Fatalf("huge playcnt: %d %q", w.Code, w.Body.String())
	}
	// Wildcard/malformed serial rejected before DB lookup when allow_unregistered_serials is false.
	w = billingPost(b, []byte(billingBody("%%%%%%%%%%%", "10")), "")
	if w.Code != 200 || w.Body.String() != "result=1&requestno=7&message=Keychip Serial bad\r\n" {
		t.Fatalf("malformed serial: %d %q", w.Code, w.Body.String())
	}
}

func TestDlorderIniPathValidation(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "SDBT-130-app.ini"), []byte("[app]\nver=130\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "secret.txt"), []byte("nope"), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg := config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{"log_dir": dir},
		"allnet": map[string]any{"allow_online_updates": true, "update_cfg_folder": dir},
	}))
	s := New(cfg, dir, store.New(&db.DB{Log: logging.Nop()}, cfg), nil)

	for _, bad := range []string{"../etc/passwd", "..%2Fsecret.ini", "secret.txt", "a/b.ini", ""} {
		r := httptest.NewRequest("GET", "/dl/ini/x", nil)
		r.SetPathValue("file", bad)
		w := httptest.NewRecorder()
		s.HandleDlorderIni(w, r)
		if w.Code != http.StatusNotFound {
			t.Errorf("file %q: got status %d, want 404", bad, w.Code)
		}
	}

	// Empty UpdateCfgFolder must return 404 even for valid-looking .ini name.
	sEmpty := New(config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{"log_dir": dir},
		"allnet": map[string]any{"allow_online_updates": true},
	})), dir, store.New(&db.DB{Log: logging.Nop()}, cfg), nil)
	r := httptest.NewRequest("GET", "/dl/ini/SDBT-130-app.ini", nil)
	r.SetPathValue("file", "SDBT-130-app.ini")
	w := httptest.NewRecorder()
	sEmpty.HandleDlorderIni(w, r)
	if w.Code != http.StatusNotFound {
		t.Fatalf("empty folder: got %d, want 404", w.Code)
	}
}

func checkSig(t *testing.T, pub *rsa.PublicKey, n uint32, serial, sigHex string) {
	t.Helper()
	sig, err := hex.DecodeString(sigHex)
	if err != nil || sigHex != strings.ToLower(sigHex) {
		t.Fatalf("bad hex %q", sigHex)
	}
	msg := binary.LittleEndian.AppendUint32(nil, n)
	h := sha1.Sum(append(msg, serial...))
	if err := rsa.VerifyPKCS1v15(pub, crypto.SHA1, h[:], sig); err != nil {
		t.Fatalf("signature for %d: %v", n, err)
	}
}

func TestBillingRequest(t *testing.T) {
	b, key, d := billingSetup(t, true)
	ctx := context.Background()
	const serial = "A69E01A9872"
	d.Run(ctx, "DELETE FROM machine WHERE serial LIKE 'A69E01A9872%'")
	name := "Billing Test Arcade"
	arcadeID, ok := b.Data.Arcade.CreateArcade(ctx, &name, nil, "JPN", 0, "", "", 1)
	if !ok {
		t.Fatal("create arcade")
	}
	machineID, ok := b.Data.Arcade.CreateMachine(ctx, arcadeID, serial, nil, nil, false, nil)
	if !ok {
		t.Fatal("create machine")
	}
	t.Cleanup(func() {
		d.Run(ctx, "DELETE FROM event_log WHERE machine = $1", machineID)
		d.Run(ctx, "DELETE FROM machine WHERE id = $1", machineID)
		d.Run(ctx, "DELETE FROM arcade WHERE id = $1", arcadeID)
	})

	w := billingPost(b, deflateRaw(t, billingBody(serial, "10")), "application/octet-stream")
	body := w.Body.String()
	if w.Code != 200 || !strings.HasSuffix(body, "\r\n") {
		t.Fatalf("%d %q", w.Code, body)
	}
	var keys []string
	vals := map[string]string{}
	for _, kv := range strings.Split(strings.TrimSuffix(body, "\r\n"), "&") {
		k, v, _ := strings.Cut(kv, "=")
		keys = append(keys, k)
		vals[k] = v
	}
	if got := strings.Join(keys, ","); got != "result,requestno,traceerase,fixinterval,fixlogcnt,playlimit,playlimitsig,playhistory,nearfull,nearfullsig,linelimit,protocolver" {
		t.Fatal(got)
	}
	want := map[string]string{"result": "0", "requestno": "7", "traceerase": "1", "fixinterval": "120", "fixlogcnt": "100",
		"playlimit": "1024", "playhistory": "000000/0:000000/0:000000/0", "nearfull": "66048", "linelimit": "100", "protocolver": "1.000"}
	for k, v := range want {
		if vals[k] != v {
			t.Errorf("%s = %q, want %q", k, vals[k], v)
		}
	}
	checkSig(t, &key.PublicKey, 1024, serial, vals["playlimitsig"])
	checkSig(t, &key.PublicKey, 66048, serial, vals["nearfullsig"])
	row := d.One(ctx, "SELECT system, type, arcade, game, version, details FROM event_log WHERE machine = $1 ORDER BY id DESC LIMIT 1", machineID)
	if row == nil || row.Str("type") != "BILLING_CHECKIN_OK" || row.Str("system") != "billing" || row.Str("version") != "1.3" {
		t.Fatalf("event %v", row)
	}

	// Play count above the limit: the limit grows in 1024 steps.
	w = billingPost(b, []byte(billingBody(serial, "2050")), "")
	if !strings.Contains(w.Body.String(), "&playlimit=3072&") || !strings.Contains(w.Body.String(), "&nearfull=68096&") {
		t.Fatalf("%q", w.Body.String())
	}

	// Unknown keychip.
	w = billingPost(b, []byte(billingBody("A69E01A9873", "1")), "")
	if w.Body.String() != "result=1&requestno=7&message=Keychip Serial bad\r\n" {
		t.Fatalf("%q", w.Body.String())
	}
	_ = http.StatusOK
}
