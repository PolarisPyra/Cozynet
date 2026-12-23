// Package allnet is core/allnet.py: the ALL.Net servlet (PowerOn,
// DownloadOrder, LoaderStateRecorder, Alive, naomitest, the download report
// API and INI downloads) and the billing servlet.
package allnet

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// Python logging levels used for event_log.severity.
const (
	sevInfo  = 20
	sevWarn  = 30
	sevError = 40
)

// ALLNET_STAT
const (
	statBadGame    = -1
	statBadMachine = -2
	statBadShop    = -3
)

// Servlet is AllnetServlet.
type Servlet struct {
	Cfg    *config.Core
	CfgDir string
	Data   *store.Data
	Titles *title.Registry
	Log    *logging.Logger
}

// New builds the servlet with the "allnet" logger.
func New(cfg *config.Core, cfgDir string, data *store.Data, titles *title.Registry) *Servlet {
	return &Servlet{
		Cfg: cfg, CfgDir: cfgDir, Data: data, Titles: titles,
		Log: logging.New(cfg.Server.LogDir(), "allnet", "Allnet", cfg.Allnet.Loglevel()),
	}
}

// Startup is AllnetServlet.startup.
func (s *Servlet) Startup() {
	port := s.Cfg.Server.Port()
	if s.Cfg.Allnet.Standalone() {
		port = s.Cfg.Allnet.Port()
	}
	s.Log.Infof("Ready on port %d", port)
}

func (s *Servlet) hasTitle(code string) bool {
	if s.Titles == nil {
		return false
	}
	_, ok := s.Titles.Get(code)
	return ok
}

// internalError is what Starlette sent when a handler raised.
func internalError(w http.ResponseWriter) {
	httpx.Text(w, http.StatusInternalServerError, "Internal Server Error")
}

func text(w http.ResponseWriter, s string) { httpx.Text(w, http.StatusOK, s) }

func dfiText(w http.ResponseWriter, s string) {
	w.Header().Set("Pragma", "DFI")
	body := append(ToDfi(s), '\r', '\n')
	httpx.Typed(w, http.StatusOK, "text/plain; charset=utf-8", body)
}

// powerOnRequest is AllnetPowerOnRequest.
type powerOnRequest struct {
	gameID, ver, serial, ip, firmVer, bootVer, encode string
	hops                                              int64
	formatVer                                         float64
	token                                             string
}

func (r *powerOnRequest) repr() string {
	q := func(s string) string {
		if s == "" {
			return "None"
		}
		return pyRepr(s)
	}
	return fmt.Sprintf("{'game_id': %s, 'ver': %s, 'serial': %s, 'ip': %s, 'firm_ver': %s, 'boot_ver': %s, 'encode': %s, 'hops': %d, 'format_ver': %s, 'token': %s}",
		q(r.gameID), q(r.ver), q(r.serial), q(r.ip), q(r.firmVer), q(r.bootVer), pyRepr(r.encode), r.hops, jsonx.PyFloat(r.formatVer), pyRepr(r.token))
}

func getOr(o *jsonx.Obj, k, def string) string {
	if v, ok := o.Lookup(k); ok {
		return jsonx.ToStr(v)
	}
	return def
}

// newPowerOnResponse builds AllnetPowerOnResponse / 2 / 3 with the
// attribute order of the Python classes. nil values are left out of the
// response like the "if v is not None" filter did.
func newPowerOnResponse(formatVer float64, token string) *jsonx.Obj {
	now := time.Now()
	resp := jsonx.O(
		"stat", int64(1), "uri", "", "host", "", "place_id", "0123",
		"name", "ARTEMiS", "nickname", "ARTEMiS", "region0", "1", "region_name0", "W",
		"region_name1", "", "region_name2", "", "region_name3", "", "setting", "1",
		"year", int64(now.Year()), "month", int64(now.Month()), "day", int64(now.Day()),
		"hour", int64(now.Hour()), "minute", int64(now.Minute()), "second", int64(now.Second()),
	)
	switch formatVer {
	case 3:
		resp.Set("country", "JPN")
		resp.Set("allnet_id", "123")
		resp.Set("client_timezone", "+0900")
		resp.Set("utc_time", now.UTC().Format("2006-01-02T15:04:05Z"))
		resp.Set("res_ver", "3")
		resp.Set("token", token)
		for _, k := range []string{"year", "month", "day", "hour", "minute", "second"} {
			resp.Set(k, nil)
		}
	case 2:
		resp.Set("country", "JPN")
		resp.Set("timezone", "+09:00")
		resp.Set("res_class", "PowerOnResponseV2")
	}
	return resp
}

