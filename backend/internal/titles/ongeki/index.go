// Package ongeki is the O.N.G.E.K.I. title servlet: a port of titles/ongeki
// (index.py, base.py, every version module, the database layer and read.py).
package ongeki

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
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"golang.org/x/crypto/pbkdf2"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

func init() {
	title.Register(title.Module{
		Name:      "ongeki",
		GameCodes: []string{GameCode},
		IsEnabled: IsGameEnabled,
		New: func(env *title.Env) (title.Servlet, error) {
			return NewOngekiServlet(env.Core, env.CfgDir, NewData(env.Data))
		},
	})
}

// LoadConfig reads ongeki.yaml from the config directory (all defaults when
// the file does not exist).
func LoadConfig(cfgDir string) (*Config, error) {
	t, err := config.Load("ongeki", filepath.Join(cfgDir, ConfigName))
	if err != nil {
		return nil, err
	}
	return NewConfig(t), nil
}

// IsGameEnabled is OngekiServlet.is_game_enabled.
func IsGameEnabled(gameCode string, core *config.Core, cfgDir string) bool {
	cfg, err := LoadConfig(cfgDir)
	if err != nil {
		return false
	}
	return cfg.ServerEnable()
}

// HashIterations is the PBKDF2 round count of the endpoint hashes ("number
// of iterations is 64 on Bright Memory").
const HashIterations = 64

// hashExtras are the endpoint names Python's dir(version) added on top of
// the handler methods: camelize(attr)[6:-7] of the instance attributes
// (core_cfg, game_cfg, data, logger, game, version -> "",
// date_time_format -> "m", date_time_format_ext -> "meFo",
// date_time_format_short -> "meForm").
var hashExtras = []string{"", "m", "meFo", "meForm"}

// OngekiServlet is index.py OngekiServlet.
type OngekiServlet struct {
	CoreCfg *config.Core
	CfgDir  string
	GameCfg *Config
	Data    *Data
	Logger  *logging.Logger
	// Versions is self.versions, indexed by internal version.
	Versions [VerOngekiRefreshAct2 + 1]any
	// HashTable is hash_table: crypto key version -> hashed endpoint ->
	// endpoint name.
	HashTable map[int]map[string]string
}

// NewOngekiServlet is OngekiServlet.__init__. Errors are the exceptions
// __init__ raised (a crypto key version that is not an index of
// self.versions, a salt that is not hex).
func NewOngekiServlet(core *config.Core, cfgDir string, data *Data) (*OngekiServlet, error) {
	gameCfg, err := LoadConfig(cfgDir)
	if err != nil {
		return nil, err
	}
	logger := logging.New(core.Server.LogDir(), "ongeki", "Ongeki", gameCfg.ServerLoglevel())
	s := &OngekiServlet{
		CoreCfg:   core,
		CfgDir:    cfgDir,
		GameCfg:   gameCfg,
		Data:      data,
		Logger:    logger,
		HashTable: map[int]map[string]string{},
	}
	s.Versions = [...]any{
		NewOngekiBase(core, gameCfg, data, logger),
		NewOngekiPlus(core, gameCfg, data, logger),
		NewOngekiSummer(core, gameCfg, data, logger),
		NewOngekiSummerPlus(core, gameCfg, data, logger),
		NewOngekiRed(core, gameCfg, data, logger),
		NewOngekiRedPlus(core, gameCfg, data, logger),
		NewOngekiBright(core, gameCfg, data, logger),
		NewOngekiBrightMemory(core, gameCfg, data, logger),
		NewOngekiReFresh(core, gameCfg, data, logger),
		NewOngekiReFreshAct2(core, gameCfg, data, logger),
	}
	if err := s.buildHashTable(); err != nil {
		return nil, err
	}
	return s, nil
}

