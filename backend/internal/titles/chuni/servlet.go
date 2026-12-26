// Package chuni is the CHUNITHM title servlet: a port of titles/chuni
// (index.py, base.py and every version module).
package chuni

import (
	"bytes"
	"compress/zlib"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha1"
	"encoding/hex"
	"fmt"
	"net/http"
	"reflect"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/pbkdf2"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
)

// HoneypotHeaderName is HONEYPOT_HEADER_NAME.
const HoneypotHeaderName = "X-Cozynet-Version"

func init() {
	title.Register(title.Module{
		Name:      "chuni",
		GameCodes: []string{chuniconst.GameCode, chuniconst.GameCodeNew, chuniconst.GameCodeInt},
		IsEnabled: IsGameEnabled,
		New: func(env *title.Env) (title.Servlet, error) {
			return NewChuniServlet(env.Core, env.CfgDir, chunidb.New(env.Data))
		},
	})
}

// IsGameEnabled is ChuniServlet.is_game_enabled.
func IsGameEnabled(gameCode string, core *config.Core, cfgDir string) bool {
	cfg, err := LoadChuniConfig(cfgDir)
	if err != nil {
		return false
	}
	return cfg.Server.Enable()
}

// versionRange is one range(lo, hi): internal version entry of
// version_to_internal_version.
type versionRange struct{ lo, hi, internal int }

var versionToInternalVersion = map[string][]versionRange{
	chuniconst.GameCode: {
		{100, 105, chuniconst.VerChunithm},
		{105, 110, chuniconst.VerChunithmPlus},
		{110, 115, chuniconst.VerChunithmAir},
		{115, 120, chuniconst.VerChunithmAirPlus},
		{120, 125, chuniconst.VerChunithmStar},
		{125, 130, chuniconst.VerChunithmStarPlus},
		{130, 135, chuniconst.VerChunithmAmazon},
		{135, 140, chuniconst.VerChunithmAmazonPlus},
		{140, 145, chuniconst.VerChunithmCrystal},
		{145, 150, chuniconst.VerChunithmCrystalPlus},
		{150, 200, chuniconst.VerChunithmParadise},
	},
	chuniconst.GameCodeNew: {
		{200, 205, chuniconst.VerChunithmNew},
		{205, 210, chuniconst.VerChunithmNewPlus},
		{210, 215, chuniconst.VerChunithmSun},
		{215, 220, chuniconst.VerChunithmSunPlus},
		{220, 225, chuniconst.VerChunithmLuminous},
		{225, 230, chuniconst.VerChunithmLuminousPlus},
		{230, 240, chuniconst.VerChunithmVerse},
		{240, 245, chuniconst.VerChunithmXVerse},
		{245, 250, chuniconst.VerChunithmXVerseX},
		{250, 255, chuniconst.VerChunithmMate},
		{255, 260, chuniconst.VerChunithmMatePlus},
	},
	chuniconst.GameCodeInt: {
		{100, 105, chuniconst.VerChunithmCrystalPlus}, // SUPERSTAR
		{105, 110, chuniconst.VerChunithmParadise},    // SUPERSTAR PLUS
		{110, 115, chuniconst.VerChunithmNew},
		{115, 120, chuniconst.VerChunithmNewPlus},
		{120, 125, chuniconst.VerChunithmSun},
		{125, 130, chuniconst.VerChunithmSunPlus},
		{130, 135, chuniconst.VerChunithmLuminous},
		{135, 140, chuniconst.VerChunithmLuminousPlus},
		{140, 150, chuniconst.VerChunithmVerse},
		{150, 155, chuniconst.VerChunithmXVerse},
		{155, 160, chuniconst.VerChunithmXVerseX},
		{160, 165, chuniconst.VerChunithmMate},
		{165, 170, chuniconst.VerChunithmMatePlus},
	},
	chuniconst.GameCodeCn: {
		{100, 110, chuniconst.VerChunithmNew},
		{110, 120, chuniconst.VerChunithmNewPlus},
		{120, 130, chuniconst.VerChunithmLuminous},
		{130, 140, chuniconst.VerChunithmVerse},
	},
}