// HandlePoweron is AllnetServlet.handle_poweron (/sys/servlet/PowerOn and
// /net/initialize).
func (s *Servlet) HandlePoweron(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	requestIP := httpx.ClientIP(r)
	isDfi := r.Header.Get("Pragma") == "DFI"

	if ct, ok := r.Header["Content-Type"]; !ok || len(ct) == 0 || ct[0] != "application/x-www-form-urlencoded" {
		got := "None"
		if ok && len(ct) > 0 {
			got = pyRepr(ct[0])
		}
		s.Log.Warnf("Rejected ALL.Net auth request with unknown content type %s from IP %s", got, requestIP)
		httpx.Text(w, http.StatusUnprocessableEntity, "")
		return
	}

	data, err := httpx.Body(r)
	if err != nil {
		internalError(w)
		return
	}
	var reqURLEncode string
	if isDfi {
		reqURLEncode, err = FromDfi(data)
		if err != nil {
			s.Log.Errorf("Failed to decode DFI request from %s: %v", requestIP, err)
			internalError(w)
			return
		}
	} else {
		if !validUTF8(data) {
			s.Log.Errorf("Failed to decode request from %s: invalid utf-8", requestIP)
			internalError(w)
			return
		}
		reqURLEncode = string(data)
	}
	d := reqToDict(reqURLEncode)[0]
	req := &powerOnRequest{
		gameID: getOr(d, "game_id", ""), ver: getOr(d, "ver", ""), serial: getOr(d, "serial", ""),
		ip: getOr(d, "ip", ""), firmVer: getOr(d, "firm_ver", ""), bootVer: getOr(d, "boot_ver", ""),
		encode: getOr(d, "encode", "EUC-JP"), token: getOr(d, "token", "0"),
	}
	var ok bool
	if req.hops, ok = pyInt(getOr(d, "hops", "-1")); !ok {
		s.Log.Errorf("invalid literal for int() with base 10: %s", pyRepr(getOr(d, "hops", "-1")))
		internalError(w)
		return
	}
	if req.formatVer, ok = pyFloat(getOr(d, "format_ver", "1.00")); !ok {
		s.Log.Errorf("could not convert string to float: %s", pyRepr(getOr(d, "format_ver", "1.00")))
		internalError(w)
		return
	}
	if req.gameID == "" || req.ver == "" || req.serial == "" || req.ip == "" || req.firmVer == "" || req.bootVer == "" {
		s.Log.Errorf("Bad auth request params from %s - %s", requestIP, req.repr())
		httpx.Text(w, http.StatusBadRequest, "")
		return
	}

	switch ua := r.Header.Values("User-Agent"); {
	case len(ua) > 0 && (ua[0] == "ALL.Net_PC_Win2/ver1.0" || ua[0] == "Windows/ver.3.0" || ua[0] == "Windows/ver.5.0" || ua[0] == "Windows/ver.6.0"):
	case len(ua) > 0 && ua[0] == "AquaTrans/1.0":
		s.Log.Warnf("Rejected ALL.Net auth request from AquaTrans from IP %s", requestIP)
		if m := s.Data.Arcade.GetMachine(ctx, req.serial, 0); m != nil {
			s.Log.Warnf("Deleting keychip %s (ID exposed to AquaTrans)", req.serial)
			// ArcadeData.delete_machine does not exist in the Python code:
			// this raised AttributeError and the request ended in a 500.
			s.Log.Errorf("'ArcadeData' object has no attribute 'delete_machine'")
			internalError(w)
			return
		}
		httpx.Text(w, http.StatusForbidden, "")
		return
	default:
		got := "None"
		if len(ua) > 0 {
			got = pyRepr(ua[0])
		}
		s.Log.Warnf("Rejected ALL.Net auth request with unknown user agent %s from IP %s", got, requestIP)
		httpx.Text(w, http.StatusForbidden, "")
		return
	}

	resp := newPowerOnResponse(req.formatVer, req.token)
	s.Log.Debugf("Allnet request: %s", req.repr())

	plain := func(stat int64) {
		resp.Set("stat", stat)
		text(w, encodeUnquoted(resp)+"\n")
	}

	machine := s.Data.Arcade.GetMachine(ctx, req.serial, 0)
	if machine == nil && !s.Cfg.Server.AllowUnregisteredSerials() {
		msg := fmt.Sprintf("Unrecognised serial %s attempted allnet auth from %s.", req.serial, requestIP)
		s.Data.Base.LogEvent(ctx, "allnet", "ALLNET_AUTH_UNKNOWN_SERIAL", sevWarn, msg, jsonx.O("serial", req.serial), 0, 0, 0, requestIP, req.gameID, req.ver)
		s.Log.Warnf("%s", msg)
		plain(statBadMachine)
		return
	}

	var arcadeID, machineID int64
	if machine != nil {
		arcade := s.Data.Arcade.GetArcade(ctx, machine.Int("arcade"))
		if arcade == nil {
			s.Log.Errorf("'NoneType' object is not subscriptable (arcade %d of machine %d)", machine.Int("arcade"), machine.Int("id"))
			internalError(w)
			return
		}
		arcadeID, machineID = arcade.Int("id"), machine.Int("id")
		if s.Cfg.Server.CheckArcadeIP() {
			arcIP := arcade.Get("ip")
			if jsonx.Truthy(arcIP) && jsonx.ToStr(arcIP) != requestIP {
				msg := fmt.Sprintf("%s attempted allnet auth from bad IP %s (expected %s).", req.serial, requestIP, jsonx.ToStr(arcIP))
				s.Data.Base.LogEvent(ctx, "allnet", "ALLNET_AUTH_BAD_IP", sevError, msg, jsonx.New(), 0, arcadeID, machineID, requestIP, req.gameID, req.ver)
				s.Log.Warnf("%s", msg)
				plain(statBadShop)
				return
			} else if !jsonx.Truthy(arcIP) && s.Cfg.Server.StrictIPChecking() {
				msg := fmt.Sprintf("%s attempted allnet auth from bad IP %s, but arcade %d has no IP set! (strict checking enabled).", req.serial, requestIP, arcadeID)
				s.Data.Base.LogEvent(ctx, "allnet", "ALLNET_AUTH_NO_SHOP_IP", sevError, msg, jsonx.New(), 0, arcadeID, machineID, requestIP, req.gameID, req.ver)
				s.Log.Warnf("%s", msg)
				plain(statBadShop)
				return
			}
		}

		if mg := machine.Get("game"); jsonx.Truthy(mg) && jsonx.ToStr(mg) != req.gameID {
			msg := fmt.Sprintf("%s attempted allnet auth with bad game ID %s (expected %s).", req.serial, req.gameID, jsonx.ToStr(mg))
			s.Data.Base.LogEvent(ctx, "allnet", "ALLNET_AUTH_BAD_GAME", sevError, msg, jsonx.New(), 0, arcadeID, machineID, requestIP, req.gameID, req.ver)
			s.Log.Warnf("%s", msg)
			plain(statBadGame)
			return
		}

		country := machine.Get("country")
		if country == nil {
			country = arcade.Get("country")
		}
		if country == nil {
			country = "JPN"
		}
		or := func(v, def any) any {
			if v == nil {
				return def
			}
			return v
		}
		resp.Set("country", country)
		resp.Set("place_id", fmt.Sprintf("%04X", arcadeID))
		resp.Set("allnet_id", machineID)
		resp.Set("name", or(arcade.Get("name"), ""))
		resp.Set("nickname", or(arcade.Get("nickname"), ""))
		resp.Set("region0", or(arcade.Get("region_id"), int64(1)))
		resp.Set("region_name0", or(arcade.Get("state"), "AICHI"))
		resp.Set("region_name1", or(arcade.Get("country"), "JPN"))
		resp.Set("region_name2", or(arcade.Get("city"), ""))
		tz := "+09:00"
		if req.formatVer == 3 {
			tz = "+0900"
		}
		resp.Set("client_timezone", or(arcade.Get("timezone"), tz))
	}

	if !s.hasTitle(req.gameID) {
		if !s.Cfg.Server.IsDevelop() {
			msg := fmt.Sprintf("Unrecognised game %s attempted allnet auth from %s.", req.gameID, requestIP)
			s.Data.Base.LogEvent(ctx, "allnet", "ALLNET_AUTH_UNKNOWN_GAME", sevWarn, msg, jsonx.New(), 0, arcadeID, machineID, requestIP, req.gameID, req.ver)
			s.Log.Warnf("%s", msg)
			plain(statBadGame)
			return
		}
		s.Log.Infof("Allowed unknown game %s v%s to authenticate from %s due to 'is_develop' being enabled. S/N: %s", req.gameID, req.ver, requestIP, req.serial)
		host := fmt.Sprintf("%s:%d", s.Cfg.Server.Hostname(), s.Cfg.Server.Port())
		resp.Set("uri", fmt.Sprintf("http://%s/%s/%s/", host, req.gameID, strings.ReplaceAll(req.ver, ".", "")))
		resp.Set("host", host)
		respStr := encodeUnquoted(resp)
		s.Log.Debugf("Allnet response: %s", respStr)
		text(w, respStr+"\n")
		return
	}

	intVer := strings.ReplaceAll(req.ver, ".", "")
	uri, host, err := s.allnetInfo(req.gameID, intVer, req.serial)
	if err != nil {
		s.Log.Errorf("Error running get_allnet_info for %s - %v", req.gameID, err)
		plain(statBadGame)
		return
	}
	resp.Set("uri", uri)
	resp.Set("host", host)

	var msg string
	if machine != nil {
		msg = fmt.Sprintf("%s authenticated from %s: %s v%s", req.serial, requestIP, req.gameID, req.ver)
		s.Data.Base.LogEvent(ctx, "allnet", "ALLNET_AUTH_SUCCESS", sevInfo, msg, jsonx.New(), 0, arcadeID, machineID, requestIP, req.gameID, req.ver)
	} else {
		msg = fmt.Sprintf("Allow unregistered serial %s to authenticate from %s: %s v%s", req.serial, requestIP, req.gameID, req.ver)
		s.Data.Base.LogEvent(ctx, "allnet", "ALLNET_AUTH_SUCCESS_UNREG", sevInfo, msg, jsonx.O("serial", req.serial), 0, 0, 0, requestIP, req.gameID, req.ver)
	}
	s.Log.Infof("%s", msg)

	respStr := encodeUnquoted(resp) + "\n"
	s.Log.Debugf("Allnet response: %s", pyRepr(withoutNil(resp)))
	if isDfi {
		dfiText(w, respStr)
		return
	}
	text(w, respStr)
}

