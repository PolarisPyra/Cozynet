// Package cm is the Card Maker title (titles/cm).
package cm

import (
	"bytes"
	"compress/zlib"
	"context"
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	_ "time/tzdata"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// Constants is CardMakerConstants.
const (
	GameCode   = "SDED"
	ConfigName = "cardmaker.yaml"

	VerCardMaker    = 0
	VerCardMaker135 = 1
)

// VersionNames is CardMakerConstants.VERSION_NAMES.
var VersionNames = []string{"Card Maker 1.30", "Card Maker 1.35"}

// GameVerToString is CardMakerConstants.game_ver_to_string.
func GameVerToString(ver int) string { return VersionNames[ver] }

// Config is CardMakerConfig.
type Config struct{ T *config.Tree }

// LoadConfig reads cardmaker.yaml from cfgDir (a missing file means defaults).
func LoadConfig(cfgDir string) (*Config, error) {
	t, err := config.Load("cardmaker", filepath.Join(cfgDir, ConfigName))
	if err != nil {
		return nil, err
	}
	return &Config{T: t}, nil
}

// Enable is server.enable.
func (c *Config) Enable() bool { return c.T.Bool(true, "server", "enable") }

// Loglevel is server.loglevel.
func (c *Config) Loglevel() logging.Level {
	return logging.ParseLevel(c.T.Str("info", "server", "loglevel"))
}

// UseHTTPS is server.use_https.
func (c *Config) UseHTTPS() bool { return c.T.Bool(false, "server", "use_https") }

var defaultVersions = map[string]any{
	"0": map[string]any{"ongeki": "1.30.01", "chuni": "2.00.00", "maimai": "1.20.00"},
	"1": map[string]any{"ongeki": "1.35.03", "chuni": "2.10.00", "maimai": "1.30.00"},
}

// Version is version.version(v): the game version strings for a Card
// Maker version. It panics like the Python KeyError when v is missing.
func (c *Config) Version(v int) map[string]string {
	all, _ := c.T.Get(defaultVersions, "version").(map[string]any)
	m, ok := all[fmt.Sprint(v)].(map[string]any)
	if !ok {
		panic(fmt.Sprintf("cardmaker: no version %d in config", v))
	}
	out := map[string]string{}
	for k, val := range m {
		out[k] = jsonx.ToStr(val)
	}
	return out
}

func init() {
	title.Register(title.Module{
		Name:      "cm",
		GameCodes: []string{GameCode},
		IsEnabled: func(_ string, _ *config.Core, cfgDir string) bool {
			c, err := LoadConfig(cfgDir)
			return err == nil && c.Enable()
		},
		New: func(env *title.Env) (title.Servlet, error) { return New(env) },
	})
}

// Servlet is CardMakerServlet.
type Servlet struct {
	env      *title.Env
	cfg      *Config
	log      *logging.Logger
	versions []any
}

// New builds the servlet.
func New(env *title.Env) (*Servlet, error) {
	cfg, err := LoadConfig(env.CfgDir)
	if err != nil {
		return nil, err
	}
	s := &Servlet{env: env, cfg: cfg}
	s.log = env.Logger("cardmaker", "Card Maker", cfg.Loglevel())
	base := &Base{Core: env.Core, Cfg: cfg, Log: s.log, Version: VerCardMaker}
	v135 := &CM135{Base: &Base{Core: env.Core, Cfg: cfg, Log: s.log, Version: VerCardMaker135}}
	s.versions = []any{base, v135}
	return s, nil
}

// Setup does nothing for Card Maker.
func (s *Servlet) Setup() error { return nil }

// AllnetInfo is BaseServlet.get_allnet_info.
func (s *Servlet) AllnetInfo(gameCode string, gameVer int, _ string) (string, string) {
	useHTTPS := s.env.Core.Server.UseHTTPS() || s.cfg.UseHTTPS()
	return fmt.Sprintf("%s/%s/%d/", s.env.Core.TitleOrigin(useHTTPS), gameCode, gameVer), ""
}

// Routes is get_routes.
func (s *Servlet) Routes() []router.Route {
	return []router.Route{router.R("/SDED/{version:int}/{endpoint:str}", s.renderPOST, "POST")}
}

func zlibBytes(b []byte) []byte {
	var buf bytes.Buffer
	w := zlib.NewWriter(&buf)
	w.Write(b)
	w.Close()
	return buf.Bytes()
}

func isHex32(s string) bool {
	if len(s) != 32 {
		return false
	}
	for _, c := range s {
		if !strings.ContainsRune("0123456789abcdefABCDEF", c) {
			return false
		}
	}
	return true
}

func (s *Servlet) renderPOST(w http.ResponseWriter, r *http.Request) {
	version := httpx.PathInt(r, "version")
	endpoint := r.PathValue("endpoint")
	reqRaw, _ := httpx.Body(r)
	internalVer := 0
	clientIP := httpx.ClientIP(r)

	if version >= 130 && version < 135 {
		internalVer = VerCardMaker
	} else if version >= 135 && version < 140 {
		internalVer = VerCardMaker135
	}
	if isHex32(endpoint) {
		s.log.Errorf("Encryption not supported at this time")
	}

	zr, err := zlib.NewReader(bytes.NewReader(reqRaw))
	var unzip []byte
	if err == nil {
		unzip, err = httpx.ReadLimited(zr)
	}
	if err != nil {
		s.log.Errorf("Failed to decompress v%d %s request -> %v", version, endpoint, err)
		httpx.Raw(w, zlibBytes([]byte(`{"stat": "0"}`)))
		return
	}
	reqData, err := jsonx.DecodeObj(unzip)
	if err != nil {
		panic(fmt.Sprintf("cardmaker: bad request json: %v", err))
	}
	s.log.Infof("v%d %s request from %s", version, endpoint, clientIP)
	s.log.Debugf("%s", jsonx.Dumps(reqData))

	funcToFind := "handle_" + jsonx.Underscore(endpoint) + "_request"
	handler, ok := title.FindHandler(s.versions[internalVer], title.HandlerName(funcToFind))
	if !ok {
		s.log.Warnf("Unhandled v%d request %s", version, endpoint)
		httpx.Raw(w, zlibBytes([]byte(`{"returnCode": 1}`)))
		return
	}
	var resp any
	func() {
		defer func() {
			if e := recover(); e != nil {
				s.log.Errorf("Error handling v%d method %s - %v", version, endpoint, e)
				panic(e)
			}
		}()
		resp = handler(r.Context(), reqData)
	}()
	if o, isObj := resp.(*jsonx.Obj); resp == nil || (isObj && o == nil) {
		resp = jsonx.O("returnCode", 1)
	}
	s.log.Debugf("Response %s", jsonx.Dumps(resp))
	httpx.Raw(w, zlibBytes(jsonx.MustMarshal(resp)))
}

// Base is CardMakerBase.
type Base struct {
	Core    *config.Core
	Cfg     *Config
	Log     *logging.Logger
	Version int
}

const dateTimeFormat = "%Y-%m-%d %H:%M:%S"

func parseIntVer(v string) string {
	s := strings.ReplaceAll(v, ".", "")
	if len(s) > 3 {
		s = s[:3]
	}
	return s
}

// HandleGetGameConnectApiRequest returns the title URIs of the three games.
func (b *Base) HandleGetGameConnectApiRequest(_ context.Context, _ *jsonx.Obj) any {
	uri := b.Core.TitleOrigin(b.Core.Server.UseHTTPS() || b.Cfg.UseHTTPS())
	gv := b.Cfg.Version(b.Version)
	return jsonx.O(
		"length", 3,
		"gameConnectList", []any{
			jsonx.O("modelKind", 0, "type", 1, "titleUri", fmt.Sprintf("%s/SDHD/%s/ChuniServlet/", uri, parseIntVer(gv["chuni"]))),
			jsonx.O("modelKind", 1, "type", 1, "titleUri", fmt.Sprintf("%s/SDEZ/%s/Maimai2Servlet/", uri, parseIntVer(gv["maimai"]))),
			jsonx.O("modelKind", 2, "type", 1, "titleUri", fmt.Sprintf("%s/SDDT/%s/", uri, parseIntVer(gv["ongeki"]))),
		},
	)
}

// rebootTimes is the reboot window logic shared by the get_game_setting
// handlers of the arcade titles.
func rebootTimes(core *config.Core) (string, string) {
	if core.Title.RebootStartTime() == "" || core.Title.RebootEndTime() == "" {
		now := time.Now().UTC()
		return jsonx.Strftime(now.Add(6*time.Hour), dateTimeFormat), jsonx.Strftime(now.Add(7*time.Hour), dateTimeFormat)
	}
	jst, _ := time.LoadLocation("Asia/Tokyo")
	today := time.Now().In(jst)
	conv := func(hm string) string {
		t, err := time.Parse("15:04", hm)
		if err != nil {
			panic(fmt.Sprintf("time data %q does not match format '%%H:%%M'", hm))
		}
		d := time.Date(today.Year(), today.Month(), today.Day(), t.Hour(), t.Minute(), 0, 0, jst)
		return jsonx.Strftime(d, dateTimeFormat)
	}
	return conv(core.Title.RebootStartTime()), conv(core.Title.RebootEndTime())
}

// HandleGetGameSettingApiRequest returns the Card Maker game settings.
func (b *Base) HandleGetGameSettingApiRequest(_ context.Context, _ *jsonx.Obj) any {
	start, end := rebootTimes(b.Core)
	gv := b.Cfg.Version(b.Version)
	return jsonx.O(
		"gameSetting", jsonx.O(
			"dataVersion", "1.30.00",
			"ongekiCmVersion", gv["ongeki"],
			"chuniCmVersion", gv["chuni"],
			"maimaiCmVersion", gv["maimai"],
			"requestInterval", 10,
			"rebootStartTime", start,
			"rebootEndTime", end,
			"maxCountCharacter", 100,
			"maxCountItem", 100,
			"maxCountCard", 100,
			"watermark", false,
			"isMaintenance", false,
			"isBackgroundDistribute", false,
		),
		"isDumpUpload", false,
		"isAou", false,
	)
}

// HandleGetClientBookkeepingApiRequest echoes placeId.
func (b *Base) HandleGetClientBookkeepingApiRequest(_ context.Context, data *jsonx.Obj) any {
	if !data.Has("placeId") {
		panic("KeyError: 'placeId'")
	}
	return jsonx.O("placeId", data.Get("placeId"), "length", 0, "clientBookkeepingList", []any{})
}

// HandleUpsertClientSettingApiRequest acknowledges.
func (b *Base) HandleUpsertClientSettingApiRequest(_ context.Context, _ *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "UpsertClientSettingApi")
}

// HandleUpsertClientBookkeepingApiRequest acknowledges.
func (b *Base) HandleUpsertClientBookkeepingApiRequest(_ context.Context, _ *jsonx.Obj) any {
	return jsonx.O("returnCode", 1, "apiName", "UpsertClientBookkeepingApi")
}

// CM135 is CardMaker135.
type CM135 struct{ *Base }

// HandleGetGameSettingApiRequest overrides dataVersion.
func (c *CM135) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret := c.Base.HandleGetGameSettingApiRequest(ctx, data).(*jsonx.Obj)
	ret.Obj("gameSetting").Set("dataVersion", "1.35.00")
	return ret
}
