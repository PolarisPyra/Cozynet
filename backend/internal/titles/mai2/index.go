// Package mai2 is the maimai / maimai DX title servlet: a port of
// titles/mai2 (index.py, base.py, dx.py, every version module, the data
// layer and read.py).
package mai2

import (
	"bytes"
	"compress/zlib"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/md5"
	"encoding/hex"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// Fixed bodies the servlet answers with (before zlib).
var (
	bodyPing       = []byte(`{"returnCode": "1"}`)
	bodyStatZero   = []byte(`{"stat": "0"}`)
	bodyReturnZero = []byte(`{"returnCode": "0"}`)
)

// GameCodes is __init__.game_codes.
var GameCodes = []string{
	GameCodeDX,
	GameCodeFinale,
	GameCodeMilk,
	GameCodeMurasaki,
	GameCodePink,
	GameCodeOrange,
	GameCodeGreen,
	GameCode,
	GameCodeDXInt,
}

func init() {
	title.Register(title.Module{
		Name:      "mai2",
		GameCodes: GameCodes,
		IsEnabled: IsGameEnabled,
		New: func(env *title.Env) (title.Servlet, error) {
			return NewServlet(env)
		},
	})
	title.RegisterReader(GameCodes, Read)
}

// LoadConfig reads {cfgDir}/mai2.yaml (all defaults when it is missing).
func LoadConfig(cfgDir string) (*Config, error) {
	t, err := config.Load("mai2", filepath.Join(cfgDir, ConfigName))
	if err != nil {
		return nil, err
	}
	return NewConfig(t), nil
}

// IsGameEnabled is Mai2Servlet.is_game_enabled.
func IsGameEnabled(gameCode string, core *config.Core, cfgDir string) bool {
	cfg, err := LoadConfig(cfgDir)
	if err != nil {
		return false
	}
	return cfg.ServerEnable()
}

// Servlet is index.py Mai2Servlet.
type Servlet struct {
	Core    *config.Core
	CfgDir  string
	GameCfg *Config
	Data    *Data
	Logger  *logging.Logger
	// HashTable is hash_table: internal version -> md5(endpoint + salt)
	// -> endpoint name.
	HashTable map[int]map[string]string
}

// NewServlet is Mai2Servlet.__init__.
func NewServlet(env *title.Env) (*Servlet, error) {
	cfg, err := LoadConfig(env.CfgDir)
	if err != nil {
		return nil, err
	}
	s := &Servlet{
		Core:      env.Core,
		CfgDir:    env.CfgDir,
		GameCfg:   cfg,
		Data:      NewData(env.Data),
		Logger:    env.Logger("mai2", "Mai2", cfg.ServerLoglevel()),
		HashTable: map[int]map[string]string{},
	}
	s.buildHashTable()
	return s, nil
}

// NewVersion is self.versions[internal_ver](core_cfg, game_cfg). The slots
// Python left as None (versions 1 to 11) give nil.
func NewVersion(ver int, core *config.Core, cfg *Config, data *Data, log *logging.Logger) any {
	switch ver {
	case VerMaimai:
		return NewBase(core, cfg, data, log)
	case VerMaimaiFinale:
		return NewFinale(core, cfg, data, log)
	case VerMaimaiDX:
		return NewDX(core, cfg, data, log)
	case VerMaimaiDXPlus:
		return NewDXPlus(core, cfg, data, log)
	case VerMaimaiDXSplash:
		return NewSplash(core, cfg, data, log)
	case VerMaimaiDXSplashPlus:
		return NewSplashPlus(core, cfg, data, log)
	case VerMaimaiDXUniverse:
		return NewUniverse(core, cfg, data, log)
	case VerMaimaiDXUniversePlus:
		return NewUniversePlus(core, cfg, data, log)
	case VerMaimaiDXFestival:
		return NewFestival(core, cfg, data, log)
	case VerMaimaiDXFestivalPlus:
		return NewFestivalPlus(core, cfg, data, log)
	case VerMaimaiDXBuddies:
		return NewBuddies(core, cfg, data, log)
	case VerMaimaiDXBuddiesPlus:
		return NewBuddiesPlus(core, cfg, data, log)
	case VerMaimaiDXPrism:
		return NewPrism(core, cfg, data, log)
	case VerMaimaiDXPrismPlus:
		return NewPrismPlus(core, cfg, data, log)
	case VerMaimaiDXCircle:
		return NewCircle(core, cfg, data, log)
	}
	return nil
}

func (s *Servlet) newVersion(ver int) any {
	return NewVersion(ver, s.Core, s.GameCfg, s.Data, s.Logger)
}

// HandlerMethodNames lists a version object's handler methods, the
// equivalent of dir(cls) (every non-dunder attribute of the Python classes
// is a handle_*_request method).
func HandlerMethodNames(v any) []string {
	t := reflect.TypeOf(v)
	var out []string
	for i := 0; i < t.NumMethod(); i++ {
		name := t.Method(i).Name
		if strings.HasPrefix(name, "Handle") && strings.HasSuffix(name, "Request") {
			out = append(out, name)
		}
	}
	return out
}

// HashEndpoint is MD5.new((method_fixed + salt).encode()).hexdigest().
func HashEndpoint(method, salt string) string {
	sum := md5.Sum([]byte(method + salt))
	return hex.EncodeToString(sum[:])
}

func (s *Servlet) buildHashTable() {
	for verStr, raw := range s.GameCfg.CryptoKeys() {
		version, err := strconv.Atoi(verStr)
		if err != nil {
			// Python compared the str key with an int: TypeError.
			s.Logger.Errorf("Invalid crypto key version %s", verStr)
			continue
		}
		if version < VerMaimaiDX {
			continue
		}
		keys := jsonx.AsList(raw)
		if len(keys) < 3 {
			continue
		}
		cls := s.newVersion(version)
		if cls == nil {
			// self.versions[version]: IndexError
			s.Logger.Errorf("Invalid crypto key version %d", version)
			continue
		}
		s.HashTable[version] = map[string]string{}
		salt := jsonx.ToStr(keys[2])
		for _, method := range HandlerMethodNames(cls) {
			// handle_method_api_request -> HandleMethodApiRequest
			// remove the first 6 chars and the final 7 chars to get the
			// canonical endpoint name.
			fixed := method[6 : len(method)-7]
			hashed := HashEndpoint(fixed, salt)
			s.HashTable[version][hashed] = fixed
			s.Logger.Debugf("Hashed v%d method %s with %s to get %s", version, fixed, salt, hashed)
		}
	}
}

// AllnetInfo is get_allnet_info.
func (s *Servlet) AllnetInfo(gameCode string, gameVer int, keychip string) (string, string) {
	if !s.checkMachineVersion(context.Background(), gameCode, keychip, gameVer, "allnet") {
		panic(fmt.Errorf("serial %s is not allowed for %s v%d", keychip, gameCode, gameVer))
	}
	supportsHTTPS := gameCode == GameCodeDX || gameCode == GameCodeDXInt || gameCode == GameCodeDXCN
	useHTTPS := supportsHTTPS && (s.Core.Server.UseHTTPS() || s.GameCfg.ServerUseHTTPS())
	return fmt.Sprintf("%s/%s/%d/", s.Core.TitleOrigin(useHTTPS), gameCode, gameVer), s.Core.TitleHostPort(useHTTPS)
}

func (s *Servlet) resolveDXInternalVersion(ctx context.Context, gameCode string, version int) int {
	if s != nil && s.Data != nil && s.Data.Data != nil && s.Data.Versions != nil && s.Data.Versions.HasCatalog(ctx, gameCode) {
		if rr, ok := s.Data.Versions.ResolveROM(ctx, gameCode, version); ok {
			return rr.InternalVersion
		}
		return -1
	}
	return DXInternalVersion(gameCode, version)
}

func (s *Servlet) checkMachineVersion(ctx context.Context, gameCode, keychip string, version int, clientIP string) bool {
	if s.Core == nil || s.Core.Server.AllowUnregisteredSerials() {
		return true
	}
	if s.Data == nil || s.Data.Data == nil || s.Data.DB == nil || s.Data.DB.Pool == nil || s.Data.Perm == nil {
		return true
	}
	if gameCode != GameCodeDX && gameCode != GameCodeDXInt && gameCode != GameCodeDXCN {
		return true
	}
	internalVer := s.resolveDXInternalVersion(ctx, gameCode, version)
	if keychip == "" {
		if ok, _ := s.Data.Perm.PublicCabinetAllowed(ctx, "maimaidx", gameCode, internalVer, version); ok {
			return true
		}
		s.Logger.Warnf("Request without keychip attempted connecting to Mai2 v%d from %s", version, clientIP)
		return false
	}
	machine := s.Data.Arcade.GetMachine(ctx, keychip, 0)
	if machine == nil {
		if ok, _ := s.Data.Perm.PublicCabinetAllowed(ctx, "maimaidx", gameCode, internalVer, version); ok {
			return true
		}
		s.Logger.Warnf("Unrecognized serial %s attempted connecting to Mai2 v%d from %s", keychip, version, clientIP)
		return false
	}
	allowed, maxAllowed, valid := s.Data.Perm.HasCabinetVersionAccess(
		ctx, machine, "maimaidx", gameCode, internalVer, version, "max_mai2_version",
	)
	if !valid {
		s.Logger.Warnf("Serial %s has invalid max_mai2_version in machine data", keychip)
		return false
	}
	if !allowed {
		s.Logger.Warnf("Serial %s attempted connecting to Mai2 with a higher version than allowed (%d, allowed %d)", keychip, version, maxAllowed)
		return false
	}
	return true
}

func (s *Servlet) checkRequestVersion(ctx context.Context, gameCode string, reqData *jsonx.Obj, internalVer, version int, clientIP string) bool {
	if s.Core == nil || s.Core.Server.AllowUnregisteredSerials() {
		return true
	}
	if s.Data == nil || s.Data.Data == nil || s.Data.DB == nil || s.Data.DB.Pool == nil || s.Data.Perm == nil {
		return true
	}
	if reqData != nil {
		if cid, ok := reqData.Lookup("clientId"); ok && cid != nil {
			if keychip := strings.TrimSpace(jsonx.ToStr(cid)); keychip != "" {
				return s.checkMachineVersion(ctx, gameCode, keychip, version, clientIP)
			}
		}
		if pid, ok := reqData.Lookup("placeId"); ok && pid != nil {
			if arcadeID := jsonx.ToInt(pid); arcadeID > 0 {
				allowed, _, valid := s.Data.Perm.HasCabinetVersionAccess(
					ctx, jsonx.O("arcade", arcadeID), "maimaidx", gameCode, internalVer, version, "",
				)
				if valid && allowed {
					return true
				}
				s.Logger.Warnf("Arcade %d blocked from connecting to Mai2 v%d from %s", arcadeID, version, clientIP)
				return false
			}
		}
	}
	if ok, _ := s.Data.Perm.PublicCabinetAllowed(ctx, "maimaidx", gameCode, internalVer, version); ok {
		return true
	}
	s.Logger.Warnf("Unauthenticated Mai2 v%d request blocked from %s", version, clientIP)
	return false
}

// Setup is setup: create the photo and movie upload directories.
func (s *Servlet) Setup() error {
	mk := func(enabled bool, dir, what string) {
		if !enabled || dir == "" {
			return
		}
		if _, err := os.Stat(dir); err == nil {
			return
		}
		if err := os.Mkdir(dir, 0o750); err != nil {
			s.Logger.Errorf("Failed to make %s upload directory at %s", what, dir)
		}
	}
	mk(s.GameCfg.UploadsPhotos(), s.GameCfg.UploadsPhotosDir(), "photo")
	mk(s.GameCfg.UploadsMovies(), s.GameCfg.UploadsMoviesDir(), "movie")
	return nil
}

// Routes is get_routes.
func (s *Servlet) Routes() []router.Route {
	return []router.Route{
		router.R("/{game:str}/{version:int}/MaimaiServlet/api/movie/{endpoint:str}", s.HandleMovie, "GET", "POST"),
		router.R("/{game:str}/{version:int}/MaimaiServlet/old/{endpoint:str}", s.HandleOldSrv),
		router.R("/{game:str}/{version:int}/MaimaiServlet/old/{endpoint:str}/{placeid:str}/{keychip:str}/{userid:int}", s.HandleOldSrvUserdata),
		router.R("/{game:str}/{version:int}/MaimaiServlet/old/{endpoint:str}/{userid:int}", s.HandleOldSrvUserdata),
		router.R("/{game:str}/{version:int}/MaimaiServlet/old/{endpoint:str}/{userid:int}", s.HandleOldSrvUserdata),
		router.R("/{game:str}/{version:int}/MaimaiServlet/usbdl/{endpoint:str}", s.HandleUsbdl),
		router.R("/{game:str}/{version:int}/MaimaiServlet/deliver/{endpoint:str}", s.HandleDeliver),
		router.R("/{game:str}/{version:int}/MaimaiServlet/{endpoint:str}", s.HandleMai, "POST"),
		router.R("/{game:str}/{version:int}/Maimai2Servlet/{endpoint:str}", s.HandleMai2, "POST"),
	}
}

// zlibCompress is zlib.compress(b) (level 6, the Python default).
func zlibCompress(b []byte) []byte {
	var buf bytes.Buffer
	zw, _ := zlib.NewWriterLevel(&buf, 6)
	_, _ = zw.Write(b)
	_ = zw.Close()
	return buf.Bytes()
}

// zlibDecompress is zlib.decompress(b): data after the end of the stream is
// ignored.
func zlibDecompress(b []byte) ([]byte, error) {
	zr, err := zlib.NewReader(bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	defer zr.Close()
	return httpx.ReadLimited(zr)
}

func internalServerError(w http.ResponseWriter) {
	router.PlainText(w, http.StatusInternalServerError, "Internal Server Error")
}

// pyJSONLoads is json.loads(bytes). ok is false where Python raised (the
// servlets called it outside any try block, so that is a 500). A UTF-8 BOM
// is accepted, like json.detect_encoding's utf-8-sig.
func pyJSONLoads(b []byte) (any, bool) {
	b = bytes.TrimPrefix(b, []byte("\xef\xbb\xbf"))
	if !utf8.Valid(b) {
		return nil, false
	}
	v, err := jsonx.Decode(b)
	if err != nil {
		return nil, false
	}
	return v, true
}

// HandleMovie is handle_movie: JSONResponse() without content raised
// TypeError, so every request got a 500.
func (s *Servlet) HandleMovie(w http.ResponseWriter, r *http.Request) {
	internalServerError(w)
}

// HandleUsbdl is handle_usbdl.
func (s *Servlet) HandleUsbdl(w http.ResponseWriter, r *http.Request) {
	httpx.Raw(w, []byte("OK"))
}

// HandleDeliver is handle_deliver.
func (s *Servlet) HandleDeliver(w http.ResponseWriter, r *http.Request) {
	httpx.Empty(w, http.StatusNotFound)
}

// HandleOldSrv is handle_old_srv.
func (s *Servlet) HandleOldSrv(w http.ResponseWriter, r *http.Request) {
	s.Logger.Infof("v%s old server %s", r.PathValue("version"), r.PathValue("endpoint"))
	httpx.Raw(w, zlibCompress([]byte("ok")))
}

// HandleOldSrvUserdata is handle_old_srv_userdata.
func (s *Servlet) HandleOldSrvUserdata(w http.ResponseWriter, r *http.Request) {
	s.Logger.Infof("v%s old server %s", r.PathValue("version"), r.PathValue("endpoint"))
	httpx.Raw(w, zlibCompress([]byte("{}")))
}

// OldInternalVersion is handle_mai's client version -> internal version.
func OldInternalVersion(version int) int {
	switch {
	case version < 110:
		return VerMaimai
	case version < 120:
		return VerMaimaiPlus
	case version < 130:
		return VerMaimaiGreen
	case version < 140:
		return VerMaimaiGreenPlus
	case version < 150:
		return VerMaimaiOrange
	case version < 160:
		return VerMaimaiOrangePlus
	case version < 170:
		return VerMaimaiPink
	case version < 180:
		return VerMaimaiPinkPlus
	case version < 185:
		return VerMaimaiMurasaki
	case version < 190:
		return VerMaimaiMurasakiPlus
	case version < 195:
		return VerMaimaiMilk
	case version < 197:
		return VerMaimaiMilkPlus
	}
	return VerMaimaiFinale
}

type verRange struct{ hi, ver int }

// dxVersions is handle_mai2's compiled fallback version table per game code:
// the first range whose upper bound is above the client version wins; unknown
// or future versions above all known ranges return -1 (fail closed).
var dxVersions = map[string][]verRange{
	GameCodeDX: {
		{110, VerMaimaiDX}, {114, VerMaimaiDXPlus}, {117, VerMaimaiDXSplash},
		{120, VerMaimaiDXSplashPlus}, {125, VerMaimaiDXUniverse}, {130, VerMaimaiDXUniversePlus},
		{135, VerMaimaiDXFestival}, {140, VerMaimaiDXFestivalPlus}, {145, VerMaimaiDXBuddies},
		{150, VerMaimaiDXBuddiesPlus}, {155, VerMaimaiDXPrism}, {160, VerMaimaiDXPrismPlus},
		{165, VerMaimaiDXCircle}, {170, VerMaimaiDXCirclePlus}, {175, VerMaimaiDXMagical},
	},
	GameCodeDXInt: {
		{105, VerMaimaiDX}, {110, VerMaimaiDXPlus}, {115, VerMaimaiDXSplash},
		{120, VerMaimaiDXSplashPlus}, {125, VerMaimaiDXUniverse}, {130, VerMaimaiDXUniversePlus},
		{135, VerMaimaiDXFestival}, {140, VerMaimaiDXFestivalPlus}, {145, VerMaimaiDXBuddies},
		{150, VerMaimaiDXBuddiesPlus}, {155, VerMaimaiDXPrism}, {160, VerMaimaiDXPrismPlus},
		{165, VerMaimaiDXCircle}, {170, VerMaimaiDXCirclePlus}, {175, VerMaimaiDXMagical},
	},
	GameCodeDXCN: {
		{105, VerMaimaiDX}, {110, VerMaimaiDXPlus}, {115, VerMaimaiDXSplash},
		{120, VerMaimaiDXSplashPlus}, {125, VerMaimaiDXUniverse}, {130, VerMaimaiDXUniversePlus},
		{135, VerMaimaiDXFestival}, {140, VerMaimaiDXFestivalPlus}, {145, VerMaimaiDXBuddies},
		{150, VerMaimaiDXBuddiesPlus}, {155, VerMaimaiDXPrism},
	},
}

// DXInternalVersion is handle_mai2's game code + client version -> internal
// version mapping. Returns -1 for unknown game codes or out-of-range ROMs.
func DXInternalVersion(gameCode string, version int) int {
	for _, r := range dxVersions[gameCode] {
		if version < r.hi {
			return r.ver
		}
	}
	return -1
}

func isHex32(s string) bool {
	if len(s) != 32 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f' || c >= 'A' && c <= 'F') {
			return false
		}
	}
	return true
}