// allnetInfo calls the title's get_allnet_info, turning a bad version
// number or a panic into an error like the Python try/except.
func (s *Servlet) allnetInfo(code, intVer, serial string) (uri, host string, err error) {
	ver, ok := pyInt(intVer)
	if !ok {
		return "", "", fmt.Errorf("invalid literal for int() with base 10: %s", pyRepr(intVer))
	}
	srv, _ := s.Titles.Get(code)
	defer func() {
		if p := recover(); p != nil {
			err = fmt.Errorf("%v", p)
		}
	}()
	uri, host = srv.AllnetInfo(code, int(ver), serial)
	return uri, host, nil
}

func withoutNil(o *jsonx.Obj) *jsonx.Obj {
	out := jsonx.New()
	o.Range(func(k string, v any) bool {
		if v != nil {
			out.Set(k, v)
		}
		return true
	})
	return out
}

func validUTF8(b []byte) bool { return decodeReplace(b) == string(b) }

var (
	otaParamRe   = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)
	otaIniFileRe = regexp.MustCompile(`^[A-Za-z0-9._-]+\.ini$`)
)

func confinedPath(baseDir, name string) (string, bool) {
	if baseDir == "" || name == "" || strings.Contains(name, "..") {
		return "", false
	}
	cleanBase := filepath.Clean(baseDir)
	p := filepath.Clean(filepath.Join(cleanBase, name))
	rel, err := filepath.Rel(cleanBase, p)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return "", false
	}
	return p, true
}

