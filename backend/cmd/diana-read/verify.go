package main

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"path"
	"slices"
	"strings"
	"sync"

	"github.com/PolarisPyra/Cozynet/backend/internal/cdn"
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/idac"
)

type imageSource struct {
	table     string
	folder    string // fixed subfolder under the game's CDN path, or "" if folderCol is set
	folderCol string // column holding the subfolder name (kind or category)
	pathCols  []string
}

// moduleImageSources maps each picture game module to the database tables and
// columns that reference CDN images. Only these folders are checked or pruned;
// untracked folders (like maimai's chara/plate/frame/icon) are left untouched.
var moduleImageSources = map[string][]imageSource{
	"chuni": {
		{table: "chuni_static_music", folder: "jacket", pathCols: []string{"jacketPath"}},
		{table: "chuni_static_avatar", folder: "avatar", pathCols: []string{"iconPath", "texturePath"}},
		{table: "cozynet_static_chuni_nameplate", folder: "nameplate", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_chuni_system_voice", folder: "system_voice_thumbnails", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_chuni_map_icon", folder: "map_icon", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_chuni_trophy", folder: "honorBackgrounds", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_chuni_character", folder: "characters", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_chuni_ticket", folder: "ticket", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_chuni_stages", folder: "stage", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_chuni_interface", folderCol: "kind", pathCols: []string{"imagePath"}},
	},
	"ongeki": {
		{table: "ongeki_static_music", folder: "jacket", pathCols: []string{"jacketPath"}},
		{table: "ongeki_static_cards", folder: "card", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_ongeki_nameplates", folder: "userplate", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_ongeki_interface", folderCol: "kind", pathCols: []string{"imagePath"}},
	},
	"mai2": {
		{table: "mai2_static_music", folder: "jacket", pathCols: []string{"jacketPath"}},
	},
	"idac": {
		{table: "cozynet_static_idac_car", folder: "car", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_idac_course", folder: "course", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_idac_avatar", folder: "avatar", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_idac_title", folder: "title", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_idac_music", folder: "music", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_idac_chapter", folder: "chapter", pathCols: []string{"imagePath"}},
		{table: "cozynet_static_idac_item", folderCol: "category", pathCols: []string{"imagePath"}},
	},
}

type verifyOptions struct {
	Version *int // nil checks missing files across all versions; non-nil checks only that version
	Prune   bool
	DryRun  bool
}

type verifyStats struct {
	Folders int
	Checked int
	Missing int
	Orphans int
	Pruned  int
}

func verifyAssets(ctx context.Context, database *db.DB, cfg *config.Core, g pictureGame, opts verifyOptions, log *logging.Logger) error {
	s, err := openCDN(cfg, log)
	if err != nil {
		return err
	}
	defer s.Close()
	remote := cfg.Cdn.Path(g.module)
	st, err := verifyCDN(ctx, database, s, g.module, remote, opts, log)
	if err != nil {
		return err
	}
	if opts.Prune {
		verb := "pruned"
		if opts.DryRun {
			verb = "would prune"
		}
		log.Infof("CDN verify %s: %d referenced, %d missing, %d orphaned (%s %d) across %d folders",
			remote, st.Checked, st.Missing, st.Orphans, verb, st.Pruned, st.Folders)
	} else {
		log.Infof("CDN verify %s: %d referenced, %d missing, %d orphaned across %d folders",
			remote, st.Checked, st.Missing, st.Orphans, st.Folders)
	}
	if st.Missing > 0 {
		return fmt.Errorf("CDN verify: %d referenced images are missing from %s", st.Missing, remote)
	}
	return nil
}

func verifyCDN(ctx context.Context, database *db.DB, s cdn.Storage, module, remoteDir string, opts verifyOptions, log *logging.Logger) (verifyStats, error) {
	var st verifyStats
	sources, ok := moduleImageSources[module]
	if !ok {
		return st, fmt.Errorf("CDN verify: unsupported game module %q", module)
	}

	// Always load every version's references for orphan detection so files used
	// by other versions are never flagged or pruned.
	allRefs, folders, err := loadImageRefs(ctx, database, sources, nil)
	if err != nil {
		return st, err
	}
	checkRefs := allRefs
	if opts.Version != nil {
		checkRefs, _, err = loadImageRefs(ctx, database, sources, opts.Version)
		if err != nil {
			return st, err
		}
	}

	totalAll := 0
	for _, files := range allRefs {
		totalAll += len(files)
	}
	if opts.Prune && totalAll == 0 {
		return st, fmt.Errorf("CDN verify: refusing to prune %s because the database has no image references for %s", remoteDir, module)
	}

	var idacPictures map[string]bool
	if module == "idac" {
		idacPictures, err = loadIDACAnnounceRefs(ctx, database)
		if err != nil {
			return st, err
		}
	}

	const sampleLimit = 20
	for _, folder := range folders {
		remoteFolder := path.Join(remoteDir, folder)
		entries, err := s.ListEntries(remoteFolder)
		if err != nil {
			return st, fmt.Errorf("CDN verify: listing %s: %w", remoteFolder, err)
		}
		remoteFiles := make(map[string]bool, len(entries))
		for name, e := range entries {
			if !e.IsDir {
				remoteFiles[name] = true
			}
		}

		expected := checkRefs[folder]
		keepAll := allRefs[folder]
		var missing, orphans []string
		for name := range expected {
			if !remoteFiles[name] {
				missing = append(missing, name)
			}
		}
		for name := range remoteFiles {
			if !keepAll[name] {
				orphans = append(orphans, name)
			}
		}
		slices.Sort(missing)
		slices.Sort(orphans)

		st.Folders++
		st.Checked += len(expected)
		st.Missing += len(missing)
		st.Orphans += len(orphans)

		if len(missing) == 0 && len(orphans) == 0 {
			log.Infof("CDN verify %s: ok (%d files)", remoteFolder, len(expected))
			continue
		}
		log.Warnf("CDN verify %s: %d referenced, %d missing, %d orphaned", remoteFolder, len(expected), len(missing), len(orphans))
		for i, name := range missing {
			if i >= sampleLimit {
				log.Warnf("CDN verify %s: ... and %d more missing", remoteFolder, len(missing)-sampleLimit)
				break
			}
			log.Warnf("CDN verify %s: missing %s", remoteFolder, name)
		}
		for i, name := range orphans {
			if i >= sampleLimit {
				log.Warnf("CDN verify %s: ... and %d more orphaned", remoteFolder, len(orphans)-sampleLimit)
				break
			}
			log.Warnf("CDN verify %s: orphan %s", remoteFolder, name)
		}

		if opts.Prune && len(orphans) > 0 {
			if opts.DryRun {
				log.Infof("CDN verify %s: would delete %d orphaned files", remoteFolder, len(orphans))
				st.Pruned += len(orphans)
			} else {
				if err := deleteOrphans(s, remoteFolder, orphans); err != nil {
					return st, err
				}
				log.Infof("CDN verify %s: deleted %d orphaned files", remoteFolder, len(orphans))
				st.Pruned += len(orphans)
			}
		}
	}

	// Verify IDAC time-release announcement pictures exist on the CDN without
	// pruning mirrored pictures from other game versions.
	if len(idacPictures) > 0 {
		remoteFolder := path.Join(remoteDir, idac.AnnounceSubdir)
		entries, err := s.ListEntries(remoteFolder)
		if err != nil {
			return st, fmt.Errorf("CDN verify: listing %s: %w", remoteFolder, err)
		}
		var missing []string
		for name := range idacPictures {
			if e, ok := entries[name]; !ok || e.IsDir {
				missing = append(missing, name)
			}
		}
		slices.Sort(missing)
		st.Folders++
		st.Checked += len(idacPictures)
		st.Missing += len(missing)
		if len(missing) == 0 {
			log.Infof("CDN verify %s: ok (%d files)", remoteFolder, len(idacPictures))
		} else {
			log.Warnf("CDN verify %s: %d referenced, %d missing", remoteFolder, len(idacPictures), len(missing))
			for i, name := range missing {
				if i >= sampleLimit {
					log.Warnf("CDN verify %s: ... and %d more missing", remoteFolder, len(missing)-sampleLimit)
					break
				}
				log.Warnf("CDN verify %s: missing %s", remoteFolder, name)
			}
		}
	}
	return st, nil
}

func loadIDACAnnounceRefs(ctx context.Context, database *db.DB) (map[string]bool, error) {
	rows, err := database.Query(ctx, `SELECT data FROM idac_static_data WHERE kind = 'timerelease'`)
	if err != nil {
		return nil, fmt.Errorf("CDN verify: querying idac_static_data: %w", err)
	}
	refs := map[string]bool{}
	for _, r := range rows {
		for _, item := range r.Obj("data").Objs("annaunce_image") {
			if name, ok := idac.AnnounceFilename(item.Str("url")); ok {
				refs[name] = true
			}
		}
	}
	return refs, nil
}

func loadImageRefs(ctx context.Context, database *db.DB, sources []imageSource, version *int) (map[string]map[string]bool, []string, error) {
	refs := map[string]map[string]bool{}
	folderSet := map[string]bool{}
	add := func(folder, file string) {
		folder = strings.Trim(strings.TrimSpace(folder), "/")
		file = strings.TrimSpace(file)
		if folder == "" || file == "" {
			return
		}
		folderSet[folder] = true
		if refs[folder] == nil {
			refs[folder] = map[string]bool{}
		}
		refs[folder][file] = true
	}

	for _, src := range sources {
		if src.folder != "" {
			folderSet[src.folder] = true
		}
		cols := make([]string, 0, len(src.pathCols)+1)
		if src.folderCol != "" {
			cols = append(cols, db.Q(src.folderCol))
		}
		for _, c := range src.pathCols {
			cols = append(cols, db.Q(c))
		}
		q := fmt.Sprintf("SELECT DISTINCT %s FROM %s", strings.Join(cols, ", "), src.table)
		var args []any
		if version != nil {
			q += " WHERE version = $1"
			args = append(args, *version)
		}
		rows, err := database.Query(ctx, q, args...)
		if err != nil {
			return nil, nil, fmt.Errorf("CDN verify: querying %s: %w", src.table, err)
		}
		for _, r := range rows {
			folder := src.folder
			if src.folderCol != "" {
				folder = r.Str(src.folderCol)
			}
			for _, c := range src.pathCols {
				if v := r.Str(c); v != "" {
					add(folder, v)
				}
			}
		}
	}
	return refs, slices.Sorted(maps.Keys(folderSet)), nil
}

func deleteOrphans(s cdn.Storage, remoteFolder string, names []string) error {
	// FTP Client uses a single control connection and is not safe for concurrent commands.
	if _, isFTP := s.(*cdn.Client); isFTP || len(names) <= 1 {
		for _, name := range names {
			if err := s.Delete(path.Join(remoteFolder, name)); err != nil {
				return fmt.Errorf("deleting %s: %w", path.Join(remoteFolder, name), err)
			}
		}
		return nil
	}

	const workers = 16
	var (
		mu   sync.Mutex
		idx  int
		errs []error
		wg   sync.WaitGroup
	)
	for range min(workers, len(names)) {
		wg.Go(func() {
			for {
				mu.Lock()
				if idx >= len(names) || len(errs) > 0 {
					mu.Unlock()
					return
				}
				name := names[idx]
				idx++
				mu.Unlock()
				if err := s.Delete(path.Join(remoteFolder, name)); err != nil {
					mu.Lock()
					errs = append(errs, fmt.Errorf("deleting %s: %w", path.Join(remoteFolder, name), err))
					mu.Unlock()
					return
				}
			}
		})
	}
	wg.Wait()
	return errors.Join(errs...)
}
