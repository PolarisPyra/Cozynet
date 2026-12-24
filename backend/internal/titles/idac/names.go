package idac

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
	"github.com/PolarisPyra/Cozynet/backend/internal/unreal"
)

// The game's paks: the main one and its updates (_0_P). Movies and the like
// are in others.
var reGamePak = regexp.MustCompile(`(?i)^GameProject-WindowsNoEditor(_\d+_P)?\.pak$`)

// readNames stores the names and pictures in the game's paks for Cozynet.
// Without a pak below dir (a folder with only time release data) there is
// nothing to do. hmacKey is cdn.asset_hmac_key.
func readNames(ctx context.Context, d *db.DB, log *logging.Logger, dir string, version int, hmacKey string) error {
	dir, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return err
	}
	var paks []string
	err = filepath.WalkDir(dir, func(p string, e fs.DirEntry, err error) error {
		if err == nil && !e.IsDir() && reGamePak.MatchString(e.Name()) {
			paks = append(paks, p)
		}
		return err
	})
	if err != nil {
		return err
	}
	if len(paks) == 0 {
		log.Infof("No GameProject-WindowsNoEditor.pak in %s, so no names of cars, courses and items", dir)
		return nil
	}
	if !slices.ContainsFunc(paks, func(p string) bool { return !unreal.IsUpdate(p) }) {
		return fmt.Errorf("%s only has the update %s: give the folder of the whole game", dir, filepath.Base(paks[0]))
	}
	for _, p := range paks {
		if filepath.Dir(p) != filepath.Dir(paks[0]) {
			return fmt.Errorf("more than one game in %s: %s and %s", dir, paks[0], p)
		}
		log.Infof("Reading names and pictures from %s", p)
	}
	// The shares are about how long each part takes. Only the first import has
	// pictures to write.
	const namesShare = 0.05
	picturesShare := 0.65
	if _, err := os.Stat(pictureDir); err == nil {
		picturesShare = 0.02
	}
	bar := progress.From(ctx)
	bar.Part(1 - picturesShare - namesShare)
	game, err := unreal.OpenGame(paks, func(done, total int64) { bar.Set(int(done), int(total)) })
	if err != nil {
		return err
	}
	defer game.Close()
	data, err := readGame(game, hmacKey)
	if err != nil {
		return err
	}
	bar.Part(picturesShare)
	if err := savePictures(ctx, log, game, data.pictures); err != nil {
		return err
	}
	bar.Part(namesShare)
	return saveNames(ctx, d, log, version, data.tables)
}

// nameTable is what goes into one cozynet_static_idac_* table.
type nameTable struct {
	name string
	rows []*jsonx.Obj
}

// saveNames writes all tables or none. Importing again replaces the version's
// rows in the tables that differ from the game.
func saveNames(ctx context.Context, d *db.DB, log *logging.Logger, version int, tables []*nameTable) error {
	bar := progress.From(ctx)
	return d.Tx(ctx, func(tx pgx.Tx) error {
		bar.SetTotal(len(tables))
		for _, t := range tables {
			if len(t.rows) == 0 {
				return errors.New("the game has no " + t.name + " names")
			}
			table := "cozynet_static_idac_" + t.name
			var cols []string
			for _, c := range t.rows[0].Keys() {
				cols = append(cols, db.Q(c))
			}
			list := strings.Join(cols, ", ")
			stored, err := d.Query(ctx, fmt.Sprintf("SELECT %s FROM %s WHERE version = $1", list, table), version)
			if err != nil {
				return fmt.Errorf("%s: %w", table, err)
			}
			have := make(map[string]bool, len(stored))
			for _, r := range stored {
				have[jsonx.Dumps(r)] = true
			}
			same := 0
			for _, r := range t.rows {
				if have[jsonx.Dumps(r)] {
					same++
				}
			}
			created := max(0, len(t.rows)-len(stored))
			db.Count(ctx, created, len(t.rows)-same-created, same)
			if same == len(t.rows) && same == len(stored) {
				log.Infof("%s: %d rows, already up to date", table, same)
				bar.Add(1)
				continue
			}
			if _, err := tx.Exec(ctx, "DELETE FROM "+table+" WHERE version = $1", version); err != nil {
				return fmt.Errorf("%s: %w", table, err)
			}
			// One statement per table, as every round trip counts with --ssh.
			_, err = tx.Exec(ctx, fmt.Sprintf(`INSERT INTO %s (version, %s)
				SELECT $1, %s FROM jsonb_populate_recordset(NULL::%s, $2::text::jsonb)`,
				table, list, list, table), version, jsonx.Dumps(t.rows))
			if err != nil {
				return fmt.Errorf("%s: %w", table, err)
			}
			log.Infof("%s: %d rows", table, len(t.rows))
			bar.Add(1)
		}
		return nil
	})
}