// InternalVersion maps a game code and client ROM version to its internal
// version. Returns (-1, false) for unknown game codes or out-of-range ROMs so
// future unmapped builds fail closed instead of downgrading to an older release.
func InternalVersion(gameCode string, version int) (int, bool) {
	ranges, ok := versionToInternalVersion[gameCode]
	if !ok {
		return -1, false
	}
	for _, r := range ranges {
		if version >= r.lo && version < r.hi {
			return r.internal, true
		}
	}
	return -1, false
}

// resolveInternalVersion prefers the DB-backed diana_game_rom_ranges catalog
// when available and falls back to compiled ranges in DB-less unit tests.
func (s *ChuniServlet) resolveInternalVersion(ctx context.Context, gameCode string, version int) (int, bool) {
	if s != nil && s.Data != nil && s.Data.Data != nil && s.Data.Versions != nil && s.Data.Versions.HasCatalog(ctx, gameCode) {
		if rr, ok := s.Data.Versions.ResolveROM(ctx, gameCode, version); ok {
			return rr.InternalVersion, true
		}
		return -1, false
	}
	return InternalVersion(gameCode, version)
}

// knownIterCounts is known_iter_counts (int keys written as strings).
var knownIterCounts = map[string]int{
	"9": 67, "9_int": 25,
	"10": 44, "10_int": 51,
	"11": 54, "11_int": 49,
	"12": 25, "12_int": 31,
	"13": 70, "13_int": 35,
	"14": 36, "14_int": 36,
	"15": 8, "15_int": 8,
	"16": 56, "16_int": 56,
	"17": 42,
	"18": 14, "18_int": 96,
	"19": 49,
	"20": 41,
	"21": 94,
}

// ChuniServlet is index.py ChuniServlet.
type ChuniServlet struct {
	CoreCfg *config.Core
	CfgDir  string
	GameCfg *ChuniConfig
	Data    *chunidb.Data
	Logger  *logging.Logger
	// HashTable is hash_table: crypto key ("11", "13_int") -> hashed
	// endpoint -> endpoint name.
	HashTable map[string]map[string]string
}

// NewChuniServlet is ChuniServlet.__init__.
func NewChuniServlet(core *config.Core, cfgDir string, data *chunidb.Data) (*ChuniServlet, error) {
	gameCfg, err := LoadChuniConfig(cfgDir)
	if err != nil {
		return nil, err
	}
	s := &ChuniServlet{
		CoreCfg:   core,
		CfgDir:    cfgDir,
		GameCfg:   gameCfg,
		Data:      data,
		Logger:    logging.New(core.Server.LogDir(), "chuni", "Chunithm", gameCfg.Server.Loglevel()),
		HashTable: map[string]map[string]string{},
	}
	s.buildHashTable()
	return s, nil
}

// NewVersion instantiates the handler class for an internal version
// (self.versions[internal_ver](core_cfg, game_cfg)).
func (s *ChuniServlet) NewVersion(internalVer int) any {
	return newVersion(internalVer, s.CoreCfg, s.GameCfg, s.Data, s.Logger)
}

// handlerMethodNames lists the Go handler methods of a version class, the
// equivalent of dir(cls) filtered to the Python handle_*_request methods.
func handlerMethodNames(v any) []string {
	t := reflect.TypeOf(v)
	var out []string
	for i := 0; i < t.NumMethod(); i++ {
		name := t.Method(i).Name
		if strings.HasPrefix(name, "Handle") && len(name) >= 13 {
			out = append(out, name)
		}
	}
	return out
}

// HashEndpoint is the PBKDF2-HMAC-SHA1 endpoint hash the game sends: the
// first 16 bytes (32 hex chars) of the derived key. PBKDF2 output blocks are
// independent, so deriving 16 bytes gives the same prefix as Python's 128.
func HashEndpoint(method string, salt []byte, iter int) string {
	return hex.EncodeToString(pbkdf2.Key([]byte(method), salt, iter, 16, sha1.New))
}

