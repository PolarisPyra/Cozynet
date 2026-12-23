// Package mucha is core/mucha.py: the boardauth, updatacheck and
// downloadstate endpoints of the mucha_front service.
package mucha

import (
	"crypto/cipher"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"

	"golang.org/x/crypto/blowfish"
)

// Servlet is MuchaServlet.
type Servlet struct {
	Cfg  *config.Core
	Data *store.Data
	Log  *logging.Logger
	// Registry maps gameCd to its netid prefix (mucha_registry).
	Registry map[string]string
	// Now is the clock (tests).
	Now func() time.Time
}

// New builds the servlet from the loaded titles: every servlet that
// implements title.MuchaServlet and reports enabled contributes its game
// codes. Python walked title_registry, which holds one entry per game code
// (the same servlet several times); the result is the same.
func New(cfg *config.Core, data *store.Data, titles *title.Registry) *Servlet {
	s := &Servlet{
		Cfg: cfg, Data: data,
		Log:      logging.New(cfg.Server.LogDir(), "mucha", "Mucha", cfg.Mucha.Loglevel()),
		Registry: map[string]string{},
		Now:      time.Now,
	}
	if titles != nil {
		for _, code := range titles.Codes {
			sv, ok := titles.Get(code)
			if !ok {
				continue
			}
			ms, ok := sv.(title.MuchaServlet)
			if !ok {
				continue
			}
			enabled, gameCds, netids := ms.MuchaInfo()
			if !enabled {
				continue
			}
			for i := range gameCds {
				// Python indexed netids[x]; a shorter list raised at boot.
				if i >= len(netids) {
					panic(fmt.Sprintf("mucha: %s gave %d game codes but %d netid prefixes", code, len(gameCds), len(netids)))
				}
				s.Registry[gameCds[i]] = netids[i]
			}
		}
	}
	s.Log.Infof("Serving %d games", len(s.Registry))
	return s
}

// Routes are the three mucha routes in core/app.py order.
func (s *Servlet) Routes() []router.Route {
	return []router.Route{
		router.R("/mucha_front/boardauth.do", s.HandleBoardauth, "POST"),
		router.R("/mucha_front/updatacheck.do", s.HandleUpdatecheck, "POST"),
		router.R("/mucha_front/downloadstate.do", s.HandleDlstate, "POST"),
	}
}

// kv is an ordered request/response dict.
type kv struct {
	keys []string
	vals map[string]string
}

func newKV() *kv { return &kv{vals: map[string]string{}} }

func (d *kv) set(k, v string) {
	if _, ok := d.vals[k]; !ok {
		d.keys = append(d.keys, k)
	}
	d.vals[k] = v
}

func (d *kv) get(k string) string { return d.vals[k] }

// preprocess is mucha_preprocess: body.decode() split on "&" then "=";
// only pairs of exactly two parts are kept, nothing is unquoted. ok is
// false where Python failed to decode the body.
func (s *Servlet) preprocess(body []byte) (*kv, bool) {
	if !utf8.Valid(body) {
		s.Log.Errorf("Error processing mucha request %s", pyBytes(body))
		return nil, false
	}
	ret := newKV()
	for _, x := range strings.Split(string(body), "&") {
		p := strings.Split(x, "=")
		if len(p) == 2 {
			ret.set(p[0], p[1])
		}
	}
	return ret, true
}

// postprocess is mucha_postprocess.
func postprocess(keys []string, vals map[string]string) string {
	parts := make([]string, len(keys))
	for i, k := range keys {
		parts[i] = k + "=" + vals[k]
	}
	return strings.Join(parts, "&")
}

// fields picks request attributes in class order (defaults "").
func fields(req *kv, names ...string) *kv {
	out := newKV()
	for _, n := range names {
		out.set(n, req.get(n))
	}
	return out
}

func (d *kv) repr() string {
	parts := make([]string, len(d.keys))
	for i, k := range d.keys {
		parts[i] = pyQuote(k) + ": " + pyQuote(d.vals[k])
	}
	return "{" + strings.Join(parts, ", ") + "}"
}

func pyQuote(s string) string {
	q := "'"
	if strings.Contains(s, "'") && !strings.Contains(s, "\"") {
		q = "\""
	}
	r := strings.ReplaceAll(s, "\\", "\\\\")
	if q == "'" {
		r = strings.ReplaceAll(r, "'", "\\'")
	}
	r = strings.ReplaceAll(r, "\n", "\\n")
	r = strings.ReplaceAll(r, "\r", "\\r")
	r = strings.ReplaceAll(r, "\t", "\\t")
	return q + r + q
}

