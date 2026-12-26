// Package idac is titles/idac: Initial D THE ARCADE (SDGT). Season 2 is the
// ARTEMiS port; 2.00 and later (Season 3-6) are served in the format of 3.41,
// which adds teams, expansion mode, driver debut, support missions and the
// number lottery.
package idac

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"reflect"
	"runtime/debug"
	"strconv"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

func init() {
	title.Register(title.Module{
		Name:      "idac",
		GameCodes: []string{GameCode},
		IsEnabled: func(_ string, _ *config.Core, cfgDir string) bool {
			c, err := LoadConfig(cfgDir)
			return err == nil && c.Enable()
		},
		New: func(env *title.Env) (title.Servlet, error) { return New(env) },
	})
	title.RegisterReader([]string{GameCode}, Read)
}

// Servlet is IDACServlet.
type Servlet struct {
	env      *title.Env
	cfg      *Config
	log      *logging.Logger
	versions map[int]any
}

// New builds the servlet.
func New(env *title.Env) (*Servlet, error) {
	cfg, err := LoadConfig(env.CfgDir)
	if err != nil {
		return nil, err
	}
	log := env.Logger("idac", "IDAC", cfg.Loglevel())
	return &Servlet{
		env: env, cfg: cfg, log: log,
		versions: map[int]any{
			VerSeason2: newSeason2(env, cfg, log, VerSeason2),
			VerSeason3: &Season6{newSeason2(env, cfg, log, VerSeason3)},
			VerSeason4: &Season6{newSeason2(env, cfg, log, VerSeason4)},
			VerSeason5: &Season6{newSeason2(env, cfg, log, VerSeason5)},
			VerSeason6: &Season6{newSeason2(env, cfg, log, VerSeason6)},
		},
	}, nil
}

// Routes is get_routes.
func (s *Servlet) Routes() []router.Route {
	return []router.Route{
		router.R("/{version:int}/{keychip:str}/initiald/{category:str}/{endpoint:str}", s.render, http.MethodPost),
		router.R("/{version:int}/{keychip:str}/initiald-matching/{endpoint:str}", s.renderMatching, http.MethodPost),
		router.R("/{version:int}/initiald/{category:str}/{endpoint:str}", s.render, http.MethodPost),
		router.R("/{version:int}/initiald-matching/{endpoint:str}", s.renderMatching, http.MethodPost),
	}
}

// AllnetInfo is get_allnet_info; the client checks for http:// or https://
// and defaults to https:// if no scheme is given.
func (s *Servlet) AllnetInfo(_ string, gameVer int, keychip string) (string, string) {
	if !s.checkMachineVersion(context.Background(), keychip, gameVer, "allnet") {
		panic(fmt.Errorf("serial %s is not allowed for %s v%d", keychip, GameCode, gameVer))
	}
	return "", apiBaseURL(s.env.Core, s.cfg, gameVer, keychip)
}

func (s *Servlet) resolveInternalVersion(ctx context.Context, version int) int {
	if s != nil && s.env != nil && s.env.Data != nil && s.env.Data.Versions != nil && s.env.Data.Versions.HasCatalog(ctx, GameCode) {
		if rr, ok := s.env.Data.Versions.ResolveROM(ctx, GameCode, version); ok {
			return rr.InternalVersion
		}
		return -1
	}
	return InternalVersion(version)
}

func (s *Servlet) checkMachineVersion(ctx context.Context, keychip string, version int, clientIP string) bool {
	if s.env.Core.Server.AllowUnregisteredSerials() {
		return true
	}
	if keychip == "" {
		s.log.Warnf("Request without keychip attempted connecting to IDAC v%d from %s", version, clientIP)
		return false
	}
	machine := s.env.Data.Arcade.GetMachine(ctx, keychip, 0)
	if machine == nil {
		s.log.Warnf("Unrecognized serial %s attempted connecting to IDAC from %s", keychip, clientIP)
		return false
	}
	if g := machine.Get("game"); g != nil && jsonx.ToStr(g) != "" && jsonx.ToStr(g) != GameCode {
		s.log.Warnf("Serial %s attempted connecting to IDAC with bad game ID %s (expected %s)", keychip, jsonx.ToStr(g), GameCode)
		return false
	}
	allowed, maxAllowed, valid := s.env.Data.Perm.HasCabinetVersionAccess(
		ctx, machine, "idac", GameCode, s.resolveInternalVersion(ctx, version), version, "max_idac_version",
	)
	if !valid {
		s.log.Warnf("Serial %s has invalid max_idac_version in machine data", keychip)
		return false
	}
	if !allowed {
		s.log.Warnf("Serial %s attempted connecting to IDAC with a higher version than allowed (%d, allowed %d)", keychip, version, maxAllowed)
		return false
	}
	return true
}