// HandleDlorder is AllnetServlet.handle_dlorder (/sys/servlet/DownloadOrder
// and /net/delivery/instruction).
func (s *Servlet) HandleDlorder(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	requestIP := httpx.ClientIP(r)
	isDfi := r.Header.Get("Pragma") == "DFI"
	data, err := httpx.Body(r)
	if err != nil {
		internalError(w)
		return
	}
	var reqURLEncode string
	if isDfi {
		if reqURLEncode, err = FromDfi(data); err != nil {
			s.Log.Errorf("Failed to decode DFI request from %s: %v", requestIP, err)
			internalError(w)
			return
		}
	} else {
		if !validUTF8(data) {
			internalError(w)
			return
		}
		reqURLEncode = string(data)
	}
	d := reqToDict(reqURLEncode)[0]
	gameID, ver, serial := getOr(d, "game_id", ""), getOr(d, "ver", ""), getOr(d, "serial", "")
	if gameID == "" || ver == "" || serial == "" ||
		!otaParamRe.MatchString(gameID) || strings.Contains(gameID, "..") ||
		!otaParamRe.MatchString(ver) || strings.Contains(ver, "..") {
		s.Log.Errorf("Bad download request params from %s - {'game_id': %s, 'ver': %s, 'serial': %s, 'encode': %s}",
			requestIP, pyRepr(gameID), pyRepr(ver), pyRepr(serial), pyRepr(getOr(d, "encode", "")))
		text(w, "")
		return
	}

	s.Log.Infof("DownloadOrder from %s -> %s v%s serial %s", requestIP, gameID, ver, serial)
	resp := jsonx.O("stat", int64(1), "serial", serial, "uri", "")

	if !s.Cfg.Allnet.AllowOnlineUpdates() || s.Cfg.Allnet.UpdateCfgFolder() == "" {
		text(w, encodeUnquoted(resp)+"\n")
		return
	}

	machine := s.Data.Arcade.GetMachine(ctx, serial, 0)
	if machine == nil {
		text(w, encodeUnquoted(resp)+"\n")
		return
	}
	// The Python code reads machine["ota_enable"] and machine["is_blacklisted"],
	// which the machine table does not have: the lookup raised and the
	// request ended in a 500. The rest is kept for a schema that has them.
	for _, col := range []string{"ota_enable", "is_blacklisted"} {
		if !machine.Has(col) {
			s.Log.Errorf("Could not locate column in row for column '%s'", col)
			internalError(w)
			return
		}
	}
	if !machine.Bool("ota_enable") || !machine.Bool("is_cab") || machine.Bool("is_blacklisted") {
		text(w, encodeUnquoted(resp)+"\n")
		return
	}

	folder := s.Cfg.Allnet.UpdateCfgFolder()
	base := fmt.Sprintf("%s-%s", gameID, strings.ReplaceAll(ver, ".", ""))
	hostPort := fmt.Sprintf("%s:%d", s.Cfg.Server.Hostname(), s.Cfg.Server.Port())
	uri := ""
	if p, ok := confinedPath(folder, base+"-app.ini"); ok && exists(p) {
		uri = fmt.Sprintf("http://%s/dl/ini/%s-app.ini", hostPort, base)
	}
	if p, ok := confinedPath(folder, base+"-opt.ini"); ok && exists(p) {
		uri += fmt.Sprintf("|http://%s/dl/ini/%s-opt.ini", hostPort, base)
	}
	resp.Set("uri", uri)
	if uri != "" {
		s.Log.Infof("Sending download uri %s", uri)
		s.Data.Base.LogEvent(ctx, "allnet", "DLORDER_REQ_SUCCESS", sevInfo,
			fmt.Sprintf("Send download URI to %s for %s v%s from %s", serial, gameID, ver, requestIP),
			jsonx.O("uri", uri), 0, machine.Int("arcade"), machine.Int("id"), requestIP, gameID, ver)
	}
	resStr := encodeUnquoted(resp) + "\n"
	if isDfi {
		dfiText(w, resStr)
		return
	}
	text(w, resStr)
}