// HandlerMethodNames lists the Go handler methods of a version object, the
// equivalent of dir(version) filtered to the handle_*_request methods.
func HandlerMethodNames(v any) []string {
	t := reflect.TypeOf(v)
	var out []string
	for i := 0; i < t.NumMethod(); i++ {
		name := t.Method(i).Name
		if strings.HasPrefix(name, "Handle") && strings.HasSuffix(name, "Request") && len(name) >= 13 {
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

// pyFromHex is bytes.fromhex: whitespace between byte pairs is skipped.
func pyFromHex(v any) ([]byte, error) {
	s, ok := v.(string)
	if !ok {
		return nil, fmt.Errorf("fromhex() argument must be str, not %s", pyTypeName(v))
	}
	var out []byte
	for i := 0; i < len(s); {
		if c := s[i]; c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\v' || c == '\f' {
			i++
			continue
		}
		if i+1 >= len(s) {
			return nil, fmt.Errorf("non-hexadecimal number found in fromhex() arg at position %d", i+1)
		}
		b, err := hex.DecodeString(s[i : i+2])
		if err != nil {
			return nil, fmt.Errorf("non-hexadecimal number found in fromhex() arg at position %d", i)
		}
		out = append(out, b[0])
		i += 2
	}
	return out, nil
}

// cryptoKeyList is game_cfg.crypto.keys[version] as a sequence plus its
// len() (a string entry has a len too).
func cryptoKeyList(raw any) ([]any, int) {
	switch x := raw.(type) {
	case []any:
		return x, len(x)
	case string:
		return pyIter(x), utf8.RuneCountInString(x)
	case map[string]any:
		return nil, len(x)
	}
	return nil, -1
}

func (s *OngekiServlet) buildHashTable() error {
	for version, raw := range s.GameCfg.CryptoKeys() {
		keys, n := cryptoKeyList(raw)
		if n < 0 {
			return fmt.Errorf("object of type '%s' has no len()", pyTypeName(raw))
		}
		if n < 3 {
			continue
		}
		// Python indexed self.versions with the YAML key: negative ints
		// count from the end, anything else raised.
		v, err := strconv.Atoi(version)
		if err != nil || v >= len(s.Versions) || v < -len(s.Versions) {
			return fmt.Errorf("invalid ongeki crypto key version %q", version)
		}
		idx := v
		if idx < 0 {
			idx += len(s.Versions)
		}
		if keys == nil {
			return fmt.Errorf("KeyError: 2")
		}
		salt, err := pyFromHex(keys[2])
		if err != nil {
			return fmt.Errorf("ongeki crypto key salt for version %s: %w", version, err)
		}
		table := map[string]string{}
		s.HashTable[v] = table
		methods := []string{}
		for _, m := range HandlerMethodNames(s.Versions[idx]) {
			methods = append(methods, m[6:len(m)-7])
		}
		methods = append(methods, hashExtras...)
		for _, fixed := range methods {
			hashed := HashEndpoint(fixed, salt, HashIterations)
			table[hashed] = fixed
			s.Logger.Debugf("Hashed v%d method %s with %x to get %s", v, fixed, salt, hashed)
		}
	}
	return nil
}

// Setup is BaseServlet.setup.
func (s *OngekiServlet) Setup() error { return nil }

// Routes is get_routes.
func (s *OngekiServlet) Routes() []router.Route {
	return []router.Route{
		router.R("/SDDT/{version:int}/{endpoint:str}", s.RenderPOST, "POST"),
	}
}

// AllnetInfo is get_allnet_info.
func (s *OngekiServlet) AllnetInfo(gameCode string, gameVer int, keychip string) (string, string) {
	if !s.checkMachineVersion(context.Background(), keychip, gameVer, "allnet") {
		panic(fmt.Errorf("serial %s is not allowed for %s v%d", keychip, gameCode, gameVer))
	}
	proto := "http"
	if s.GameCfg.ServerUseHTTPS() && gameVer >= 120 {
		proto = "https"
	}
	tPort := ""
	if proto == "https" {
		if p := s.CoreCfg.TitlePortSSL(); p != 443 {
			tPort = fmt.Sprintf(":%d", p)
		}
	} else if p := s.CoreCfg.TitlePort(); p != 80 {
		tPort = fmt.Sprintf(":%d", p)
	}
	host := s.CoreCfg.Server.Hostname()
	return fmt.Sprintf("%s://%s%s/%s/%d/", proto, host, tPort, gameCode, gameVer),
		fmt.Sprintf("%s%s/", host, tPort)
}

func (s *OngekiServlet) resolveInternalVersion(ctx context.Context, version int) int {
	if s != nil && s.Data != nil && s.Data.Data != nil && s.Data.Versions != nil && s.Data.Versions.HasCatalog(ctx, GameCode) {
		if rr, ok := s.Data.Versions.ResolveROM(ctx, GameCode, version); ok {
			return rr.InternalVersion
		}
		return -1
	}
	return InternalVersion(version)
}

func (s *OngekiServlet) checkMachineVersion(ctx context.Context, keychip string, version int, clientIP string) bool {
	if s.CoreCfg == nil || s.CoreCfg.Server.AllowUnregisteredSerials() {
		return true
	}
	if s.Data == nil || s.Data.Data == nil || s.Data.DB == nil || s.Data.DB.Pool == nil || s.Data.Perm == nil {
		return true
	}
	internalVer := s.resolveInternalVersion(ctx, version)
	if keychip == "" {
		if ok, _ := s.Data.Perm.PublicCabinetAllowed(ctx, "ongeki", GameCode, internalVer, version); ok {
			return true
		}
		s.Logger.Warnf("Request without keychip attempted connecting to Ongeki v%d from %s", version, clientIP)
		return false
	}
	machine := s.Data.Arcade.GetMachine(ctx, keychip, 0)
	if machine == nil {
		if ok, _ := s.Data.Perm.PublicCabinetAllowed(ctx, "ongeki", GameCode, internalVer, version); ok {
			return true
		}
		s.Logger.Warnf("Unrecognized serial %s attempted connecting to Ongeki v%d from %s", keychip, version, clientIP)
		return false
	}
	allowed, maxAllowed, valid := s.Data.Perm.HasCabinetVersionAccess(
		ctx, machine, "ongeki", GameCode, internalVer, version, "max_ongeki_version",
	)
	if !valid {
		s.Logger.Warnf("Serial %s has invalid max_ongeki_version in machine data", keychip)
		return false
	}
	if !allowed {
		s.Logger.Warnf("Serial %s attempted connecting to Ongeki with a higher version than allowed (%d, allowed %d)", keychip, version, maxAllowed)
		return false
	}
	return true
}

func (s *OngekiServlet) checkRequestVersion(ctx context.Context, reqData *jsonx.Obj, internalVer, version int, clientIP string) bool {
	if s.CoreCfg == nil || s.CoreCfg.Server.AllowUnregisteredSerials() {
		return true
	}
	if s.Data == nil || s.Data.Data == nil || s.Data.DB == nil || s.Data.DB.Pool == nil || s.Data.Perm == nil {
		return true
	}
	if reqData != nil {
		if cid, ok := reqData.Lookup("clientId"); ok && cid != nil {
			if keychip := strings.TrimSpace(jsonx.ToStr(cid)); keychip != "" {
				return s.checkMachineVersion(ctx, keychip, version, clientIP)
			}
		}
		if pid, ok := reqData.Lookup("placeId"); ok && pid != nil {
			if arcadeID := jsonx.ToInt(pid); arcadeID > 0 {
				allowed, _, valid := s.Data.Perm.HasCabinetVersionAccess(
					ctx, jsonx.O("arcade", arcadeID), "ongeki", GameCode, internalVer, version, "",
				)
				if valid && allowed {
					return true
				}
				s.Logger.Warnf("Arcade %d blocked from connecting to Ongeki v%d from %s", arcadeID, version, clientIP)
				return false
			}
		}
	}
	if ok, _ := s.Data.Perm.PublicCabinetAllowed(ctx, "ongeki", GameCode, internalVer, version); ok {
		return true
	}
	s.Logger.Warnf("Unauthenticated Ongeki v%d request blocked from %s", version, clientIP)
	return false
}

// InternalVersion is render_POST's client version -> internal version map.
func InternalVersion(version int) int {
	switch {
	case version < 105: // 1.0
		return VerOngeki
	case version < 110: // Plus
		return VerOngekiPlus
	case version < 115: // Summer
		return VerOngekiSummer
	case version < 120: // Summer Plus
		return VerOngekiSummerPlus
	case version < 125: // Red
		return VerOngekiRed
	case version < 130: // Red Plus
		return VerOngekiRedPlus
	case version < 135: // Bright
		return VerOngekiBright
	case version < 150: // Bright Memory
		return VerOngekiBrightMemory
	case version < 160: // Re:Fresh
		return VerOngekiRefresh
	case version < 170: // Re:Fresh Act.2
		return VerOngekiRefreshAct2
	}
	return -1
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

// cryptoKey returns the AES cipher for crypto.keys[internalVer]; any
// problem (missing entry, bad hex, bad key or iv length) is an error, like
// the exceptions AES.new raised.
func (s *OngekiServlet) cryptoKey(internalVer int) (cipher.Block, []byte, error) {
	raw, ok := s.GameCfg.CryptoKeys()[strconv.Itoa(internalVer)]
	if !ok {
		return nil, nil, fmt.Errorf("KeyError: %d", internalVer)
	}
	keys, n := cryptoKeyList(raw)
	if keys == nil || n < 2 {
		return nil, nil, fmt.Errorf("IndexError: crypto keys for %d", internalVer)
	}
	key, err := pyFromHex(keys[0])
	if err != nil {
		return nil, nil, err
	}
	iv, err := pyFromHex(keys[1])
	if err != nil {
		return nil, nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil, fmt.Errorf("Incorrect AES key length (%d bytes)", len(key))
	}
	if len(iv) != aes.BlockSize {
		return nil, nil, fmt.Errorf("Incorrect IV length (it must be 16 bytes long)")
	}
	return block, iv, nil
}

// pkcs7Pad is Crypto.Util.Padding.pad(data, block_size).
func pkcs7Pad(b []byte, size int) []byte {
	n := size - len(b)%size
	return append(append([]byte{}, b...), bytes.Repeat([]byte{byte(n)}, n)...)
}

// pyJSONText is the str json.loads(bytes) decodes: the encoding is detected
// like json.detect_encoding (UTF-8 with or without BOM, UTF-16 and UTF-32
// with BOM or by the position of the NUL bytes). A decode error is the
// UnicodeDecodeError json.loads raised.
func pyJSONText(b []byte) ([]byte, error) {
	switch {
	case bytes.HasPrefix(b, []byte{0xff, 0xfe, 0, 0}):
		return decodeUTF32(b[4:], false)
	case bytes.HasPrefix(b, []byte{0, 0, 0xfe, 0xff}):
		return decodeUTF32(b[4:], true)
	case bytes.HasPrefix(b, []byte{0xff, 0xfe}):
		return decodeUTF16(b[2:], false)
	case bytes.HasPrefix(b, []byte{0xfe, 0xff}):
		return decodeUTF16(b[2:], true)
	case bytes.HasPrefix(b, []byte{0xef, 0xbb, 0xbf}):
		b = b[3:]
	case len(b) >= 4 && b[0] == 0 && b[1] == 0:
		return decodeUTF32(b, true)
	case len(b) >= 4 && b[0] == 0:
		return decodeUTF16(b, true)
	case len(b) >= 4 && b[1] == 0 && b[2] == 0 && b[3] == 0:
		return decodeUTF32(b, false)
	case len(b) >= 4 && b[1] == 0:
		return decodeUTF16(b, false)
	case len(b) == 2 && b[0] == 0:
		return decodeUTF16(b, true)
	case len(b) == 2 && b[1] == 0:
		return decodeUTF16(b, false)
	}
	if !utf8.Valid(b) {
		return nil, fmt.Errorf("'utf-8' codec can't decode the request")
	}
	return b, nil
}

func decodeUTF16(b []byte, be bool) ([]byte, error) {
	if len(b)%2 != 0 {
		return nil, fmt.Errorf("'utf-16' codec can't decode the request: truncated data")
	}
	u := make([]uint16, len(b)/2)
	for i := range u {
		if be {
			u[i] = uint16(b[2*i])<<8 | uint16(b[2*i+1])
		} else {
			u[i] = uint16(b[2*i+1])<<8 | uint16(b[2*i])
		}
	}
	for i := 0; i < len(u); i++ {
		switch {
		case u[i] >= 0xd800 && u[i] < 0xdc00:
			if i+1 >= len(u) || u[i+1] < 0xdc00 || u[i+1] >= 0xe000 {
				return nil, fmt.Errorf("'utf-16' codec can't decode the request: illegal UTF-16 surrogate")
			}
			i++
		case u[i] >= 0xdc00 && u[i] < 0xe000:
			return nil, fmt.Errorf("'utf-16' codec can't decode the request: illegal encoding")
		}
	}
	return []byte(string(utf16.Decode(u))), nil
}

func decodeUTF32(b []byte, be bool) ([]byte, error) {
	if len(b)%4 != 0 {
		return nil, fmt.Errorf("'utf-32' codec can't decode the request: truncated data")
	}
	var out bytes.Buffer
	for i := 0; i < len(b); i += 4 {
		var r uint32
		if be {
			r = uint32(b[i])<<24 | uint32(b[i+1])<<16 | uint32(b[i+2])<<8 | uint32(b[i+3])
		} else {
			r = uint32(b[i+3])<<24 | uint32(b[i+2])<<16 | uint32(b[i+1])<<8 | uint32(b[i])
		}
		if r > utf8.MaxRune || (r >= 0xd800 && r < 0xe000) {
			return nil, fmt.Errorf("'utf-32' codec can't decode the request: code point not in range")
		}
		out.WriteRune(rune(r))
	}
	return out.Bytes(), nil
}

// pyJSONLoads is json.loads(bytes); any error was uncaught in render_POST.
func pyJSONLoads(b []byte) (any, error) {
	text, err := pyJSONText(b)
	if err != nil {
		return nil, err
	}
	// json.loads(str) rejects a leading BOM ("Unexpected UTF-8 BOM"); one
	// can only be left here after a UTF-16/32 BOM.
	if bytes.HasPrefix(text, []byte("\xef\xbb\xbf")) {
		return nil, fmt.Errorf("Unexpected UTF-8 BOM (decode using utf-8-sig)")
	}
	return jsonx.Decode(text)
}

func isHexEndpoint(s string) bool {
	if utf8.RuneCountInString(s) != 32 {
		return false
	}
	for _, c := range s {
		if !strings.ContainsRune("0123456789abcdefABCDEF", c) {
			return false
		}
	}
	return true
}

// callHandler runs a handler the way render_POST's try block did: any
// exception (panic) becomes ok=false.
func (s *OngekiServlet) callHandler(ctx context.Context, h title.HandlerFunc, data *jsonx.Obj, version int, endpoint string) (resp any, ok bool) {
	defer func() {
		if p := recover(); p != nil {
			s.Logger.Errorf("Error handling v%d method %s - %v", version, endpoint, p)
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
func (s *OngekiServlet) RenderPOST(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	endpoint := r.PathValue("endpoint")
	version := httpx.PathInt(r, "version")
	statZero := func() { httpx.Raw(w, zlibCompress([]byte(`{"stat": "0"}`))) }

	if strings.ToLower(endpoint) == "ping" {
		httpx.Raw(w, zlibCompress([]byte(`{"returnCode": 1}`)))
		return
	}

	reqRaw, err := httpx.Body(r)
	if err != nil {
		internalServerError(w)
		return
	}
	encrypted := false
	clientIP := httpx.ClientIP(r)
	internalVer := s.resolveInternalVersion(r.Context(), version)

	if isHexEndpoint(endpoint) {
		// If we get a 32 character long hex string, it's a hash and we're
		// doing encrypted. The likelyhood of false positives is low but
		// technically not 0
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
			err = fmt.Errorf("Data must be padded to 16 byte boundary in CBC mode")
		}
		if err != nil {
			s.Logger.Errorf("Failed to decrypt v%d request to %s -> %v", version, endpoint, err)
			statZero()
			return
		}
		// No unpadding: Python decrypted and kept the padding bytes, which
		// zlib.decompress ignores.
		dec := make([]byte, len(reqRaw))
		cipher.NewCBCDecrypter(block, iv).CryptBlocks(dec, reqRaw)
		reqRaw = dec
		encrypted = true
	}

	if !encrypted && s.GameCfg.CryptoEncryptedOnly() && version >= 120 {
		s.Logger.Errorf("Unencrypted v%d %s request, but config is set to encrypted only: %q", version, endpoint, reqRaw)
		statZero()
		return
	}

	unzip := reqRaw
	if version >= 105 {
		// O.N.G.E.K.I base don't use zlib
		unzip, err = zlibDecompress(reqRaw)
		if err != nil {
			s.Logger.Errorf("Failed to decompress v%d %s request -> %v", version, endpoint, err)
			statZero()
			return
		}
	}
	parsed, err := pyJSONLoads(unzip)
	if err != nil {
		// json.loads raised outside any try block
		s.Logger.Errorf("Failed to parse v%d %s request: %v", version, endpoint, err)
		internalServerError(w)
		return
	}
	// A JSON value that is not an object reaches the handler as nil: any
	// data["x"] then raises, like indexing a list or str in Python.
	reqData, _ := parsed.(*jsonx.Obj)

	if !s.checkRequestVersion(ctx, reqData, internalVer, version, clientIP) {
		statZero()
		return
	}

	s.Logger.Infof("v%d %s request from %s", version, endpoint, clientIP)
	s.Logger.Debugf("%s", jsonx.Dumps(parsed))

	handler, ok := title.FindHandler(s.Versions[internalVer], title.HandlerName("handle_"+jsonx.Underscore(endpoint)+"_request"))
	if !ok {
		s.Logger.Warnf("Unhandled v%d request %s", version, endpoint)
		httpx.Raw(w, zlibCompress([]byte(`{"returnCode": 1}`)))
		return
	}
	resp, good := s.callHandler(ctx, handler, reqData, version, endpoint)
	if !good {
		statZero()
		return
	}
	if isNone(resp) {
		resp = jsonx.O("returnCode", 1)
	}

	respRaw, err := pyDumps(resp)
	if err != nil {
		// json.dumps raised outside the handler's try block
		s.Logger.Errorf("Failed to serialise v%d %s response: %v", version, endpoint, err)
		internalServerError(w)
		return
	}
	s.Logger.Debugf("Response %s", respRaw)
	zipped := zlibCompress(respRaw)

	if !encrypted || version < 120 {
		if version < 105 {
			httpx.Raw(w, respRaw)
			return
		}
		httpx.Raw(w, zipped)
		return
	}

	block, iv, err := s.cryptoKey(internalVer)
	if err != nil {
		internalServerError(w)
		return
	}
	padded := pkcs7Pad(zipped, aes.BlockSize)
	out := make([]byte, len(padded))
	cipher.NewCBCEncrypter(block, iv).CryptBlocks(out, padded)
	httpx.Raw(w, out)
}
