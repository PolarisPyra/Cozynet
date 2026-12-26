// Command diana is index.py: it starts the main server (core/app.py),
// the standalone billing and allnet servers when configured, and aimedb.
// Title packages are linked in elsewhere (a blank-import file); this file
// only uses the title registry.
package main

import (
	"context"
	"crypto/tls"
	"errors"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"sync"
	"syscall"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/aimedb"
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/server"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

func main() { os.Exit(run()) }

func run() int {
	fs := flag.NewFlagSet("diana", flag.ExitOnError)
	cfgDir := fs.String("config", "config", "Configuration folder")
	fs.StringVar(cfgDir, "c", "config", "Configuration folder (shorthand)")
	port := fs.Int("port", 0, "Port override")
	fs.IntVar(port, "p", 0, "Port override (shorthand)")
	// argparse type=bool: any non-empty value turns SSL on.
	sslArg := fs.String("ssl", "", "Launch with SSL")
	fs.StringVar(sslArg, "s", "", "Launch with SSL (shorthand)")
	_ = fs.Parse(os.Args[1:])
	useSSL := *sslArg != ""

	if _, err := os.Stat(*cfgDir + "/core.yaml"); err != nil {
		fmt.Printf("The config folder you specified (%s) does not exist or does not contain core.yaml. Defaults will be used.\nDid you copy the example folder?\n", *cfgDir)
	}
	cfg, err := config.LoadCore(*cfgDir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}

	logDir := cfg.Server.LogDir()
	if _, err := os.Stat(logDir); os.IsNotExist(err) {
		if err := os.Mkdir(logDir, 0o750); err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
	}
	if !writable(logDir) {
		fmt.Printf("Log directory %s NOT writable, please check permissions\n", logDir)
		return 1
	}

	coreLog := server.CoreLogger(cfg)
	mode := "production"
	if cfg.Server.IsDevelop() {
		mode = "develop"
	}
	coreLog.Infof("Diana starting in %s mode", mode)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	dbLog := logging.New(logDir, "db", "Database", cfg.Database.Loglevel())
	database, err := db.Open(ctx, server.OptionsFrom(cfg), dbLog)
	if err != nil {
		coreLog.Errorf("Failed to connect to the database: %v", err)
		return 1
	}
	defer database.Close()

	env := &title.Env{Core: cfg, CfgDir: *cfgDir, DB: database, Data: store.New(database, cfg)}
	titleLog := env.Logger("title", "Title", cfg.Title.Loglevel())
	titles, err := title.Load(env, titleLog)
	if err != nil {
		coreLog.Errorf("Failed to load titles: %v", err)
		return 1
	}

	mainApp, err := server.NewMain(env, titles, coreLog)
	if err != nil {
		coreLog.Errorf("%v", err)
		return 1
	}

	var servers []*http.Server
	done := make(chan error, 5)
	var startErr error
	listen := func(addr string, h http.Handler, tlsCfg *tls.Config, startup func()) {
		ln, err := net.Listen("tcp", addr)
		if err != nil {
			coreLog.Errorf("Failed to listen on %s: %v", addr, err)
			startErr = err
			return
		}
		if tlsCfg != nil {
			ln = tls.NewListener(ln, tlsCfg)
		}
		srv := server.NewHTTPServer(h, tlsCfg)
		servers = append(servers, srv)
		if startup != nil {
			startup()
		}
		go func() { done <- srv.Serve(ln) }()
	}

	host := cfg.Server.ListenAddress()
	mainPort := cfg.Server.Port()
	if *port != 0 {
		mainPort = *port
	}
	var mainTLS *tls.Config
	if useSSL {
		if mainTLS, err = server.MainTLSConfig(cfg.Server.SSLCert(), cfg.Server.SSLKey()); err != nil {
			coreLog.Errorf("Failed to load SSL certificate: %v", err)
			return 1
		}
	}
	listen(net.JoinHostPort(host, strconv.Itoa(mainPort)), mainApp.Router, mainTLS, nil)

	if startErr == nil && !useSSL && cfg.Server.SSLEnable() {
		sslPort := cfg.Server.SSLPort()
		if sslPort <= 0 {
			coreLog.Errorf("Invalid server.ssl_port %d", sslPort)
			startErr = fmt.Errorf("invalid server.ssl_port %d", sslPort)
		} else if sslPort == mainPort {
			coreLog.Errorf("server.ssl_port (%d) cannot match server.port (%d)", sslPort, mainPort)
			startErr = fmt.Errorf("server.ssl_port matches server.port")
		} else if titleTLS, err := server.MainTLSConfig(cfg.Server.SSLCert(), cfg.Server.SSLKey()); err != nil {
			coreLog.Errorf("Failed to load title SSL certificate: %v", err)
			startErr = err
		} else {
			addr := net.JoinHostPort(host, strconv.Itoa(sslPort))
			listen(addr, mainApp.Router, titleTLS, func() {
				coreLog.Infof("HTTPS title server listening on %s", addr)
			})
		}
	}

	if startErr == nil && cfg.Billing.Standalone() {
		app, _ := server.NewBillingApp(env, coreLog)
		bTLS, err := server.BillingTLSConfig(cfg.Billing.SSLCert(), cfg.Billing.SSLKey())
		if err != nil {
			coreLog.Errorf("Failed to load billing SSL certificate: %v", err)
			startErr = err
		} else {
			listen(net.JoinHostPort(host, strconv.Itoa(cfg.Billing.Port())), app.Router, bTLS, app.Startup)
		}
	}
	if startErr == nil && cfg.Allnet.Standalone() {
		app, _ := server.NewAllnetApp(env, titles, coreLog)
		listen(net.JoinHostPort(host, strconv.Itoa(cfg.Allnet.Port())), app.Router, nil, app.Startup)
	}
	var aime *aimedb.Server
	if startErr == nil && cfg.Aimedb.Enable() {
		if aime, err = aimedb.New(cfg, env.Data); err != nil {
			startErr = err
		} else if err := aime.Start(); err != nil {
			startErr = err
		}
	}

	if startErr == nil {
		select {
		case <-ctx.Done():
		case err := <-done:
			if err != nil && !errors.Is(err, http.ErrServerClosed) {
				coreLog.Errorf("%v", err)
			}
		}
	}
	coreLog.Infof("Shutdown")

	shutCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var wg sync.WaitGroup
	for _, srv := range servers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = srv.Shutdown(shutCtx)
		}()
	}
	if aime != nil {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = aime.Close()
		}()
	}
	wg.Wait()
	if startErr != nil {
		return 1
	}
	return 0
}