// pyBytes is repr() of a bytes object, for log lines.
func pyBytes(b []byte) string {
	var sb strings.Builder
	sb.WriteString("b'")
	for _, c := range b {
		switch {
		case c == '\\' || c == '\'':
			sb.WriteByte('\\')
			sb.WriteByte(c)
		case c == '\n':
			sb.WriteString("\\n")
		case c == '\r':
			sb.WriteString("\\r")
		case c == '\t':
			sb.WriteString("\\t")
		case c < 0x20 || c >= 0x7f:
			fmt.Fprintf(&sb, "\\x%02x", c)
		default:
			sb.WriteByte(c)
		}
	}
	sb.WriteString("'")
	return sb.String()
}

var authReqFields = []string{"gameVer", "sendDate", "serialNum", "gameCd", "boardType", "boardId", "mac", "placeId", "storeRouterIp", "countryCd", "useToken", "allToken"}

func (s *Servlet) muchaURL() string {
	if s.Cfg.Server.IsUsingProxy() {
		return s.Cfg.Server.Hostname()
	}
	return s.Cfg.Server.Hostname() + ":" + strconv.Itoa(s.Cfg.Server.Port())
}

// authResponse is MuchaAuthResponse.
func (s *Servlet) authResponse() *kv {
	u := s.muchaURL()
	now := s.Now()
	r := newKV()
	for _, p := range [][2]string{
		{"RESULTS", "001"},
		{"AUTH_INTERVAL", "86400"},
		{"SERVER_TIME", now.Local().Format("200601021504")},
		{"SERVER_TIME_UTC", now.UTC().Format("200601021504")},
		{"CHARGE_URL", "https://" + u + "/charge/"},
		{"FILE_URL", "https://" + u + "/file/"},
		{"URL_1", "https://" + u + "/url1/"},
		{"URL_2", "https://" + u + "/url2/"},
		{"URL_3", "https://" + u + "/url3/"},
		{"PLACE_ID", "JPN123"},
		{"COUNTRY_CD", "JPN"},
		{"SHOP_NAME", "TestShop!"},
		{"SHOP_NICKNAME", "TestShop"},
		{"AREA_0", "008"},
		{"AREA_1", "009"},
		{"AREA_2", "010"},
		{"AREA_3", "011"},
		{"AREA_FULL_0", ""},
		{"AREA_FULL_1", ""},
		{"AREA_FULL_2", ""},
		{"AREA_FULL_3", ""},
		{"SHOP_NAME_EN", "TestShop!"},
		{"SHOP_NICKNAME_EN", "TestShop"},
		{"AREA_0_EN", "008"},
		{"AREA_1_EN", "009"},
		{"AREA_2_EN", "010"},
		{"AREA_3_EN", "011"},
		{"AREA_FULL_0_EN", ""},
		{"AREA_FULL_1_EN", ""},
		{"AREA_FULL_2_EN", ""},
		{"AREA_FULL_3_EN", ""},
		{"PREFECTURE_ID", "1"},
		{"EXPIRATION_DATE", "null"},
		{"USE_TOKEN", "0"},
		{"CONSUME_TOKEN", "0"},
		{"DONGLE_FLG", "1"},
		{"FORCE_BOOT", "0"},
	} {
		r.set(p[0], p[1])
	}
	return r
}

