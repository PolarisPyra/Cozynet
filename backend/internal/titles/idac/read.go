package idac

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// latestRelease is the version of a TimeReleaseData.bin without a version in
// its name: the game's current data.
const latestRelease = 341

var (
	reAccessCode  = regexp.MustCompile(`^\d{20}$`)
	reRelease     = regexp.MustCompile(`^\d{3,4}$`)
	reTimeRelease = regexp.MustCompile(`(?i)^TimeReleaseData(?:_v(\d{4}))?\.bin$`)
)

// Read is IDACReader. --optfolder imports a profile JSON (a file, or a folder
// with idac_profile.json) into the player whose access code is in --extra.
// --binfolder reads the time release data and the names and pictures of cars,
// courses and items in the game folder, or time release data from elsewhere;
// --extra may name the release of the unversioned file (340 = 3.40).
func Read(ctx context.Context, env *title.Env, log *logging.Logger, args title.ReaderArgs) error {
	name, ok := VersionNames[args.Version]
	if !ok {
		return fmt.Errorf("invalid IDAC version %d", args.Version)
	}
	log.Infof("Start importer for %s", name)
	extra := ""
	if args.Extra != "" {
		extra = filepath.Base(args.Extra) // --workdir makes it a path
	}
	if args.BinDir == "" && args.OptDir == "" {
		return errors.New("nothing to import: give --binfolder (game folder) or --optfolder (profile JSON)")
	}
	if args.BinDir != "" {
		release := latestRelease
		if reRelease.MatchString(extra) {
			release, _ = strconv.Atoi(extra)
		}
		if err := readTimeRelease(ctx, env.Data.DB, log, args.BinDir, release); err != nil {
			return err
		}
		if args.Version >= VerSeason3 { // Season 1-2 use different static tables
			if err := readNames(ctx, env.Data.DB, log, args.BinDir, args.Version, env.Core.Cdn.AssetHmacKey()); err != nil {
				return err
			}
		}
	}
	if args.OptDir != "" {
		if !reAccessCode.MatchString(extra) {
			return errors.New("a profile import needs the player's 20 digit access code in --extra")
		}
		return readProfile(ctx, &Data{Data: env.Data, ver: args.Version}, log, args.OptDir, extra)
	}
	return nil
}

// readProfile imports {"table": [rows]}, the format of ARTEMiS.
func readProfile(ctx context.Context, d *Data, log *logging.Logger, path, accessCode string) error {
	if !strings.EqualFold(filepath.Ext(path), ".json") {
		path = filepath.Join(path, "idac_profile.json")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	tables, err := jsonx.DecodeObj(raw)
	if err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	return d.DB.InTx(ctx, func(ctx context.Context) error {
		uid, ok := d.Card.GetUserIdFromCard(ctx, accessCode)
		if !ok {
			if uid, ok = d.User.CreateUser(ctx, nil, nil, nil, nil, 1); !ok {
				return errors.New("could not create a user")
			}
			if _, ok = d.Card.CreateCard(ctx, uid, accessCode); !ok {
				return errors.New("could not register the access code")
			}
			log.Infof("Created user %d for the access code", uid)
		}
		failed := 0
		for _, table := range tables.Keys() {
			_, known := db.Lookup(table)
			if !known || !strings.HasPrefix(table, "idac_profile") && !strings.HasPrefix(table, "idac_user_") {
				log.Warnf("Unknown table %s, skipped", table)
				continue
			}
			rows := tables.Objs(table)
			if o := tables.Obj(table); o != nil {
				rows = []*jsonx.Obj{o}
			}
			saved := 0
			for _, r := range rows {
				if d.Put(ctx, table, uid, r) {
					saved++
				}
			}
			failed += len(rows) - saved
			log.Infof("%s: imported %d of %d rows", table, saved, len(rows))
		}
		if failed > 0 {
			return fmt.Errorf("%d rows were not imported", failed)
		}
		return nil
	})
}

// readTimeRelease finds the time release data below dir (or the one file dir
// names) and stores it by game version: the game's TimeReleaseData*.bin and
// released JSON (20261224_timeRelease_v0341.json). Newer data is kept.
func readTimeRelease(ctx context.Context, d *db.DB, log *logging.Logger, dir string, release int) error {
	// WalkDir does not follow a link to the game folder.
	dir, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return err
	}
	found := 0
	announceURLs := map[string]string{}
	err = d.InTx(ctx, func(ctx context.Context) error {
		return filepath.WalkDir(dir, func(path string, e fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			m := reTimeRelease.FindStringSubmatch(e.Name())
			ver, number, released := releasedName(e.Name())
			if m == nil && !released || e.IsDir() {
				return nil
			}
			raw, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			var data *jsonx.Obj
			if released {
				data, err = parseReleased(raw)
			} else {
				if ver = release; m[1] != "" {
					ver, _ = strconv.Atoi(m[1])
				}
				number, data, err = parseTimeRelease(raw)
			}
			if err != nil {
				return fmt.Errorf("%s: %w", path, err)
			}
			found++
			collectAnnounceURLs(announceURLs, data)
			have, err := d.QueryOne(ctx, `SELECT "number" FROM idac_static_data WHERE kind = 'timerelease' AND "version" = $1`, ver)
			if err != nil {
				return err
			}
			if have != nil && have.Int("number") > number {
				log.Infof("Time release data for %d.%02d: kept number %d, %s is older (%d)", ver/100, ver%100, have.Int("number"), e.Name(), number)
				return nil
			}
			if _, err := d.UpsertE(ctx, "idac_static_data", jsonx.O("kind", "timerelease", "version", ver, "number", number, "data", data), nil); err != nil {
				return err
			}
			log.Infof("Time release data for %d.%02d (number %d)", ver/100, ver%100, number)
			return nil
		})
	})
	if err == nil && found == 0 {
		err = fmt.Errorf("no TimeReleaseData*.bin or <date>_timeRelease_v<version>.json in %s", dir)
	}
	if err != nil {
		return err
	}
	return downloadAnnouncePictures(ctx, nil, filepath.Join(pictureDir, AnnounceSubdir), announceURLs, log)
}

// parseTimeRelease reads a TimeReleaseData file: 10 11 20 20, the data number
// and the JSON length (int32 LE), then the JSON.
func parseTimeRelease(raw []byte) (int64, *jsonx.Obj, error) {
	if len(raw) < 12 || !bytes.HasPrefix(raw, []byte{0x10, 0x11, 0x20, 0x20}) {
		return 0, nil, errors.New("not a TimeReleaseData file")
	}
	number, size := binary.LittleEndian.Uint32(raw[4:]), binary.LittleEndian.Uint32(raw[8:])
	body := raw[12:]
	if uint64(size) > uint64(len(body)) {
		return 0, nil, errors.New("file is cut short")
	}
	o, err := jsonx.DecodeObj(bytes.TrimRight(body[:size], "\x00"))
	if err != nil {
		return 0, nil, err
	}
	return int64(number), o, nil
}