type keychipCtxKey struct{}

func withKeychip(ctx context.Context, keychip string) context.Context {
	if keychip == "" {
		return ctx
	}
	return context.WithValue(ctx, keychipCtxKey{}, keychip)
}

func keychipFromContext(ctx context.Context) string {
	if v, ok := ctx.Value(keychipCtxKey{}).(string); ok {
		return v
	}
	return ""
}

func useHTTPS(core *config.Core, cfg *Config) bool {
	return core.Server.UseHTTPS() || (cfg != nil && cfg.UseHTTPS())
}

func baseURL(core *config.Core, cfg *Config) string {
	return core.TitleOrigin(useHTTPS(core, cfg))
}

func apiBaseURL(core *config.Core, cfg *Config, ver int, keychip string) string {
	if keychip != "" {
		return fmt.Sprintf("%s/%d/%s/", baseURL(core, cfg), ver, keychip)
	}
	return fmt.Sprintf("%s/%d/", baseURL(core, cfg), ver)
}

func matchingBaseURL(core *config.Core, cfg *Config, ver int, keychip string) string {
	suffix := fmt.Sprintf("/%d/initiald-matching/", ver)
	if keychip != "" {
		suffix = fmt.Sprintf("/%d/%s/initiald-matching/", ver, keychip)
	}
	if cfg != nil {
		if md := cfg.MatchingDomain(); md != "" {
			if strings.HasPrefix(md, "http://") || strings.HasPrefix(md, "https://") {
				trimmed := strings.TrimRight(md, "/")
				if strings.HasSuffix(trimmed, "/initiald-matching") {
					return trimmed + "/"
				}
				return trimmed + suffix
			}
			return core.FormatOrigin(md, useHTTPS(core, cfg)) + suffix
		}
	}
	return baseURL(core, cfg) + suffix
}

// Setup starts the UDP echo servers the client measures its connection with.
// ARTEMiS only starts the first and announces it twice.
func (s *Servlet) Setup() error {
	ports := []int{s.cfg.Echo1()}
	if p := s.cfg.Echo2(); p != ports[0] {
		ports = append(ports, p)
	}
	for _, port := range ports {
		addr := net.JoinHostPort(s.env.Core.Server.ListenAddress(), strconv.Itoa(port))
		pc, err := net.ListenPacket("udp", addr)
		if err != nil {
			s.log.Errorf("Echo server on %s: %v", addr, err)
			continue
		}
		s.log.Infof("Echo server listening on %s", addr)
		go s.echo(pc)
	}
	return nil
}

func (s *Servlet) echo(pc net.PacketConn) {
	defer pc.Close()
	buf := make([]byte, 2048)
	for {
		n, addr, err := pc.ReadFrom(buf)
		if errors.Is(err, net.ErrClosed) {
			return
		}
		if err != nil {
			s.log.Debugf("Echo read: %v", err)
			continue
		}
		if _, err := pc.WriteTo(buf[:n], addr); err != nil {
			s.log.Debugf("Echo to %s: %v", addr, err)
		}
	}
}

// decodeHeader parses the "application" header: k="v", k="v", ...
func decodeHeader(app string) *jsonx.Obj {
	out := jsonx.New()
	for _, x := range strings.Split(app, ",") {
		if k, v, ok := strings.Cut(strings.TrimSpace(x), "="); ok {
			out.Set(k, strings.ReplaceAll(v, `"`, ""))
		}
	}
	return out
}

func okReply() *jsonx.Obj { return jsonx.O("status_code", "0") }

type handlerFunc = func(ctx context.Context, data, headers *jsonx.Obj) any

func findHandler(v any, category, endpoint string) (handlerFunc, bool) {
	name := title.HandlerName("handle_" + strings.ToLower(category) + "_" + strings.ToLower(endpoint) + "_request")
	m := reflect.ValueOf(v).MethodByName(name)
	if !m.IsValid() {
		return nil, false
	}
	f, ok := m.Interface().(handlerFunc)
	return f, ok
}

// anonymous lists the categories a cabinet uses without a logged in player.
var anonymous = map[string]bool{"alive": true, "boot": true, "advertise": true, "login": true, "log": true}