// fromHex is bytes.fromhex: pairs of hex digits, ASCII whitespace allowed
// between pairs.
func fromHex(s string) ([]byte, bool) {
	var out []byte
	isSpace := func(c byte) bool { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\v' || c == '\f' }
	for i := 0; i < len(s); {
		if isSpace(s[i]) {
			i++
			continue
		}
		if i+1 >= len(s) {
			return nil, false
		}
		h, ok1 := unhex(s[i])
		l, ok2 := unhex(s[i+1])
		if !ok1 || !ok2 {
			return nil, false
		}
		out = append(out, h<<4|l)
		i += 2
	}
	return out, true
}

func unhex(c byte) (byte, bool) {
	switch {
	case c >= '0' && c <= '9':
		return c - '0', true
	case c >= 'a' && c <= 'f':
		return c - 'a' + 10, true
	case c >= 'A' && c <= 'F':
		return c - 'A' + 10, true
	}
	return 0, false
}

// errInternal marks the spots where Python raised outside a try block;
// Starlette answered 500.
type errInternal struct{ msg string }

// decryptSerial is the Blowfish-CBC step of handle_boardauth. The key and
// IV are sendDate[(x-1)&7] for x in 0..7. It returns errInternal where
// Python raised outside the try (sendDate shorter than 8 characters, an IV
// that is not 8 bytes) and ok=false where the try caught the error.
func decryptSerial(sendDate, serialNum string) (sn string, ok bool, fail *errInternal) {
	rs := []rune(sendDate)
	if len(rs) < 8 {
		return "", false, &errInternal{"string index out of range"}
	}
	var key []byte
	for x := 0; x < 8; x++ {
		key = append(key, string(rs[(x-1)&7])...)
	}
	if len(key) > 56 {
		return "", false, &errInternal{"Incorrect Blowfish key length"}
	}
	block, err := blowfish.NewCipher(key)
	if err != nil {
		return "", false, &errInternal{err.Error()}
	}
	if len(key) != blowfish.BlockSize {
		return "", false, &errInternal{"Incorrect IV length (it must be 8 bytes long)"}
	}
	ct, okHex := fromHex(serialNum)
	if !okHex || len(ct)%blowfish.BlockSize != 0 {
		return "", false, nil
	}
	pt := make([]byte, len(ct))
	cipher.NewCBCDecrypter(block, key).CryptBlocks(pt, ct)
	if len(pt) > 12 {
		pt = pt[:12]
	}
	if !utf8.Valid(pt) {
		return "", false, nil
	}
	return string(pt), true, nil
}

func text(w http.ResponseWriter, s string) { httpx.Text(w, http.StatusOK, s) }

// HandleBoardauth is handle_boardauth.
func (s *Servlet) HandleBoardauth(w http.ResponseWriter, r *http.Request) {
	body, _ := httpx.Body(r)
	clientIP := httpx.ClientIP(r)
	reqDict, ok := s.preprocess(body)
	if !ok {
		s.Log.Errorf("Error processing mucha request %s", pyBytes(body))
		text(w, "RESULTS=000")
		return
	}
	req := fields(reqDict, authReqFields...)
	s.Log.Debugf("Mucha request %s", req.repr())

	if req.get("gameCd") == "" || req.get("gameVer") == "" || req.get("sendDate") == "" || req.get("countryCd") == "" || req.get("serialNum") == "" {
		s.Log.Warnf("Missing required fields - %s", req.repr())
		text(w, "RESULTS=000")
		return
	}

	prefix, found := s.Registry[req.get("gameCd")]
	if !found {
		s.Log.Warnf("Unknown gameCd %s from %s", req.get("gameCd"), clientIP)
		text(w, "RESULTS=000")
		return
	}

	snDecrypt, ok, fail := decryptSerial(req.get("sendDate"), req.get("serialNum"))
	if fail != nil {
		s.Log.Errorf("boardauth: %s", fail.msg)
		router.PlainText(w, http.StatusInternalServerError, "Internal Server Error")
		return
	}
	if !ok {
		s.Log.Errorf("Decrypt SN %s failed!", req.get("serialNum"))
		text(w, "RESULTS=000")
		return
	}

	s.Log.Infof("Boardauth request from %s (%s) for %s", snDecrypt, clientIP, req.get("gameVer"))

	resp := s.authResponse()
	tail := ""
	if rs := []rune(snDecrypt); len(rs) > 5 {
		tail = string(rs[5:])
	}
	netid := prefix + tail

	ctx := r.Context()
	cab := s.Data.Arcade.GetMachine(ctx, netid, 0)
	switch {
	case cab != nil:
		// Python looked the arcade up by the machine id (cab['id']), not
		// cab['arcade']; kept as is.
		arcade := s.Data.Arcade.GetArcade(ctx, cab.Int("id"))
		if arcade == nil {
			s.Log.Errorf("Failed to get arcade with id %d", cab.Int("id"))
			text(w, "RESULTS=000")
			return
		}
		area0 := "AICHI"
		if jsonx.Truthy(arcade.Get("region_id")) {
			area0 = jsonx.ToStr(arcade.Get("region_id"))
		}
		country := "JPN"
		if jsonx.Truthy(arcade.Get("country")) {
			country = jsonx.ToStr(arcade.Get("country"))
		} else if jsonx.Truthy(cab.Get("country")) {
			country = jsonx.ToStr(cab.Get("country"))
		}
		city := ""
		if jsonx.Truthy(arcade.Get("city")) {
			city = jsonx.ToStr(arcade.Get("city"))
		}
		for _, k := range []string{"AREA_0", "AREA_0_EN", "AREA_FULL_0", "AREA_FULL_0_EN"} {
			resp.set(k, area0)
		}
		for _, k := range []string{"AREA_1", "AREA_1_EN", "AREA_FULL_1", "AREA_FULL_1_EN"} {
			resp.set(k, country)
		}
		for _, k := range []string{"AREA_2", "AREA_2_EN", "AREA_FULL_2", "AREA_FULL_2_EN"} {
			resp.set(k, city)
		}
		for _, k := range []string{"AREA_3", "AREA_3_EN", "AREA_FULL_3", "AREA_FULL_3_EN"} {
			resp.set(k, "")
		}
		resp.set("PREFECTURE_ID", jsonx.ToStr(arcade.Get("region_id")))
		resp.set("COUNTRY_CD", country)
		if p := req.get("placeId"); p != "" {
			resp.set("PLACE_ID", p)
		} else {
			resp.set("PLACE_ID", fmt.Sprintf("%s%04X", country, arcade.Int("id")))
		}
		resp.set("SHOP_NAME", jsonx.ToStr(arcade.Get("name")))
		resp.set("SHOP_NAME_EN", jsonx.ToStr(arcade.Get("name")))
		resp.set("SHOP_NICKNAME", jsonx.ToStr(arcade.Get("nickname")))
		resp.set("SHOP_NICKNAME_EN", jsonx.ToStr(arcade.Get("nickname")))
	case s.Cfg.Server.AllowUnregisteredSerials():
		s.Log.Infof("Allow unknown serial %s (%s) to auth", netid, snDecrypt)
	default:
		s.Log.Warnf("Auth failed for NetID %s", netid)
		text(w, "RESULTS=000")
		return
	}

	s.Log.Debugf("Mucha response %s", resp.repr())
	text(w, postprocess(resp.keys, resp.vals))
}

// HandleUpdatecheck is handle_updatecheck.
func (s *Servlet) HandleUpdatecheck(w http.ResponseWriter, r *http.Request) {
	body, _ := httpx.Body(r)
	clientIP := httpx.ClientIP(r)
	reqDict, ok := s.preprocess(body)
	if !ok {
		s.Log.Errorf("Error processing mucha request %s", pyBytes(body))
		text(w, "RESULTS=000")
		return
	}
	req := fields(reqDict, "gameVer", "gameCd", "serialNum", "countryCd", "placeId", "storeRouterIp")
	s.Log.Infof("Updatecheck request from %s (%s) for %s", req.get("serialNum"), clientIP, req.get("gameVer"))
	s.Log.Debugf("Mucha request %s", req.repr())

	if _, found := s.Registry[req.get("gameCd")]; !found {
		s.Log.Warnf("Unknown gameCd %s", req.get("gameCd"))
		text(w, "RESULTS=000")
		return
	}

	u := s.muchaURL()
	ver := req.get("gameVer")
	resp := newKV()
	for _, p := range [][2]string{
		{"RESULTS", "001"},
		{"EXE_VER", ver},
		{"UPDATE_VER_1", ver},
		{"UPDATE_URL_1", "http://" + u + "/updUrl1/"},
		{"UPDATE_SIZE_1", "20"},
		{"CHECK_CRC_1", "0000000000000000"},
		{"CHECK_URL_1", "http://" + u + "/checkUrl/"},
		{"CHECK_SIZE_1", "20"},
		{"INFO_SIZE_1", "0"},
		{"COM_SIZE_1", "0"},
		{"COM_TIME_1", "0"},
		{"LAN_INFO_SIZE_1", "0"},
		{"USER_ID", ""},
		{"PASSWORD", ""},
	} {
		resp.set(p[0], p[1])
	}
	s.Log.Debugf("Mucha response %s", resp.repr())
	text(w, postprocess(resp.keys, resp.vals))
}

// HandleDlstate is handle_dlstate.
func (s *Servlet) HandleDlstate(w http.ResponseWriter, r *http.Request) {
	body, _ := httpx.Body(r)
	clientIP := httpx.ClientIP(r)
	reqDict, ok := s.preprocess(body)
	if !ok {
		s.Log.Errorf("Error processing mucha request %s", pyBytes(body))
		text(w, "RESULTS=000")
		return
	}
	req := fields(reqDict, "gameCd", "updateVer", "serialNum", "fileSize", "compFileSize", "boardId", "placeId", "storeRouterIp")
	s.Log.Infof("DownloadState request from %s (%s) for %s -> %s", req.get("serialNum"), clientIP, req.get("gameCd"), req.get("updateVer"))
	s.Log.Debugf("request %s", req.repr())
	text(w, "RESULTS=001")
}
