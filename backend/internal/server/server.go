// Package server assembles the HTTP apps of core/app.py and core/allnet.py
// (app, app_billing, app_allnet).
package server

import (
	"crypto/tls"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/allnet"
	"github.com/PolarisPyra/Cozynet/backend/internal/chimedb"
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/mucha"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// RobotsTxt is FrontendServlet.robots.
const RobotsTxt = "User-agent: *\nDisallow: /\n\nUser-agent: AdsBot-Google\nDisallow: /"

// OptionsFrom builds database connection options from core.yaml.
func OptionsFrom(cfg *config.Core) db.Options {
	return db.Options{
		Host: cfg.Database.Host(), User: cfg.Database.Username(), Password: cfg.Database.Password(),
		Name: cfg.Database.Name(), Port: cfg.Database.Port(), SSLMode: cfg.Database.SSLMode(),
		MaxConns: int32(cfg.Database.MaxConns()),
	}
}

// CoreLogger is the "core" logger of core/app.py and index.py: DEBUG in
// develop mode, INFO otherwise.
func CoreLogger(cfg *config.Core) *logging.Logger {
	lv := logging.Info
	if cfg.Server.IsDevelop() {
		lv = logging.Debug
	}
	return logging.New(cfg.Server.LogDir(), "core", "Core", lv)
}

// Main is the main app of core/app.py.
type Main struct {
	Router  *router.Router
	Mucha   *mucha.Servlet
	Billing *allnet.BillingServlet // nil when billing is standalone
	Allnet  *allnet.Servlet        // nil when allnet is standalone
	Chimedb *chimedb.Servlet       // nil when chimedb is disabled
	Eamuse  *eamuse.Servlet        // nil when eamuse is disabled
}

func robots(w http.ResponseWriter, r *http.Request) { httpx.Text(w, http.StatusOK, RobotsTxt) }

func dummy(w http.ResponseWriter, r *http.Request) { httpx.Text(w, http.StatusOK, "Service OK") }

// NewMain builds the main app with the routes in core/app.py order: mucha,
// robots.txt, billing (unless standalone), allnet (unless standalone, plus
// the online update routes), chimedb (when enabled), eamuse (when enabled),
// the "/" dummy route,
// then each title's routes in registry order. titles must already be
// loaded (title.Load), like TitleServlet was before MuchaServlet. log is
// used for handler panics. It fails where Python exited (chimedb key not
// set).
func NewMain(env *title.Env, titles *title.Registry, log *logging.Logger) (*Main, error) {
	cfg := env.Core
	httpx.SetTrustProxy(cfg.Server.IsUsingProxy())
	m := &Main{Router: router.New(log)}
	m.Router.Debug = cfg.Server.IsDevelop()
	m.Mucha = mucha.New(cfg, env.Data, titles)
	m.Router.Add(m.Mucha.Routes()...)
	m.Router.Add(router.R("/robots.txt", robots))

	if !cfg.Billing.Standalone() {
		m.Billing = allnet.NewBilling(cfg, env.CfgDir, env.Data)
		m.Router.Add(m.Billing.Routes()...)
	}
	if !cfg.Allnet.Standalone() {
		m.Allnet = allnet.New(cfg, env.CfgDir, env.Data, titles)
		m.Router.Add(m.Allnet.MainRoutes()...)
	}
	if cfg.Chimedb.Enable() {
		c, err := chimedb.New(cfg, env.Data)
		if err != nil {
			return nil, err
		}
		m.Chimedb = c
		m.Router.Add(c.Routes()...)
	}
	if cfg.Eamuse.Enable() {
		e, err := eamuse.New(env)
		if err != nil {
			return nil, err
		}
		m.Eamuse = e
		m.Router.Add(e.Routes()...)
	}
	// Python only had the dummy route with eamuse off (GET / was then a
	// 405); Diana keeps it for the deploy health check.
	m.Router.Add(router.R("/", dummy))

	if titles != nil {
		for _, code := range titles.Codes {
			if s, ok := titles.Get(code); ok {
				m.Router.Add(s.Routes()...)
			}
		}
	}
	return m, nil
}

// App is a standalone app with its on_startup hook.
type App struct {
	Router  *router.Router
	Startup func()
}

// NewBillingApp is app_billing of core/allnet.py.
func NewBillingApp(env *title.Env, log *logging.Logger) (*App, *allnet.BillingServlet) {
	httpx.SetTrustProxy(env.Core.Server.IsUsingProxy())
	b := allnet.NewBilling(env.Core, env.CfgDir, env.Data)
	rt := router.New(log)
	rt.Debug = env.Core.Server.IsDevelop()
	rt.Add(b.Routes()...)
	return &App{Router: rt, Startup: b.Startup}, b
}

// NewAllnetApp is app_allnet of core/allnet.py.
func NewAllnetApp(env *title.Env, titles *title.Registry, log *logging.Logger) (*App, *allnet.Servlet) {
	httpx.SetTrustProxy(env.Core.Server.IsUsingProxy())
	a := allnet.New(env.Core, env.CfgDir, env.Data, titles)
	rt := router.New(log)
	rt.Debug = env.Core.Server.IsDevelop()
	rt.Add(a.StandaloneRoutes()...)
	return &App{Router: rt, Startup: a.Startup}, a
}

// certReloader caches an X.509 keypair and reloads it from disk whenever
// either file's modification time changes (e.g. after Certbot renewal).
type certReloader struct {
	certFile, keyFile string
	mu                sync.RWMutex
	cert              *tls.Certificate
	certMod, keyMod   time.Time
}

func newCertReloader(certFile, keyFile string) (*certReloader, error) {
	r := &certReloader{certFile: certFile, keyFile: keyFile}
	if err := r.reload(); err != nil {
		return nil, err
	}
	return r, nil
}

func (r *certReloader) reload() error {
	certStat, err := os.Stat(r.certFile)
	if err != nil {
		return err
	}
	keyStat, err := os.Stat(r.keyFile)
	if err != nil {
		return err
	}
	cert, err := tls.LoadX509KeyPair(r.certFile, r.keyFile)
	if err != nil {
		return err
	}
	r.mu.Lock()
	r.cert = &cert
	r.certMod = certStat.ModTime()
	r.keyMod = keyStat.ModTime()
	r.mu.Unlock()
	return nil
}

func (r *certReloader) getCertificate(*tls.ClientHelloInfo) (*tls.Certificate, error) {
	certStat, cerr := os.Stat(r.certFile)
	keyStat, kerr := os.Stat(r.keyFile)
	r.mu.RLock()
	cur := r.cert
	unchanged := cerr == nil && kerr == nil && certStat.ModTime().Equal(r.certMod) && keyStat.ModTime().Equal(r.keyMod)
	r.mu.RUnlock()
	if unchanged || cerr != nil || kerr != nil {
		return cur, nil
	}
	if err := r.reload(); err != nil {
		// Keep serving the last good certificate if renewal is mid-write.
		return cur, nil
	}
	r.mu.RLock()
	cur = r.cert
	r.mu.RUnlock()
	return cur, nil
}

// MainTLSConfig configures TLS 1.2+ with modern default ciphers for the HTTPS
// title server (both --ssl and dual-port server.ssl_enable). It forces HTTP/1.1
// ALPN for broad arcade client compatibility and auto-reloads renewed certs.
func MainTLSConfig(certFile, keyFile string) (*tls.Config, error) {
	reloader, err := newCertReloader(certFile, keyFile)
	if err != nil {
		return nil, err
	}
	return &tls.Config{
		GetCertificate: reloader.getCertificate,
		MinVersion:     tls.VersionTLS12,
		NextProtos:     []string{"http/1.1"},
	}, nil
}

// BillingTLSConfig is the legacy TLS 1.0 setup required by ALL.Net billing
// cabinets, matching uvicorn's ssl.PROTOCOL_TLSv1 and AES-CBC cipher list.
func BillingTLSConfig(certFile, keyFile string) (*tls.Config, error) {
	cert, err := tls.LoadX509KeyPair(certFile, keyFile)
	if err != nil {
		return nil, err
	}
	return &tls.Config{
		Certificates: []tls.Certificate{cert},
		MinVersion:   tls.VersionTLS10,
		MaxVersion:   tls.VersionTLS10,
		CipherSuites: []uint16{
			tls.TLS_ECDHE_ECDSA_WITH_AES_256_CBC_SHA,
			tls.TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA,
			tls.TLS_ECDHE_ECDSA_WITH_AES_128_CBC_SHA,
			tls.TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA,
			tls.TLS_RSA_WITH_AES_256_CBC_SHA,
			tls.TLS_RSA_WITH_AES_128_CBC_SHA,
		},
	}, nil
}

// TLSConfig is kept as an alias for BillingTLSConfig for compatibility.
func TLSConfig(certFile, keyFile string) (*tls.Config, error) {
	return BillingTLSConfig(certFile, keyFile)
}
