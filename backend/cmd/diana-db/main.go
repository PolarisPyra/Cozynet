// Command diana-db manages the Postgres schema (dbutils.py replacement)
// and imports data from the old MySQL/MariaDB database.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"strconv"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

func usage() {
	fmt.Fprintf(os.Stderr, `usage: diana-db [-c config_dir] <command> [args]

commands:
  migrate [version]     apply pending migrations (up to version)
  rollback <version>    roll back migrations above version
  version               print the applied schema version
  list                  list embedded migrations
  import-mysql [--truncate] <dsn>
                        copy every table from a MySQL/MariaDB ARTEMiS database
                        (go-sql-driver DSN, e.g. user:pass@tcp(host:3306)/aime);
                        refuses non-empty target tables unless --truncate
`)
	os.Exit(2)
}

func main() {
	cfgDir := flag.String("c", "config", "configuration folder")
	flag.StringVar(cfgDir, "config", "config", "configuration folder")
	flag.Usage = usage
	flag.Parse()
	if flag.NArg() < 1 {
		usage()
	}
	cfg, err := config.LoadCore(*cfgDir)
	if err != nil {
		fail(err)
	}
	log := logging.New("", "", "Database", cfg.Database.Loglevel())
	ctx := context.Background()
	cmd := flag.Arg(0)
	if cmd == "list" {
		ms, err := db.Migrations()
		if err != nil {
			fail(err)
		}
		for _, m := range ms {
			fmt.Println(m)
		}
		return
	}
	d, err := db.Open(ctx, OptionsFrom(cfg), log)
	if err != nil {
		fail(err)
	}
	defer d.Close()
	switch cmd {
	case "migrate", "upgrade", "create":
		var target int64
		if flag.NArg() > 1 {
			target, _ = strconv.ParseInt(flag.Arg(1), 10, 64)
		}
		applied, err := d.MigrateUp(ctx, target)
		for _, a := range applied {
			fmt.Println("applied", a)
		}
		if err != nil {
			fail(err)
		}
		v, _ := d.SchemaVersion(ctx)
		fmt.Println("schema version", v)
	case "rollback", "downgrade":
		if flag.NArg() < 2 {
			usage()
		}
		target, err := strconv.ParseInt(flag.Arg(1), 10, 64)
		if err != nil {
			fail(err)
		}
		undone, err := d.MigrateDown(ctx, target)
		for _, u := range undone {
			fmt.Println("rolled back", u)
		}
		if err != nil {
			fail(err)
		}
	case "version":
		v, err := d.SchemaVersion(ctx)
		if err != nil {
			fail(err)
		}
		fmt.Println(v)
	case "import-mysql":
		var opts importOptions
		var dsn string
		for _, a := range flag.Args()[1:] {
			switch a {
			case "--truncate", "-truncate":
				opts.Truncate = true
			default:
				dsn = a
			}
		}
		if dsn == "" {
			usage()
		}
		if err := importMySQL(ctx, d, dsn, opts, log); err != nil {
			fail(err)
		}
	default:
		usage()
	}
}

// OptionsFrom builds connection options from core.yaml.
func OptionsFrom(cfg *config.Core) db.Options {
	return db.Options{
		Host: cfg.Database.Host(), User: cfg.Database.Username(), Password: cfg.Database.Password(),
		Name: cfg.Database.Name(), Port: cfg.Database.Port(), SSLMode: cfg.Database.SSLMode(),
		MaxConns: int32(cfg.Database.MaxConns()),
	}
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, "error:", err)
	os.Exit(1)
}