// fromHex is bytes.fromhex: whitespace between byte pairs is skipped.
func fromHex(v any) ([]byte, error) {
	s, ok := v.(string)
	if !ok {
		return nil, fmt.Errorf("TypeError: fromhex() argument must be str, not %T", v)
	}
	s = strings.Map(func(r rune) rune {
		switch r {
		case ' ', '\t', '\n', '\r', '\v', '\f':
			return -1
		}
		return r
	}, s)
	return hex.DecodeString(s)
}

// cryptoKey is AES.new(bytes.fromhex(keys[ver][0]), AES.MODE_CBC,
// bytes.fromhex(keys[ver][1])); every failure is an error, like the
// exceptions it raised.
func (s *Servlet) cryptoKey(ver int) (cipher.Block, []byte, error) {
	keys := jsonx.AsList(s.GameCfg.CryptoKeys()[strconv.Itoa(ver)])
	if len(keys) < 2 {
		return nil, nil, fmt.Errorf("IndexError: crypto keys for %d", ver)
	}
	key, err := fromHex(keys[0])
	if err != nil {
		return nil, nil, err
	}
	iv, err := fromHex(keys[1])
	if err != nil {
		return nil, nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil, err
	}
	if len(iv) != aes.BlockSize {
		return nil, nil, fmt.Errorf("ValueError: Incorrect IV length (it must be 16 bytes long)")
	}
	return block, iv, nil
}