func exists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.Mode().IsRegular()
}

// HandleDlorderIni is AllnetServlet.handle_dlorder_ini (/dl/ini/{file:str}).
func (s *Servlet) HandleDlorderIni(w http.ResponseWriter, r *http.Request) {
	reqFile := strings.ReplaceAll(strings.ReplaceAll(r.PathValue("file"), "%0A", ""), "\n", "")
	requestIP := httpx.ClientIP(r)
	folder := s.Cfg.Allnet.UpdateCfgFolder()
	if folder == "" || reqFile == "" || !otaIniFileRe.MatchString(reqFile) || strings.Contains(reqFile, "..") {
		httpx.Text(w, http.StatusNotFound, "")
		return
	}
	p, ok := confinedPath(folder, reqFile)
	if !ok {
		httpx.Text(w, http.StatusNotFound, "")
		return
	}
	if exists(p) {
		s.Log.Infof("Request for DL INI file %s from %s successful", reqFile, requestIP)
		s.Data.Base.LogEvent(r.Context(), "allnet", "DLORDER_INI_SENT", sevInfo,
			fmt.Sprintf("%s successfully recieved %s", requestIP, reqFile), jsonx.O("file", reqFile), 0, 0, 0, requestIP, "", "")
		b, err := os.ReadFile(p)
		if err != nil || !validUTF8(b) {
			s.Log.Errorf("Failed to read %s: %v", p, err)
			internalError(w)
			return
		}
		// open(..., "r") translated newlines.
		txt := strings.ReplaceAll(strings.ReplaceAll(string(b), "\r\n", "\n"), "\r", "\n")
		text(w, txt)
		return
	}
	s.Log.Infof("DL INI File %s not found", reqFile)
	text(w, "")
}