func (s *Servlet) render(w http.ResponseWriter, r *http.Request) {
	version := httpx.PathInt(r, "version")
	keychip := r.PathValue("keychip")
	category, endpoint := r.PathValue("category"), r.PathValue("endpoint")
	headers := decodeHeader(r.Header.Get("application"))
	reqVer := max(version, deviceVersion(headers))
	if !s.checkMachineVersion(r.Context(), keychip, reqVer, httpx.ClientIP(r)) {
		httpx.JSON(w, http.StatusForbidden, jsonx.O("status_code", "1"))
		return
	}
	raw, err := httpx.Body(r)
	if err != nil {
		s.log.Warnf("v%d %s/%s: reading the request: %v", version, category, endpoint, err)
	}
	data := jsonx.New()
	if len(raw) > 0 {
		if o, err := jsonx.DecodeObj(raw); err != nil {
			s.log.Warnf("v%d %s/%s: bad JSON: %v", version, category, endpoint, err)
			httpx.JSON(w, http.StatusOK, okReply())
			return
		} else if o != nil {
			data = o
		}
	}
	s.log.Infof("v%d %s/%s request from %s", version, category, endpoint, httpx.ClientIP(r))
	if s.log.Enabled(logging.Debug) {
		s.log.Debugf("Headers: %s", jsonx.Dumps(headers))
		s.log.Debugf("%s", jsonx.Dumps(data))
	}
	resp := s.handle(withKeychip(r.Context(), keychip), version, category, endpoint, data, headers)
	if s.log.Enabled(logging.Debug) {
		s.log.Debugf("Response %s", jsonx.Dumps(resp))
	}
	httpx.JSON(w, http.StatusOK, resp)
}

// handle runs one request; anything that goes wrong answers status 0, as in
// ARTEMiS.
func (s *Servlet) handle(ctx context.Context, version int, category, endpoint string, data, headers *jsonx.Obj) (resp *jsonx.Obj) {
	defer func() {
		if e := recover(); e != nil {
			s.log.Errorf("Error handling v%d %s/%s: %v\n%s", version, category, endpoint, e, debug.Stack())
			resp = okReply()
		}
	}()
	ver := s.resolveInternalVersion(ctx, version)
	h, ok := findHandler(s.versions[ver], category, endpoint)
	if s.versions[ver] == nil || !ok {
		s.log.Warnf("Unhandled v%d request %s/%s", version, category, endpoint)
		return okReply()
	}
	if !anonymous[strings.ToLower(category)] && userID(headers) <= 0 {
		s.log.Warnf("v%d %s/%s without a session", version, category, endpoint)
		return okReply()
	}
	resp = jsonx.AsObj(h(ctx, data, headers))
	if resp == nil {
		resp = okReply()
	}
	if key := "@" + strings.ToLower(category+"_"+endpoint); ver >= VerSeason3 && schemaV341[key] != nil && resp.Len() > 1 {
		if !resp.Has("status_code") {
			resp.Set("status_code", "0")
		}
		resp = schemaV341.shape(key, resp)
	}
	return resp
}

// userID is the session header: the user id CheckLock returned.
func userID(headers *jsonx.Obj) int64 {
	n, err := strconv.ParseInt(str(headers, "session"), 10, 64)
	if err != nil {
		return 0
	}
	return n
}

// renderMatching is render_matching: it sends the cabinets of a match to the
// configured matching server.
func (s *Servlet) renderMatching(w http.ResponseWriter, r *http.Request) {
	version := httpx.PathInt(r, "version")
	keychip := r.PathValue("keychip")
	if !s.checkMachineVersion(r.Context(), keychip, version, httpx.ClientIP(r)) {
		httpx.JSON(w, http.StatusForbidden, jsonx.O("status_code", "1"))
		return
	}
	endpoint := r.PathValue("endpoint")
	raw, _ := httpx.Body(r)
	data, err := jsonx.DecodeObj(raw)
	if err != nil {
		s.log.Warnf("Matching %s: bad JSON: %v", endpoint, err)
	}
	s.log.Infof("Matching request from %s: %s - %s", httpx.ClientIP(r), endpoint, jsonx.Dumps(data))
	resp := okReply()
	if strings.EqualFold(endpoint, "status") {
		if data.Bool("cancel_flag") {
			s.log.Infof("Matching: %s left the queue", httpx.ClientIP(r))
		}
		resp = jsonx.O(
			"status_code", "0",
			"host", s.cfg.MatchingHost(), // IPv4 only
			"port", s.cfg.MatchingP2P(),
			"room_name", "INDTA",
			"state", 1,
		)
	}
	httpx.JSON(w, http.StatusOK, resp)
}