// pkcs7Pad is Crypto.Util.Padding.pad(data, block_size).
func pkcs7Pad(b []byte, size int) []byte {
	n := size - len(b)%size
	return append(append([]byte{}, b...), bytes.Repeat([]byte{byte(n)}, n)...)
}

func isNone(v any) bool {
	if v == nil {
		return true
	}
	if o, ok := v.(*jsonx.Obj); ok && o == nil {
		return true
	}
	return false
}

// findHandler is hasattr/getattr(handler_cls, "handle_" +
// inflection.underscore(endpoint) + "_request"). The Go method is the
// camelized Python name; the round trip check keeps names Python would not
// have had (say "handle_get__user_..._request") from matching.
func findHandler(cls any, endpoint string) (title.HandlerFunc, bool) {
	pyName := "handle_" + jsonx.Underscore(endpoint) + "_request"
	goName := title.HandlerName(pyName)
	if jsonx.Underscore(goName) != pyName {
		return nil, false
	}
	return title.FindHandler(cls, goName)
}

// callHandler runs a handler inside Python's try/except Exception: any
// panic is an exception and gives ok=false.
func (s *Servlet) callHandler(ctx context.Context, h title.HandlerFunc, data *jsonx.Obj, version int, endpoint string) (resp any, ok bool) {
	defer func() {
		if p := recover(); p != nil {
			if p == http.ErrAbortHandler {
				panic(p)
			}
			s.Logger.Errorf("Error handling v%d method %s - %v", version, endpoint, p)
			resp, ok = nil, false
		}
	}()
	return h(ctx, data), true
}