// dliStatus is DLI_STATUS.
var dliStatus = map[int64]string{
	0: "START", 1: "GET_DOWNLOAD_CONFIGURATION", 2: "WAIT_DOWNLOAD", 3: "DOWNLOADING",
	100: "NOT_SPECIFY_DLI", 101: "ONLY_POST_REPORT", 102: "STOPPED_BY_APP_RELEASE", 103: "STOPPED_BY_OPT_RELEASE",
	110: "DOWNLOAD_COMPLETE_RECENTLY",
	120: "DOWNLOAD_COMPLETE_WAIT_RELEASE_TIME", 121: "DOWNLOAD_COMPLETE_BUT_NOT_SYNC_SERVER",
	122: "DOWNLOAD_COMPLETE_BUT_NOT_FIRST_RESUME", 123: "DOWNLOAD_COMPLETE_BUT_NOT_FIRST_LAUNCH",
	124: "DOWNLOAD_COMPLETE_WAIT_UPDATE",
	130: "DOWNLOAD_COMPLETE_AND_ALREADY_UPDATE",
	200: "ERROR_AUTH_FAILURE",
	300: "ERROR_GET_DLI_HTTP", 301: "ERROR_GET_DLI", 302: "ERROR_PARSE_DLI", 303: "ERROR_INVALID_GAME_ID",
	304: "ERROR_INVALID_IMAGE_LIST", 305: "ERROR_GET_DLI_APP",
	400: "ERROR_GET_BOOT_ID", 401: "ERROR_ACCESS_SERVER", 402: "ERROR_NO_IMAGE", 403: "ERROR_ACCESS_IMAGE",
	500: "ERROR_DOWNLOAD_APP", 501: "ERROR_DOWNLOAD_OPT",
	600: "ERROR_DISK_FULL", 601: "ERROR_UNINSTALL", 602: "ERROR_INSTALL_APP", 603: "ERROR_INSTALL_OPT",
	900: "ERROR_GET_DLI_INTERNAL", 901: "ERROR_ICF", 902: "ERROR_CHECK_RELEASE_INTERNAL", 999: "UNKNOWN",
}

