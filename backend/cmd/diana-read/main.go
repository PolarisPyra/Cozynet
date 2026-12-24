// Command diana-read is read.py: it runs the static data importers of
// the titles that serve --game. Title packages are linked in elsewhere (a
// blank-import file); this file only uses the reader registry.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
	"github.com/PolarisPyra/Cozynet/backend/internal/server"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

func main() { os.Exit(run(os.Args[1:])) }

func run(argv []string) int {
	fs := flag.NewFlagSet("diana-read", flag.ContinueOnError)
	game := fs.String("game", "", "The game we are importing.")
	version := fs.Int("version", 0, "The game version we are importing.")
	bin := fs.String("binfolder", "", "Folder containing A000 base data")
	opt := fs.String("optfolder", "", "Folder containing Option data folders")
	cfgDir := fs.String("config", "", "Folder containing core.yaml and the game yamls. Defaults to ./config if it has a core.yaml, otherwise the user config folder ($XDG_CONFIG_HOME/diana, %AppData%\\diana on Windows).")
	workDir := fs.String("workdir", "", "Folder the images (titles/) and logs/ are written to. Defaults to the current folder with ./config, otherwise the user data folder ($XDG_DATA_HOME/diana, %LocalAppData%\\diana on Windows).")
	extra := fs.String("extra", "", "Any extra data that a reader might require.")
	sshHost := fs.String("ssh", "", "Reach the database through an ssh tunnel to this host (an alias from ~/.ssh/config works). The tunnel is opened and closed by diana-read. Defaults to database.ssh_host in core.yaml.")
	sshDB := fs.String("ssh-db", "127.0.0.1:5432", "With an ssh tunnel: the database address as seen from the ssh host.")
	assetsTo := fs.String("assets-to", "", "After a successful import, rsync the extracted titles/ folder into this destination (local path or host:path), e.g. the folder holding the frontend's titles/.")
	noCdn := fs.Bool("no-cdn", false, "Do not upload the extracted images to the CDN set in core.yaml.")
	cdnDry := fs.Bool("cdn-dry-run", false, "List what would be uploaded to the CDN; upload nothing.")
	cdnOnly := fs.Bool("cdn-only", false, "Only upload the images already extracted in the working directory to the CDN; import nothing (--version and the data folders are not needed).")
	if err := fs.Parse(argv); err != nil {
		return 2
	}
	seen := map[string]bool{}
	fs.Visit(func(f *flag.Flag) { seen[f.Name] = true })
	var missing []string
	required := []string{"game", "version"}
	if *cdnOnly {
		required = []string{"game"}
	}
	for _, n := range required {
		if !seen[n] {
			missing = append(missing, "--"+n)
		}
	}
	if len(missing) > 0 {
		fs.Usage()
		fmt.Fprintf(os.Stderr, "diana-read: error: the following arguments are required: %s\n", strings.Join(missing, ", "))
		return 2
	}

	userCfg := false
	if *cfgDir == "" {
		*cfgDir, userCfg = defaultConfigDir()
	}
	if *workDir == "" && userCfg {
		d, err := userDataDir()
		if err != nil {
			fmt.Fprintln(os.Stderr, "diana-read: no user data folder, pass --workdir:", err)
			return 1
		}
		*workDir = d
	}
	if *workDir != "" {
		paths := []*string{cfgDir, bin, opt, extra}
		if !isRemote(*assetsTo) {
			paths = append(paths, assetsTo)
		}
		if err := absAll(paths...); err != nil {
			fmt.Fprintln(os.Stderr, "diana-read:", err)
			return 1
		}
		if err := os.MkdirAll(*workDir, 0o755); err != nil {
			fmt.Fprintln(os.Stderr, "diana-read:", err)
			return 1
		}
		if err := os.Chdir(*workDir); err != nil {
			fmt.Fprintln(os.Stderr, "diana-read:", err)
			return 1
		}
	}
	if _, err := os.Stat(filepath.Join(*cfgDir, "core.yaml")); err != nil {
		fmt.Fprintf(os.Stderr, "diana-read: no core.yaml in %s (copy config/example/core.yaml there, or pass --config)\n", *cfgDir)
		return 1
	}
	if wd, err := os.Getwd(); err == nil {
		fmt.Fprintf(os.Stderr, "diana-read: config %s, writing images to %s\n", *cfgDir, filepath.Join(wd, "titles"))
	}

	cfg, err := config.LoadCore(*cfgDir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	// Checked before an import that takes minutes.
	pictures, hasPictures := pictureGameFor(*game)
	upload := hasPictures && (*cdnOnly || (cfg.Cdn.Enable() || *cdnDry) && !*noCdn)
	if hasPictures && !*cdnOnly {
		if err := pictures.checkAssetKey(cfg, *cfgDir); err != nil {
			fmt.Fprintln(os.Stderr, "diana-read:", err)
			return 1
		}
	}
	if upload {
		if err := pictures.checkUpload(cfg); err != nil {
			fmt.Fprintln(os.Stderr, "diana-read:", err)
			return 1
		}
	}

	if !seen["ssh"] {
		*sshHost = cfg.Database.SSHHost()
	}
	var tunnel *sshTunnel
	if *sshHost != "" && !*cdnOnly {
		fmt.Fprintf(os.Stderr, "diana-read: opening ssh tunnel to %s (%s)...\n", *sshHost, *sshDB)
		t, err := openTunnel(*sshHost, *sshDB, 20*time.Second)
		if err != nil {
			fmt.Fprintln(os.Stderr, "diana-read:", err)
			return 1
		}
		tunnel = t
		defer tunnel.Close()
		// Environment overrides win over core.yaml (config.Tree).
		os.Setenv("CFG_core_database_host", "127.0.0.1")
		os.Setenv("CFG_core_database_port", strconv.Itoa(tunnel.Port))
	}

	lv := logging.Info
	if cfg.Server.IsDevelop() {
		lv = logging.Debug
	}
	bar := progress.New(os.Stdout)
	if bar.Terminal() {
		logging.Console = bar
		if file, err := filepath.Abs(filepath.Join(cfg.Server.LogDir(), "reader.log")); err == nil {
			fmt.Fprintln(os.Stderr, "diana-read: details are written to", file)
		}
	}
	log := logging.New(cfg.Server.LogDir(), "reader", "Reader", lv)

	if *cdnOnly {
		if !cfg.Cdn.Enable() && !*cdnDry {
			log.Errorf("--cdn-only: cdn.enable is not True in %s/core.yaml", *cfgDir)
			return 1
		}
		if !hasPictures {
			log.Infof("CDN: %s has no images to upload", *game)
			return 0
		}
		if err := uploadAssets(cfg, pictures, *cdnDry, log, bar); err != nil {
			log.Errorf("%v", err)
			return 1
		}
		return 0
	}

	if !seen["binfolder"] && !seen["optfolder"] {
		log.Errorf("Must specify either bin or opt directory")
		fs.Usage()
		return 1
	}
	trim := func(s string) string {
		if strings.HasSuffix(s, "\\") || strings.HasSuffix(s, "/") {
			return s[:len(s)-1]
		}
		return s
	}
	args := title.ReaderArgs{Version: *version, Extra: *extra}
	if seen["binfolder"] {
		args.BinDir = trim(*bin)
	}
	if seen["optfolder"] {
		args.OptDir = trim(*opt)
	}

	log.Infof("Starting importer...")

	ctx, skip := db.SkipUnchanged(progress.With(context.Background(), bar))
	readers := title.ReadersFor(*game)
	if len(readers) > 0 {
		dbLog := logging.New(cfg.Server.LogDir(), "db", "Database", cfg.Database.Loglevel())
		database, err := db.Open(ctx, server.OptionsFrom(cfg), dbLog)
		if err != nil {
			log.Errorf("Failed to connect to the database: %v", err)
			if tunnel != nil {
				if s := tunnel.Stderr(); s != "" {
					log.Errorf("ssh: %s", s)
				}
				log.Errorf("If ssh says \"administratively prohibited\", the server's sshd has AllowTcpForwarding no for this user.")
			}
			return 1
		}
		defer database.Close()
		env := &title.Env{Core: cfg, CfgDir: *cfgDir, DB: database, Data: store.New(database, cfg)}
		bar.Start("Importing")
		for _, fn := range readers {
			if err := fn(ctx, env, log, args); err != nil {
				bar.Stop()
				log.Errorf("%v", err)
				return 1
			}
		}
		bar.Finish()
		if created, changed, same := skip.Counts(); created+changed+same > 0 {
			log.Infof("Database: %d new, %d changed, %d already up to date", created, changed, same)
		}
	}

	if upload {
		if err := uploadAssets(cfg, pictures, *cdnDry, log, bar); err != nil {
			log.Errorf("%v", err)
			return 1
		}
	}

	if *assetsTo != "" {
		if strings.HasPrefix(*assetsTo, "-") {
			log.Errorf("--assets-to %q: destination must not start with '-'", *assetsTo)
			return 1
		}
		if _, err := os.Stat("titles"); err != nil {
			log.Warnf("--assets-to: no titles/ folder in the working directory, nothing to copy")
		} else {
			log.Infof("Copying titles/ to %s", *assetsTo)
			cmd := exec.Command("rsync", "-a", "--", "titles", strings.TrimSuffix(*assetsTo, "/")+"/")
			cmd.Stdout, cmd.Stderr = os.Stderr, os.Stderr
			if err := cmd.Run(); err != nil {
				log.Errorf("rsync to %s failed: %v", *assetsTo, err)
				return 1
			}
		}
	}

	log.Infof("Done")
	return 0
}