// dispatch is the shared tail of handle_mai and handle_mai2: find and run
// the handler, and serialise its answer. errBody is what the except clause
// returned. A nil result means json.loads or the version lookup failed
// outside the try block (500). json.dumps failures panic, which the router
// turns into a 500 as Starlette did.
func (s *Servlet) dispatch(ctx context.Context, r *http.Request, internalVer, version int, endpoint string, unzip, errBody []byte) []byte {
	parsed, ok := pyJSONLoads(unzip)
	if !ok {
		return nil
	}
	s.Logger.Infof("v%d %s request from %s", version, endpoint, httpx.ClientIP(r))
	s.Logger.Debugf("%s", pyDumps(parsed))

	reqData, _ := parsed.(*jsonx.Obj)
	if gameCode := r.PathValue("game"); gameCode == GameCodeDX || gameCode == GameCodeDXInt || gameCode == GameCodeDXCN {
		if !s.checkRequestVersion(ctx, gameCode, reqData, internalVer, version, httpx.ClientIP(r)) {
			return errBody
		}
	}
	cls := s.newVersion(internalVer)
	if cls == nil {
		// self.versions[internal_ver] is None: TypeError
		return nil
	}
	var resp any
	if h, found := findHandler(cls, endpoint); found {
		var good bool
		resp, good = s.callHandler(ctx, h, reqData, version, endpoint)
		if !good {
			return errBody
		}
	} else {
		s.Logger.Warnf("Unhandled v%d request %s", version, endpoint)
		resp = jsonx.O("returnCode", 1)
	}
	if isNone(resp) {
		resp = jsonx.O("returnCode", 1)
	}
	out := pyDumps(resp)
	s.Logger.Debugf("Response %s", out)
	return out
}