func (s *ChuniServlet) buildHashTable() {
	for version, raw := range s.GameCfg.Crypto.Keys() {
		keys := jsonx.AsList(raw)
		if len(keys) < 3 {
			continue
		}
		versionIdx, err := strconv.Atoi(strings.Split(version, "_")[0])
		if err != nil || versionIdx < 0 || versionIdx > chuniconst.VerChunithmMatePlus {
			s.Logger.Errorf("Invalid crypto key version %s", version)
			continue
		}
		salt, err := hex.DecodeString(jsonx.ToStr(keys[2]))
		if err != nil {
			s.Logger.Errorf("Invalid salt for version %s: %v", version, err)
			continue
		}
		var iterCount int
		if len(keys) >= 4 {
			iterCount = int(jsonx.ToInt(keys[3]))
		} else if n, ok := knownIterCounts[version]; ok {
			iterCount = n
		} else {
			s.Logger.Errorf("Number of iteration rounds for version %s is not known, but it is not specified in the config", version)
			continue
		}
		s.HashTable[version] = map[string]string{}
		for _, method := range handlerMethodNames(s.NewVersion(versionIdx)) {
			methodFixed := method[6 : len(method)-7]
			// This only applies for CHUNITHM NEW International and later for some reason.
			// CHUNITHM SUPERSTAR (PLUS) did not add "Exp" to the endpoint when hashing.
			if strings.HasSuffix(version, "_int") && versionIdx >= chuniconst.VerChunithmNew {
				methodFixed += "C3Exp"
			}
			hashed := HashEndpoint(methodFixed, salt, iterCount)
			s.HashTable[version][hashed] = methodFixed
			s.Logger.Debugf("Hashed v%s method %s with %x to get %s", version, methodFixed, salt, hashed)
		}
	}
}

// Setup is BaseServlet.setup (the hash tables are built at construction,
// like __init__ did).
func (s *ChuniServlet) Setup() error { return nil }

// AllnetInfo is get_allnet_info. Python raised ValueError for a version
// outside the game code's range; this panics with that error (allnet
// answered the exception with stat bad_game).
func (s *ChuniServlet) AllnetInfo(gameCode string, gameVer int, keychip string) (string, string) {
	if gameCode == chuniconst.GameCode && (gameVer < 100 || gameVer >= 200) {
		panic(fmt.Errorf("Invalid version for SDBT: %d", gameVer))
	}
	if gameCode == chuniconst.GameCodeNew && gameVer < 200 {
		panic(fmt.Errorf("Invalid version for SDHD: %d", gameVer))
	}
	titlePath := fmt.Sprintf("%s/%d/%s/", gameCode, gameVer, keychip)
	supportsHTTPS := (gameCode == chuniconst.GameCode && gameVer >= 145) ||
		gameCode == chuniconst.GameCodeNew ||
		gameCode == chuniconst.GameCodeInt ||
		gameCode == chuniconst.GameCodeCn
	useHTTPS := supportsHTTPS && (s.CoreCfg.Server.UseHTTPS() || s.GameCfg.Server.UseHTTPS())
	return fmt.Sprintf("%s/%s", s.CoreCfg.TitleOrigin(useHTTPS), titlePath), s.CoreCfg.TitleHostPort(useHTTPS)
}

// Routes is get_routes.
func (s *ChuniServlet) Routes() []router.Route {
	return []router.Route{
		router.R("/{game:str}/{version:int}/{keychip:str}/ChuniServlet/{endpoint:str}", s.RenderPOST, "POST"),
		router.R("/{game:str}/{version:int}/{keychip:str}/ChuniServlet/MatchingServer/{endpoint:str}", s.RenderPOST, "POST"),
	}
}

func zlibCompress(b []byte) []byte {
	var buf bytes.Buffer
	zw := zlib.NewWriter(&buf)
	_, _ = zw.Write(b)
	_ = zw.Close()
	return buf.Bytes()
}

