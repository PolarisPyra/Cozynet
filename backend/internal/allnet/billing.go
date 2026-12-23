package allnet

import (
	"crypto"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/x509"
	"encoding/binary"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"sync"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// BillingServlet is core/allnet.py BillingServlet.
type BillingServlet struct {
	Cfg    *config.Core
	CfgDir string
	Data   *store.Data
	Log    *logging.Logger

	keyMu   sync.Mutex
	keyPath string
	key     *rsa.PrivateKey
}

func (b *BillingServlet) signingKey() (*rsa.PrivateKey, error) {
	path := b.Cfg.Billing.SigningKey()
	b.keyMu.Lock()
	defer b.keyMu.Unlock()
	if b.key != nil && b.keyPath == path {
		return b.key, nil
	}
	k, err := loadSigningKey(path)
	if err != nil {
		return nil, err
	}
	b.keyPath = path
	b.key = k
	return k, nil
}

// NewBilling builds the servlet. The Python logger level was
// allnet.loglevel and coloredlogs lowered it to billing.loglevel when that
// was lower, so the effective level is the lower of the two.
func NewBilling(cfg *config.Core, cfgDir string, data *store.Data) *BillingServlet {
	lv := cfg.Allnet.Loglevel()
	if b := cfg.Billing.Loglevel(); b < lv {
		lv = b
	}
	return &BillingServlet{Cfg: cfg, CfgDir: cfgDir, Data: data,
		Log: logging.New(cfg.Server.LogDir(), "billing", "Billing", lv)}
}

// Startup is BillingServlet.startup.
func (b *BillingServlet) Startup() {
	port := b.Cfg.Server.Port()
	if b.Cfg.Billing.Standalone() {
		port = b.Cfg.Billing.Port()
	}
	b.Log.Infof("Ready on port %d", port)
}

// Routes are the routes of app_billing.
func (b *BillingServlet) Routes() []router.Route {
	return []router.Route{
		router.R("/request", b.HandleBillingRequest, "POST"),
		router.R("/request/", b.HandleBillingRequest, "POST"),
	}
}

// billingReqToDict is BillingServlet.billing_req_to_dict: ASCII only.
func billingReqToDict(data []byte) ([]*jsonx.Obj, error) {
	for i, c := range data {
		if c >= 0x80 {
			return nil, fmt.Errorf("'ascii' codec can't decode byte 0x%02x in position %d: ordinal not in range(128)", c, i)
		}
	}
	return reqToDict(string(data)), nil
}

// The regex datetime.strptime builds for "%Y%m%d%H%M%S".
var billingDTRe = regexp.MustCompile(`^(\d\d\d\d)(1[0-2]|0[1-9]|[1-9])(3[01]|[12]\d|0[1-9]|[1-9]| [1-9])(2[0-3]|[0-1]\d|\d)([0-5]\d|\d)(6[0-1]|[0-5]\d|\d)$`)

// billingStrptime is datetime.strptime(s, BILLING_DT_FORMAT).
func billingStrptime(s string) (time.Time, error) {
	m := billingDTRe.FindStringSubmatch(s)
	if m == nil {
		return time.Time{}, fmt.Errorf("time data %s does not match format '%%Y%%m%%d%%H%%M%%S'", pyRepr(s))
	}
	n := make([]int, 6)
	for i := range n {
		v, _ := strconv.Atoi(trimSpace(m[i+1]))
		n[i] = v
	}
	if n[5] > 59 {
		// strptime accepts 60/61 but datetime() rejects them.
		return time.Time{}, errors.New("second must be in 0..59")
	}
	t := time.Date(n[0], time.Month(n[1]), n[2], n[3], n[4], n[5], 0, time.Local)
	if t.Day() != n[2] || int(t.Month()) != n[1] {
		return time.Time{}, errors.New("day is out of range for month")
	}
	return t, nil
}

func trimSpace(s string) string {
	for len(s) > 0 && s[0] == ' ' {
		s = s[1:]
	}
	return s
}

// billingType is BillingType: A = 1, B = 0.
func billingTypeName(v int64) string {
	if v == 1 {
		return "A"
	}
	return "B"
}

// billingInfo is BillingInfo with the fields the servlet uses.
type billingInfo struct {
	keychipid, gameid    string
	gamever, protocolver float64
	billingtype          int64
	traceleft, requestno int64
	playcnt, playlimit   int64
	nearfull             int64
}

// fieldParser collects the first conversion error like the try block in
// the Python constructors.
type fieldParser struct {
	d   *jsonx.Obj
	err error
}

func (p *fieldParser) str(k string) string {
	if v, ok := p.d.Lookup(k); ok {
		return jsonx.ToStr(v)
	}
	return "None"
}

func (p *fieldParser) int(k string) int64 {
	if p.err != nil {
		return 0
	}
	v, ok := p.d.Lookup(k)
	if !ok {
		p.err = errors.New("TypeError(\"int() argument must be a string, a bytes-like object or a real number, not 'NoneType'\")")
		return 0
	}
	n, ok := pyInt(jsonx.ToStr(v))
	if !ok {
		p.err = fmt.Errorf("ValueError(\"invalid literal for int() with base 10: %s\")", pyRepr(jsonx.ToStr(v)))
	}
	return n
}

func (p *fieldParser) float(k string, def *float64) float64 {
	if p.err != nil {
		return 0
	}
	v, ok := p.d.Lookup(k)
	if !ok {
		if def != nil {
			return *def
		}
		p.err = errors.New("TypeError(\"float() argument must be a string or a real number, not 'NoneType'\")")
		return 0
	}
	f, ok := pyFloat(jsonx.ToStr(v))
	if !ok {
		p.err = fmt.Errorf("ValueError(\"could not convert string to float: %s\")", pyRepr(jsonx.ToStr(v)))
	}
	return f
}

func (p *fieldParser) date(k string) {
	if p.err != nil {
		return
	}
	v, ok := p.d.Lookup(k)
	if !ok {
		p.err = errors.New("TypeError('strptime() argument 1 must be str, not None')")
		return
	}
	if _, err := billingStrptime(jsonx.ToStr(v)); err != nil {
		p.err = fmt.Errorf("ValueError(%s)", pyRepr(err.Error()))
	}
}

func parseBillingInfo(d *jsonx.Obj) (*billingInfo, error) {
	p := &fieldParser{d: d}
	bi := &billingInfo{keychipid: p.str("keychipid")}
	p.int("functype")
	bi.gameid = p.str("gameid")
	bi.gamever = p.float("gamever", nil)
	p.float("libalibver", nil)
	p.int("datamax")
	bi.billingtype = p.int("billingtype")
	if p.err == nil && bi.billingtype != 0 && bi.billingtype != 1 {
		p.err = fmt.Errorf("ValueError('%d is not a valid BillingType')", bi.billingtype)
	}
	bi.protocolver = p.float("protocolver", nil)
	bi.traceleft = p.int("traceleft")
	bi.requestno = p.int("requestno")
	p.date("date")
	p.int("crcerrcnt")
	bi.playcnt = p.int("playcnt")
	bi.playlimit = p.int("playlimit")
	bi.nearfull = p.int("nearfull")
	if p.err != nil {
		return nil, p.err
	}
	if bi.playcnt < 0 || bi.playcnt > 0xFFFFFFFF ||
		bi.playlimit < 0 || bi.playlimit > 0xFFFFFFFF ||
		bi.nearfull < 0 || bi.nearfull > 0xFFFFFFFF {
		return nil, fmt.Errorf("ValueError('billing counters out of uint32 range')")
	}
	for i := 0; i < len(bi.keychipid); i++ {
		if bi.keychipid[i] < 0x20 || bi.keychipid[i] >= 0x7f {
			return nil, fmt.Errorf("ValueError('invalid keychipid characters')")
		}
	}
	return bi, nil
}

// parseTraceData is TraceData and its Charge/Event/Credit subclasses; the
// parsed values are not used by the servlet, only the failure is logged.
func parseTraceData(d *jsonx.Obj) error {
	p := &fieldParser{d: d}
	p.int("rn")
	p.int("sn")
	tt := p.int("tt")
	if p.err == nil && (tt < 0 || tt > 2) {
		p.err = fmt.Errorf("ValueError('%d is not a valid TraceDataType')", tt)
	}
	if p.err != nil {
		return p.err
	}
	dt, ok := d.Lookup("dt")
	if !ok {
		return errors.New("KeyError('dt not present')")
	}
	if jsonx.ToStr(dt) != "20000000000000" {
		p.date("dt")
	}
	zero := 0.0
	p.float("alib", &zero)
	if p.err != nil {
		return p.err
	}
	switch tt {
	case 0:
		p.float("gv", &zero)
		for _, k := range []string{"pc", "pl", "ic", "in", "kk", "playerno"} {
			p.int(k)
		}
	case 2:
		for _, k := range []string{"cct", "cst", "cop", "cr0", "cr1", "cba", "ccr", "cc0", "cc1", "cc2", "cc3", "cc4", "cc5", "cc6", "cc7"} {
			p.int(k)
		}
	}
	return p.err
}

// loadSigningKey is RSA.import_key on the key file: PEM (PKCS#1 or PKCS#8)
// or DER.
func loadSigningKey(path string) (*rsa.PrivateKey, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	der := raw
	if blk, _ := pem.Decode(raw); blk != nil {
		der = blk.Bytes
	}
	if k, err := x509.ParsePKCS1PrivateKey(der); err == nil {
		return k, nil
	}
	k, err := x509.ParsePKCS8PrivateKey(der)
	if err != nil {
		return nil, errors.New("RSA key format is not supported")
	}
	rk, ok := k.(*rsa.PrivateKey)
	if !ok {
		return nil, errors.New("RSA key format is not supported")
	}
	return rk, nil
}

// le32 is int.to_bytes(4, "little"); false where Python raised OverflowError.
func le32(n int64) ([]byte, bool) {
	if n < 0 || n > 0xFFFFFFFF {
		return nil, false
	}
	b := make([]byte, 4)
	binary.LittleEndian.PutUint32(b, uint32(n))
	return b, true
}

func signSHA1(k *rsa.PrivateKey, msg []byte) (string, error) {
	h := sha1.Sum(msg)
	sig, err := rsa.SignPKCS1v15(nil, k, crypto.SHA1, h[:])
	if err != nil {
		return "", err
	}
	return hex.EncodeToString(sig), nil
}

// HandleBillingRequest is BillingServlet.handle_billing_request.
func (b *BillingServlet) HandleBillingRequest(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	reqRaw, err := httpx.Body(r)
	if err != nil {
		internalError(w)
		return
	}
	reqUnzip := reqRaw
	if r.Header.Get("Content-Type") == "application/octet-stream" {
		if reqUnzip, err = inflateRaw(reqRaw); err != nil {
			b.Log.Errorf("Error -3 while decompressing data: %v", err)
			internalError(w)
			return
		}
	}
	reqDict, err := billingReqToDict(reqUnzip)
	requestIP := httpx.ClientIP(r)
	if err != nil {
		b.Log.Errorf("billing_req_to_dict: %v while parsing %q", err, reqUnzip)
		b.Log.Errorf("Failed to parse request %q", reqRaw)
		text(w, "")
		return
	}
	if b.Log.Enabled(logging.Debug) {
		parts := make([]any, len(reqDict))
		for i, d := range reqDict {
			parts[i] = d
		}
		b.Log.Debugf("request %s", pyRepr(parts))
	}

	key, err := b.signingKey()
	if err != nil {
		b.Log.Errorf("Failed to load billing signing key %s: %v", b.Cfg.Billing.SigningKey(), err)
		internalError(w)
		return
	}

	req, err := parseBillingInfo(reqDict[0])
	if err != nil {
		b.Log.Errorf("Billing request failed to parse: %v", err)
		text(w, "result=5&linelimit=&message=field is missing or formatting is incorrect\r\n")
		return
	}
	for _, td := range reqDict[1:] {
		if td.Len() == 0 {
			continue
		}
		if err := parseTraceData(td); err != nil {
			b.Log.Warnf("Tracelog failed to parse: %v", err)
		}
	}

	gamever := jsonx.PyFloat(req.gamever)
	if !b.Cfg.Server.AllowUnregisteredSerials() && !store.ValidateKeychipFormat(req.keychipid) {
		b.Log.Warnf("Malformed serial %s attempted billing checkin from %s for %s v%s.", req.keychipid, requestIP, req.gameid, gamever)
		text(w, fmt.Sprintf("result=1&requestno=%d&message=Keychip Serial bad\r\n", req.requestno))
		return
	}
	machine := b.Data.Arcade.GetMachine(ctx, req.keychipid, 0)
	if machine == nil && !b.Cfg.Server.AllowUnregisteredSerials() {
		msg := fmt.Sprintf("Unrecognised serial %s attempted billing checkin from %s for %s v%s.", req.keychipid, requestIP, req.gameid, gamever)
		b.Data.Base.LogEvent(ctx, "allnet", "BILLING_CHECKIN_NG_SERIAL", sevWarn, msg, jsonx.New(), 0, 0, 0, requestIP, req.gameid, gamever)
		b.Log.Warnf("%s", msg)
		text(w, fmt.Sprintf("result=1&requestno=%d&message=Keychip Serial bad\r\n", req.requestno))
		return
	}

	btName := billingTypeName(req.billingtype)
	details := jsonx.O("playcount", req.playcnt, "billing_type", btName, "nearfull", req.nearfull, "playlimit", req.playlimit)
	if machine != nil {
		b.Data.Base.LogEvent(ctx, "billing", "BILLING_CHECKIN_OK", sevInfo, "", details, 0, machine.Int("arcade"), machine.Int("id"), requestIP, req.gameid, gamever)
	} else {
		details.Set("serial", req.keychipid)
		b.Data.Base.LogEvent(ctx, "billing", "BILLING_CHECKIN_OK_UNREG", sevInfo, "", details, 0, 0, 0, requestIP, req.gameid, gamever)
	}
	// Python logs "Unregistered" for registered machines too.
	b.Log.Infof("Unregistered Billing checkin from %s: game %s ver %s keychip %s playcount %d billing_type %s nearfull %d playlimit %d",
		requestIP, req.gameid, gamever, req.keychipid, req.playcnt, btName, req.nearfull, req.playlimit)

	if req.traceleft > 0 {
		b.Log.Warnf("%d unsent tracelogs", req.traceleft)
	}
	kcPlaylimit, kcNearfull := req.playlimit, req.nearfull
	if req.playcnt > kcPlaylimit {
		steps := (req.playcnt - kcPlaylimit + 1023) / 1024
		delta := steps * 1024
		if kcPlaylimit > 0xFFFFFFFF-delta || kcNearfull > 0xFFFFFFFF-delta {
			b.Log.Errorf("int too big to convert (playlimit %d, nearfull %d, playcnt %d)", kcPlaylimit, kcNearfull, req.playcnt)
			internalError(w)
			return
		}
		kcPlaylimit += delta
		kcNearfull += delta
	}
	playlimit := kcPlaylimit
	nearfull := kcNearfull + req.billingtype*0x00010000

	serial := []byte(req.keychipid)
	plBytes, ok1 := le32(playlimit)
	nfBytes, ok2 := le32(nearfull)
	if !ok1 || !ok2 {
		b.Log.Errorf("int too big to convert (playlimit %d, nearfull %d)", playlimit, nearfull)
		internalError(w)
		return
	}
	playlimitSig, err := signSHA1(key, append(plBytes, serial...))
	if err != nil {
		b.Log.Errorf("Signing failed: %v", err)
		internalError(w)
		return
	}
	nearfullSig, err := signSHA1(key, append(nfBytes, serial...))
	if err != nil {
		b.Log.Errorf("Signing failed: %v", err)
		internalError(w)
		return
	}
	protocolver, ok := float5Str(req.protocolver)
	if !ok {
		b.Log.Errorf("math domain error (protocolver %s)", jsonx.PyFloat(req.protocolver))
		internalError(w)
		return
	}

	resp := jsonx.O(
		"result", int64(0), "requestno", req.requestno, "traceerase", int64(1), "fixinterval", int64(120),
		"fixlogcnt", int64(100), "playlimit", playlimit, "playlimitsig", playlimitSig,
		"playhistory", "000000/0:000000/0:000000/0", "nearfull", nearfull, "nearfullsig", nearfullSig,
		"linelimit", int64(100), "protocolver", protocolver,
	)
	respStr := encodeUnquoted(resp) + "\r\n"
	b.Log.Debugf("response %s", pyRepr(resp))
	if req.traceleft > 0 {
		b.Log.Infof("Requesting 20 more of %d unsent tracelogs", req.traceleft)
		text(w, "result=6&waittime=0&linelimit=20\r\n")
		return
	}
	text(w, respStr)
}