// HandleMai is handle_mai (maimai before DX, MaimaiServlet).
func (s *Servlet) HandleMai(w http.ResponseWriter, r *http.Request) {
	endpoint := r.PathValue("endpoint")
	version := httpx.PathInt(r, "version")
	if strings.ToLower(endpoint) == "ping" {
		httpx.Raw(w, zlibCompress(bodyPing))
		return
	}
	reqRaw, err := httpx.Body(r)
	if err != nil {
		internalServerError(w)
		return
	}
	internalVer := OldInternalVersion(version)

	unzip, err := zlibDecompress(reqRaw)
	if err != nil {
		s.Logger.Errorf("Failed to decompress v%d %s request -> %v", version, endpoint, err)
		httpx.Raw(w, zlibCompress(bodyStatZero))
		return
	}
	out := s.dispatch(r.Context(), r, internalVer, version, endpoint, unzip, bodyReturnZero)
	if out == nil {
		internalServerError(w)
		return
	}
	httpx.Raw(w, zlibCompress(out))
}

// HandleMai2 is handle_mai2 (maimai DX, Maimai2Servlet).
func (s *Servlet) HandleMai2(w http.ResponseWriter, r *http.Request) {
	endpoint := r.PathValue("endpoint")
	version := httpx.PathInt(r, "version")
	gameCode := r.PathValue("game")
	statZero := func() { httpx.Raw(w, zlibCompress(bodyStatZero)) }

	if strings.ToLower(endpoint) == "ping" {
		httpx.Raw(w, zlibCompress(bodyPing))
		return
	}
	reqRaw, err := httpx.Body(r)
	if err != nil {
		internalServerError(w)
		return
	}
	internalVer := s.resolveDXInternalVersion(r.Context(), gameCode, version)
	encrypted := false

	if isHex32(endpoint) {
		// If we get a 32 character long hex string, it's a hash and we're
		// dealing with an encrypted request.
		table, ok := s.HashTable[internalVer]
		if !ok {
			s.Logger.Errorf("v%d does not support encryption or no keys entered", version)
			statZero()
			return
		}
		name, ok := table[strings.ToLower(endpoint)]
		if !ok {
			s.Logger.Errorf("No hash found for v%d endpoint %s", version, endpoint)
			statZero()
			return
		}
		endpoint = name

		block, iv, err := s.cryptoKey(internalVer)
		if err == nil && len(reqRaw)%aes.BlockSize != 0 {
			err = fmt.Errorf("ValueError: Data must be padded to 16 byte boundary in CBC mode")
		}
		if err != nil {
			s.Logger.Errorf("Failed to decrypt v%d request to %s: %v", version, endpoint, err)
			statZero()
			return
		}
		dec := make([]byte, len(reqRaw))
		cipher.NewCBCDecrypter(block, iv).CryptBlocks(dec, reqRaw)
		reqRaw = dec
		encrypted = true
	}

	if !encrypted && s.GameCfg.CryptoEncryptedOnly() && version >= 110 {
		s.Logger.Errorf("Unencrypted v%d %s request, but config is set to encrypted only: %q", version, endpoint, reqRaw)
		statZero()
		return
	}

	unzip, err := zlibDecompress(reqRaw)
	if err != nil {
		s.Logger.Errorf("Failed to decompress v%d %s request -> %v", version, endpoint, err)
		statZero()
		return
	}

	switch gameCode {
	case GameCodeDXInt:
		endpoint = strings.ReplaceAll(endpoint, "MaimaiExp", "")
	case GameCodeDXCN:
		endpoint = strings.ReplaceAll(endpoint, "MaimaiChn", "")
	}
	out := s.dispatch(r.Context(), r, internalVer, version, endpoint, unzip, bodyStatZero)
	if out == nil {
		internalServerError(w)
		return
	}
	zipped := zlibCompress(out)
	if !encrypted || version < 110 {
		httpx.Raw(w, zipped)
		return
	}
	block, iv, err := s.cryptoKey(internalVer)
	if err != nil {
		internalServerError(w)
		return
	}
	padded := pkcs7Pad(zipped, aes.BlockSize)
	enc := make([]byte, len(padded))
	cipher.NewCBCEncrypter(block, iv).CryptBlocks(enc, padded)
	httpx.Raw(w, enc)
}