// dliStatusFromInt is DLI_STATUS.from_int on a decoded JSON value: Enum
// lookup by value matches ints, integral floats and bools, anything else
// is UNKNOWN.
func dliStatusFromInt(v any) string {
	var n int64
	switch x := v.(type) {
	case bool:
		if x {
			n = 1
		}
	case jsonNumber:
		f, ok := pyFloat(string(x))
		if !ok || f != float64(int64(f)) {
			return "UNKNOWN"
		}
		n = int64(f)
	default:
		return "UNKNOWN"
	}
	if name, ok := dliStatus[n]; ok {
		return name
	}
	return "UNKNOWN"
}

// HandleDlorderReport is AllnetServlet.handle_dlorder_report (/report-api/Report).
func (s *Servlet) HandleDlorderReport(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	raw, err := httpx.Body(r)
	if err != nil {
		internalError(w)
		return
	}
	clientIP := httpx.ClientIP(r)
	parsed, err := jsonx.Decode(raw)
	if err != nil {
		s.Log.Warnf("Failed to parse DL Report: %v", err)
		text(w, "NG")
		return
	}
	reqDict, isObj := parsed.(*jsonx.Obj)
	if !isObj {
		s.Log.Errorf("'%T' object has no attribute 'get'", parsed)
		internalError(w)
		return
	}
	repType := "app"
	dlData := reqDict.Get("appimage")
	if !reqDict.Has("appimage") {
		dlData = jsonx.New()
	}
	if !jsonx.Truthy(dlData) {
		repType = "opt"
		dlData = reqDict.Get("optimage")
		if !reqDict.Has("optimage") {
			dlData = jsonx.New()
		}
	}
	if !jsonx.Truthy(dlData) {
		s.Log.Warnf("Failed to parse DL Report: Invalid format - contains neither appimage nor optimage")
		text(w, "NG")
		return
	}
	rep, isObj := dlData.(*jsonx.Obj)
	if !isObj {
		s.Log.Errorf("'%T' object has no attribute 'get'", dlData)
		internalError(w)
		return
	}

	errMsg := ""
	switch {
	case rep.Get("serial") == nil:
		errMsg = "serial not provided"
	case rep.Get("tsc") == nil:
		errMsg = "tsc not provided"
	case rep.Get("tdsc") == nil:
		errMsg = "tdsc not provided"
	case rep.Get("as") == nil:
		errMsg = "as not provided"
	case rep.Get("gd") == nil:
		errMsg = "gd not provided"
	case rep.Get("dav") == nil:
		errMsg = "dav not provided"
	case rep.Get("dov") == nil:
		errMsg = "dov not provided"
	case (rep.Get("wdav") == nil || rep.Get("wdov") == nil) && repType == "app":
		errMsg = "wdav or wdov not provided in app image"
	case (rep.Get("wdav") != nil || rep.Get("wdov") != nil) && repType == "opt":
		errMsg = "wdav or wdov provided in opt image"
	}
	if errMsg != "" {
		s.Log.Warnf("Failed to parse DL Report: Invalid format - %s", errMsg)
		text(w, "NG")
		return
	}

	dfl := "none"
	if jsonx.Truthy(rep.Get("dfl")) {
		dfl = pyStr(rep.Get("dfl"))
	}
	msg := fmt.Sprintf("%s @ %s reported %s download state %s for %s v%s: %s/%s segments downloaded for working files %s with %s complete.",
		pyStr(rep.Get("serial")), clientIP, repType, dliStatusFromInt(rep.Get("rf_state")), pyStr(rep.Get("gd")), pyStr(rep.Get("dav")),
		pyStr(rep.Get("tdsc")), pyStr(rep.Get("tsc")), pyStr(rep.Get("wfl")), dfl)

	serial, isStr := rep.Get("serial").(string)
	if !isStr {
		s.Log.Errorf("'%T' object has no attribute 'replace'", rep.Get("serial"))
		internalError(w)
		return
	}
	gd, dav := pyStr(rep.Get("gd")), pyStr(rep.Get("dav"))
	if machine := s.Data.Arcade.GetMachine(ctx, serial, 0); machine != nil {
		s.Data.Base.LogEvent(ctx, "allnet", "DL_REPORT", sevInfo, msg, rep, 0, machine.Int("arcade"), machine.Int("id"), clientIP, gd, dav)
	} else {
		msg = "Unknown serial " + msg
		s.Data.Base.LogEvent(ctx, "allnet", "DL_REPORT_UNREG", sevInfo, msg, rep, 0, 0, 0, clientIP, gd, dav)
	}
	s.Log.Infof("%s", msg)
	text(w, "OK")
}

