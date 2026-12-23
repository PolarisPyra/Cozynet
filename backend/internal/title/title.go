// Package title is the title servlet registry (core/title.py). Each game
// package registers a Module in an init function; the server enables the
// ones whose config says so.
package title

import (
	"fmt"
	"sort"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// Env is what every servlet gets at construction.
type Env struct {
	Core   *config.Core
	CfgDir string
	DB     *db.DB
	Data   *store.Data
}

// Logger opens a module logger in the configured log directory.
func (e *Env) Logger(file, display string, level logging.Level) *logging.Logger {
	return logging.New(e.Core.Server.LogDir(), file, display, level)
}

// Servlet is BaseServlet.
type Servlet interface {
	// Routes is get_routes.
	Routes() []router.Route
	// Setup is setup, called once per module at boot.
	Setup() error
	// AllnetInfo is get_allnet_info: the uri and host PowerOn returns.
	AllnetInfo(gameCode string, gameVer int, keychip string) (uri, host string)
}

// MuchaServlet is implemented by titles that answer mucha (get_mucha_info).
type MuchaServlet interface {
	MuchaInfo() (enabled bool, gameCds []string, netIDPrefixes []string)
}

// Module describes a title package.
type Module struct {
	Name      string
	GameCodes []string
	// IsEnabled is is_game_enabled.
	IsEnabled func(gameCode string, core *config.Core, cfgDir string) bool
	New       func(env *Env) (Servlet, error)
}

var modules []Module

// Register adds a module. Call from init().
func Register(m Module) { modules = append(modules, m) }

// Modules lists registered modules sorted by name (Python walked the
// titles folder, which loads alphabetically in practice).
func Modules() []Module {
	out := append([]Module(nil), modules...)
	sort.SliceStable(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// Registry maps game codes to servlets (TitleServlet.title_registry).
type Registry struct {
	Servlets map[string]Servlet
	Codes    []string
}

// Load instantiates every enabled module, one instance per module shared by
// its game codes, and calls Setup once.
func Load(env *Env, log *logging.Logger) (*Registry, error) {
	reg := &Registry{Servlets: map[string]Servlet{}}
	for _, m := range Modules() {
		var inst Servlet
		for _, code := range m.GameCodes {
			if !m.IsEnabled(code, env.Core, env.CfgDir) {
				continue
			}
			if inst == nil {
				s, err := m.New(env)
				if err != nil {
					return nil, fmt.Errorf("%s: %w", m.Name, err)
				}
				if err := s.Setup(); err != nil {
					return nil, fmt.Errorf("%s setup: %w", m.Name, err)
				}
				inst = s
			}
			reg.Servlets[code] = inst
			reg.Codes = append(reg.Codes, code)
		}
	}
	if log != nil {
		port := ""
		if env.Core.Server.Port() > 0 {
			port = fmt.Sprintf("on port %d", env.Core.Server.Port())
		}
		log.Infof("Serving %d game codes %s", len(reg.Servlets), port)
	}
	return reg, nil
}

// Get returns the servlet for a game code.
func (r *Registry) Get(code string) (Servlet, bool) {
	s, ok := r.Servlets[code]
	return s, ok
}

// DefaultAllnetInfo is BaseServlet.get_allnet_info.
func DefaultAllnetInfo(core *config.Core, gameCode string, gameVer int) (string, string) {
	if !core.Server.IsUsingProxy() && core.TitlePort() != 80 {
		return fmt.Sprintf("http://%s:%d/%s/%d/", core.Server.Hostname(), core.TitlePort(), gameCode, gameVer), ""
	}
	return fmt.Sprintf("http://%s/%s/%d/", core.Server.Hostname(), gameCode, gameVer), ""
}