func zlibDecompress(b []byte) ([]byte, error) {
	zr, err := zlib.NewReader(bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	defer zr.Close()
	return httpx.ReadLimited(zr)
}

// internalServerError is Starlette's answer to an exception escaping the
// endpoint.
func internalServerError(w http.ResponseWriter) {
	router.PlainText(w, http.StatusInternalServerError, "Internal Server Error")
}

// cryptoKey returns the AES cipher for a crypto.keys entry; any problem
// (missing entry, bad hex, bad key or iv length) is an error, like the
// exceptions AES.new raised.
func (s *ChuniServlet) cryptoKey(cfgKey string) (cipher.Block, []byte, error) {
	raw, ok := s.GameCfg.Crypto.Keys()[cfgKey]
	if !ok {
		return nil, nil, fmt.Errorf("KeyError: %s", cfgKey)
	}
	keys := jsonx.AsList(raw)
	if len(keys) < 2 {
		return nil, nil, fmt.Errorf("IndexError: crypto keys for %s", cfgKey)
	}
	ks, ok1 := keys[0].(string)
	ivs, ok2 := keys[1].(string)
	if !ok1 || !ok2 {
		return nil, nil, fmt.Errorf("TypeError: crypto keys for %s are not strings", cfgKey)
	}
	key, err := hex.DecodeString(ks)
	if err != nil {
		return nil, nil, err
	}
	iv, err := hex.DecodeString(ivs)
	if err != nil {
		return nil, nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil, err
	}
	if len(iv) != aes.BlockSize {
		return nil, nil, fmt.Errorf("ValueError: Incorrect IV length")
	}
	return block, iv, nil
}

// getArcade is ArcadeData.get_arcade (not in the shared store yet).
func (s *ChuniServlet) getArcade(ctx context.Context, id any) db.Row {
	return s.Data.DB.One(ctx, "SELECT * FROM "+db.Q("arcade")+" WHERE "+db.Q("id")+" = $1", jsonx.ToInt(id))
}

// callHandler runs a handler the way render_POST's try block did: any
// exception (panic) becomes ok=false.
func (s *ChuniServlet) callHandler(ctx context.Context, h title.HandlerFunc, data *jsonx.Obj, version int, endpoint string) (resp any, ok bool) {
	defer func() {
		if p := recover(); p != nil {
			s.Logger.Errorf("Error handling v%d method %s: %v", version, endpoint, p)
			resp, ok = nil, false
		}
	}()
	return h(ctx, data), true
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

// RenderPOST is render_POST.
func (s *ChuniServlet) RenderPOST(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	gameCode := r.PathValue("game")
	version := httpx.PathInt(r, "version")
	keychip := r.PathValue("keychip")
	endpoint := r.PathValue("endpoint")

	clientIP := httpx.ClientIP(r)
	const contentType = "application/json; charset=utf-8"
	defaultErrorResponse := zlibCompress([]byte(`{"returnCode": 0}`))
	sendDeflate := func(body []byte) {
		w.Header().Set("Content-Encoding", "deflate")
		httpx.Typed(w, http.StatusOK, contentType, body)
	}

	if !s.CoreCfg.Server.AllowUnregisteredSerials() {
		machine := s.Data.Arcade.GetMachine(ctx, keychip, 0)
		if machine == nil {
			s.Logger.Warnf("Unrecognized serial %s attempted connecting to ChuniServlet from %s", keychip, clientIP)
			sendDeflate(defaultErrorResponse)
			return
		}

		// we gottem
		if len(r.Header.Values(HoneypotHeaderName)) > 0 {
			arcade := s.getArcade(ctx, machine.Get("arcade"))
			if arcade == nil {
				// arcade.name on None: AttributeError -> 500
				internalServerError(w)
				return
			}
			s.Logger.Warnf("Serial %s hit the honeypot from %s (arcade.name=%s, arcade.nickname=%s). The keychip will be removed.",
				keychip, clientIP, jsonx.ToStr(arcade.Get("name")), jsonx.ToStr(arcade.Get("nickname")))
			// Python then awaited core_data.arcade.delete_machine(keychip),
			// which ArcadeData does not have: AttributeError -> 500 and the
			// machine is kept.
			internalServerError(w)
			return
		}

		if g := machine.Get("game"); g != nil && jsonx.ToStr(g) != gameCode {
			s.Logger.Warnf("Serial %s attempted connecting to ChuniServlet with bad game ID %s (expected %s)", keychip, gameCode, jsonx.ToStr(g))
			sendDeflate(defaultErrorResponse)
			return
		}

		internalVerForPerm := -1
		if iv, ok := s.resolveInternalVersion(ctx, gameCode, version); ok {
			internalVerForPerm = iv
		}
		allowed, maxAllowed, valid := s.Data.Perm.HasCabinetVersionAccess(
			ctx, machine, "chunithm", gameCode, internalVerForPerm, version, "max_chuni_version",
		)
		if !valid {
			// int > str: TypeError outside any try block
			internalServerError(w)
			return
		}
		if !allowed {
			s.Logger.Warnf("Serial %s attempted connecting to ChuniServlet with a higher version than allowed (%d, allowed %d)",
				keychip, version, maxAllowed)
			w.Header().Set("X-Error-Reason", "Missing "+HoneypotHeaderName+" header")
			sendDeflate(defaultErrorResponse)
			return
		}
	}

	if strings.ToLower(endpoint) == "ping" {
		sendDeflate(zlibCompress([]byte(`{"returnCode": "1"}`)))
		return
	}

	reqRaw, err := httpx.Body(r)
	if err != nil {
		internalServerError(w)
		return
	}

	encryptedRequest := len(r.Header.Values("Chuni-Encoding")) > 0
	compressedRequest := r.Header.Get("Content-Encoding") == "deflate"

	internalVer, known := s.resolveInternalVersion(ctx, gameCode, version)
	if !known {
		s.Logger.Warnf("Received request for unknown game code %s v%d", gameCode, version)
		sendDeflate(defaultErrorResponse)
		return
	}

	var cryptoCfgKey, hashTableKey string
	if gameCode == chuniconst.GameCodeInt {
		cryptoCfgKey = fmt.Sprintf("%d_int", internalVer)
	} else {
		cryptoCfgKey = strconv.Itoa(internalVer)
	}
	hashTableKey = cryptoCfgKey

	// If we receive a Chuni-Encoding header, we're receiving an encrypted request.
	if encryptedRequest {
		endpoint = strings.ToLower(endpoint)

		// In CRYSTAL+/PARADISE, the endpoint name inside the user agent was not obfuscated.
		if internalVer < chuniconst.VerChunithmNew {
			ua := r.Header.Values("User-Agent")
			if len(ua) == 0 {
				// None.split: AttributeError -> 500
				internalServerError(w)
				return
			}
			endpoint = strings.Split(ua[0], "#")[0]
		} else if table, ok := s.HashTable[hashTableKey]; !ok {
			s.Logger.Errorf("v%d does not support encryption, or no keys were entered.", version)
			sendDeflate(defaultErrorResponse)
			return
		} else if name, ok := table[endpoint]; !ok {
			s.Logger.Errorf("No hashes found for v%d endpoint %s", version, endpoint)
			sendDeflate(defaultErrorResponse)
			return
		} else {
			endpoint = name
		}

		block, iv, err := s.cryptoKey(cryptoCfgKey)
		if err == nil && len(reqRaw)%aes.BlockSize != 0 {
			err = fmt.Errorf("ValueError: Data must be padded to 16 byte boundary in CBC mode")
		}
		if err != nil {
			s.Logger.Errorf("Failed to decrypt v%d request to %s: %v", version, endpoint, err)
			sendDeflate(defaultErrorResponse)
			return
		}
		// No unpadding: Python decrypted and kept the padding bytes.
		dec := make([]byte, len(reqRaw))
		cipher.NewCBCDecrypter(block, iv).CryptBlocks(dec, reqRaw)
		reqRaw = dec
	}

	if !encryptedRequest && s.GameCfg.Crypto.EncryptedOnly() && internalVer >= chuniconst.VerChunithmCrystalPlus {
		s.Logger.Errorf("Unencrypted v%d %s request, but config is set to encrypted only: %q", version, endpoint, reqRaw)
		sendDeflate(defaultErrorResponse)
		return
	}

	unzip := reqRaw
	if compressedRequest {
		unzip, err = zlibDecompress(reqRaw)
		if err != nil {
			s.Logger.Errorf("Failed to decompresss v%d %s request: %v", version, endpoint, err)
			sendDeflate(defaultErrorResponse)
			return
		}
	}

	// json.loads(bytes): invalid UTF-8 raised UnicodeDecodeError, which the
	// JSONDecodeError handler did not catch (500).
	if !utf8.Valid(unzip) {
		internalServerError(w)
		return
	}
	parsed, err := jsonx.Decode(unzip)
	if err != nil || bytes.HasPrefix(unzip, []byte("\xef\xbb\xbf")) {
		s.Logger.Errorf("Failed to parse v%d %s request: %v", version, endpoint, err)
		sendDeflate(defaultErrorResponse)
		return
	}
	// A JSON value that is not an object reaches the handler as nil: any
	// data["x"] then raises, like indexing a list or str in Python.
	reqData, _ := parsed.(*jsonx.Obj)

	s.Logger.Infof("v%d %s request from %s", version, endpoint, clientIP)
	s.Logger.Debugf("---> %s", jsonx.Dumps(parsed))

	switch {
	case gameCode == chuniconst.GameCodeInt && version >= 110:
		endpoint = strings.TrimSuffix(endpoint, "C3Exp")
	case gameCode == chuniconst.GameCodeInt && version < 110:
		endpoint = strings.TrimSuffix(endpoint, "Exp")
	case gameCode == chuniconst.GameCodeCn && version >= 100:
		endpoint = strings.TrimSuffix(endpoint, "C3Chn")
	}

	funcToFind := title.HandlerName("handle_" + jsonx.StrictUnderscore(endpoint) + "_request")
	handlerCls := s.NewVersion(internalVer)

	var resp any
	if handler, ok := title.FindHandler(handlerCls, funcToFind); ok {
		var good bool
		resp, good = s.callHandler(ctx, handler, reqData, version, endpoint)
		if !good {
			sendDeflate(defaultErrorResponse)
			return
		}
		if isNone(resp) {
			s.Logger.Warnf("Handler for v%d method %s did not return a value", version, endpoint)
			resp = jsonx.O("returnCode", 1)
		}
	} else {
		s.Logger.Warnf("Unhandled v%d request %s", version, endpoint)
		resp = jsonx.O("returnCode", 1)
	}

	data, err := pyDumps(resp)
	if err != nil {
		// json.dumps raised outside the handler's try block
		s.Logger.Errorf("Failed to serialise v%d %s response: %v", version, endpoint, err)
		internalServerError(w)
		return
	}
	s.Logger.Debugf("<--- %s", data)

	if compressedRequest {
		data = zlibCompress(data)
	}

	if encryptedRequest {
		block, iv, err := s.cryptoKey(cryptoCfgKey)
		if err != nil {
			internalServerError(w)
			return
		}
		padded := pkcs7Pad(data, aes.BlockSize)
		out := make([]byte, len(padded))
		cipher.NewCBCEncrypter(block, iv).CryptBlocks(out, padded)
		data = out
		if !compressedRequest {
			// del headers["Content-Encoding"] on a dict without it: KeyError -> 500
			internalServerError(w)
			return
		}
		w.Header().Set("Chuni-Encoding", r.Header.Values("Chuni-Encoding")[0])
		httpx.Typed(w, http.StatusOK, contentType, data)
		return
	}

	if compressedRequest {
		sendDeflate(data)
		return
	}
	httpx.Typed(w, http.StatusOK, contentType, data)
}

// pkcs7Pad is Crypto.Util.Padding.pad(data, block_size).
func pkcs7Pad(b []byte, size int) []byte {
	n := size - len(b)%size
	return append(append([]byte{}, b...), bytes.Repeat([]byte{byte(n)}, n)...)
}