// HandleLoaderstaterecorder is AllnetServlet.handle_loaderstaterecorder.
func (s *Servlet) HandleLoaderstaterecorder(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	data, err := httpx.Body(r)
	if err != nil || !validUTF8(data) {
		internalError(w)
		return
	}
	reqDict := parseQsl(strings.Split(string(data), "\r\n")[0])
	ip := httpx.ClientIP(r)
	if !reqDict.Has("serial") || !reqDict.Has("nb_dld") || !reqDict.Has("nb_ftd") || !reqDict.Has("dld_st") {
		text(w, "NG")
		return
	}
	serial := reqDict.Str("serial")
	msg := fmt.Sprintf("LoaderStateRecorder Request from %s %s: %s/%s Files download (State: %s)", ip, serial, reqDict.Str("nb_dld"), reqDict.Str("nb_ftd"), reqDict.Str("dld_st"))
	if machine := s.Data.Arcade.GetMachine(ctx, serial, 0); machine != nil {
		s.Data.Base.LogEvent(ctx, "allnet", "LSR_REPORT", sevInfo, msg, reqDict, 0, machine.Int("arcade"), machine.Int("id"), ip, "", "")
	} else {
		msg = "Unregistered " + msg
		s.Data.Base.LogEvent(ctx, "allnet", "LSR_REPORT_UNREG", sevInfo, msg, reqDict, 0, 0, 0, ip, "", "")
	}
	s.Log.Infof("%s", msg)
	text(w, "OK")
}

// HandleAlive is AllnetServlet.handle_alive.
func (s *Servlet) HandleAlive(w http.ResponseWriter, r *http.Request) { text(w, "OK") }

// HandleNaomitest is AllnetServlet.handle_naomitest.
func (s *Servlet) HandleNaomitest(w http.ResponseWriter, r *http.Request) { text(w, "naomi ok") }

// MainRoutes are the allnet routes core/app.py adds to the main app.
func (s *Servlet) MainRoutes() []router.Route {
	routes := []router.Route{
		router.R("/sys/servlet/PowerOn", s.HandlePoweron, "GET", "POST"),
		router.R("/net/initialize", s.HandlePoweron, "GET", "POST"),
		router.R("/sys/servlet/DownloadOrder", s.HandleDlorder, "GET", "POST"),
		router.R("/net/delivery/instruction", s.HandleDlorder, "GET", "POST"),
		router.R("/sys/servlet/LoaderStateRecorder", s.HandleLoaderstaterecorder, "GET", "POST"),
		router.R("/sys/servlet/Alive", s.HandleAlive, "GET", "POST"),
		router.R("/naomitest.html", s.HandleNaomitest),
	}
	return append(routes, s.UpdateRoutes()...)
}

// StandaloneRoutes are the routes of app_allnet in core/allnet.py.
func (s *Servlet) StandaloneRoutes() []router.Route {
	routes := []router.Route{
		router.R("/sys/servlet/PowerOn", s.HandlePoweron, "GET", "POST"),
		router.R("/sys/servlet/DownloadOrder", s.HandleDlorder, "GET", "POST"),
		router.R("/sys/servlet/LoaderStateRecorder", s.HandleLoaderstaterecorder, "GET", "POST"),
		router.R("/sys/servlet/Alive", s.HandleAlive, "GET", "POST"),
		router.R("/naomitest.html", s.HandleNaomitest),
	}
	return append(routes, s.UpdateRoutes()...)
}

// UpdateRoutes are the report-api and dl/ini routes, present only when
// allnet.allow_online_updates is set.
func (s *Servlet) UpdateRoutes() []router.Route {
	if !s.Cfg.Allnet.AllowOnlineUpdates() {
		return nil
	}
	return []router.Route{
		router.R("/report-api/Report", s.HandleDlorderReport, "POST"),
		router.R("/dl/ini/{file:str}", s.HandleDlorderIni),
	}
}

type jsonNumber = json.Number
