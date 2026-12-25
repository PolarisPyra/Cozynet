// Package chuniread is the CHUNITHM static data importer, a port of
// titles/chuni/read.py (ChuniReader). It reads the A000/option folders of a
// CHUNITHM install, fills the chuni_static_* and cozynet_static_chuni_*
// tables and converts the images it references to WebP under
// titles/chuni/assets/img (relative to the working directory, like Python).
package chuniread

import (
	"context"
	"errors"
	"fmt"
	"iter"
	"os"
	"path/filepath"
	"strconv"
	"unicode/utf8"

	"github.com/PolarisPyra/Cozynet/backend/internal/assetname"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
)

func init() {
	title.RegisterReader([]string{
		chuniconst.GameCode, chuniconst.GameCodeNew, chuniconst.GameCodeInt, chuniconst.GameCodeCn,
	}, Read)
}

// assetDir is where the converted images go (relative to the working
// directory, as in Python).
const assetDir = "titles/chuni/assets/img"

type ddsEntry struct {
	path string // .../DDSImage.xml
	data *ddsImageData
}

type reader struct {
	ctx       context.Context
	log       *logging.Logger
	data      *chunidb.Data
	version   int64
	hmacKey   string
	ddsImages map[string]ddsEntry
	bar       *progress.Bar
}

// Read is ChuniReader(...).read().
//
// Each data folder is wrapped in a database transaction, matching Python.
// Where Python crashed (an exception it did not catch) Read returns an
// error and stops the import.
func Read(ctx context.Context, env *title.Env, log *logging.Logger, args title.ReaderArgs) error {
	version := int64(args.Version)
	n := int64(len(chuniconst.VersionNames))
	if version < 0 || version >= n {
		log.Errorf("Invalid chunithm version %d", version)
		return fmt.Errorf("invalid chunithm version %d", version)
	}
	log.Infof("Start importer for %s", chuniconst.GameVerToString(version))

	r := &reader{
		ctx:       ctx,
		log:       log,
		data:      chunidb.New(env.Data),
		version:   version,
		hmacKey:   env.Core.Cdn.AssetHmacKey(),
		ddsImages: map[string]ddsEntry{},
		bar:       progress.From(ctx),
	}
	return r.read(args)
}

func (r *reader) read(args title.ReaderArgs) error {
	var dataDirs []string
	if args.BinDir != "" {
		dataDirs = append(dataDirs, title.GetDataDirectories(args.BinDir)...)
	}
	if args.OptDir != "" {
		dataDirs = append(dataDirs, title.GetDataDirectories(args.OptDir)...)
	}

	weDiff := int64(4)
	if r.version >= chuniconst.VerChunithmNew {
		weDiff = 5
	}

	for _, d := range []string{"avatar", "jacket", "nameplate", "system_voice_thumbnails", "map_icon",
		"characters", "ticket", "stage", kindLogo, kindPlate, kindBadge, kindAvatar} {
		if err := os.MkdirAll(filepath.Join(assetDir, d), 0o755); err != nil {
			return err
		}
	}

	pictures := r.interfacePictures(dataDirs)
	total := len(pictures)
	for _, dir := range dataDirs {
		for _, sub := range []string{"ddsImage", "event", "music", "chargeItem", "avatarAccessory", "loginBonusPreset"} {
			_ = walkDirs(filepath.Join(dir, sub), func(_ string, dirs []string) error {
				total += len(dirs)
				return nil
			})
		}
		plain := []string{"namePlate", "systemVoice", "mapIcon", "trophy", "chara", "ticket", "skill"}
		if r.version >= chuniconst.VerChunithmXVerse {
			plain = append(plain, "stage")
		}
		for _, sub := range plain {
			total += len(listDirs(filepath.Join(dir, sub)))
		}
	}
	r.bar.SetTotal(total)

	if err := r.inTx(func() error {
		r.readInterface(pictures)
		return nil
	}); err != nil {
		return err
	}

	for _, dir := range dataDirs {
		r.log.Infof("Reading DDSImage from %s", dir)
		err := walkDirs(filepath.Join(dir, "ddsImage"), func(root string, dirs []string) error {
			for sub := range r.each(dirs) {
				p := filepath.Join(root, sub, "DDSImage.xml")
				if !isFile(p) {
					continue
				}
				x, err := parsePath(p, parseDDSImage)
				if err != nil {
					if caught(err, false) {
						r.log.Warnf("Failed to parse %s: %v", p, err)
						continue
					}
					return err
				}
				r.ddsImages[sub] = ddsEntry{p, x}
			}
			return nil
		})
		if err != nil {
			return err
		}
	}

	for _, dir := range dataDirs {
		r.log.Infof("Read from %s", dir)
		err := r.inTx(func() error {
			optID, err := r.readOptInfo(dir)
			if err != nil {
				return err
			}
			steps := []func() error{
				func() error { return r.readEvents(filepath.Join(dir, "event"), optID) },
				func() error { return r.readMusic(filepath.Join(dir, "music"), weDiff, optID) },
				func() error { return r.readCharges(filepath.Join(dir, "chargeItem"), optID) },
				func() error { return r.readAvatar(filepath.Join(dir, "avatarAccessory"), optID) },
				func() error { return r.readLoginBonus(dir, optID) },
				func() error { return r.readNameplate(filepath.Join(dir, "namePlate"), optID) },
				func() error { return r.readSystemVoice(filepath.Join(dir, "systemVoice"), optID) },
				func() error { return r.readMapIcon(filepath.Join(dir, "mapIcon"), optID) },
				func() error { return r.readTrophy(filepath.Join(dir, "trophy"), optID) },
				func() error { return r.readCharacter(filepath.Join(dir, "chara"), optID) },
				func() error { return r.readTicket(filepath.Join(dir, "ticket"), optID) },
				func() error { return r.readSkill(filepath.Join(dir, "skill"), optID) },
			}
			if r.version >= chuniconst.VerChunithmXVerse {
				steps = append(steps, func() error { return r.readStages(filepath.Join(dir, "stage"), optID) })
			}
			for _, step := range steps {
				if err := step(); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	return nil
}

func (r *reader) inTx(fn func() error) error {
	return r.data.DB.InTx(r.ctx, func(txCtx context.Context) error {
		prev := r.ctx
		r.ctx = txCtx
		defer func() { r.ctx = prev }()
		return fn()
	})
}

// each goes through folders and moves the progress bar on.
func (r *reader) each(dirs []string) iter.Seq[string] {
	return func(yield func(string) bool) {
		for _, d := range dirs {
			if !yield(d) {
				return
			}
			r.bar.Add(1)
		}
	}
}

// parsePath is parser.from_path: a missing or unreadable file is an
// error Python did not catch; parse failures are *parseError.
func parsePath[T any](p string, build func(*xnode) (*T, error)) (*T, error) {
	b, err := os.ReadFile(p)
	if err != nil {
		return nil, err
	}
	n, err := parseTree(b)
	if err != nil {
		return nil, err
	}
	return build(n)
}

// parseString is open(p, encoding="utf-8").read() + parser.from_string:
// read.py caught nothing around these, so every failure is fatal.
func parseString[T any](p string, build func(*xnode) (*T, error)) (*T, error) {
	b, err := os.ReadFile(p)
	if err != nil {
		return nil, err
	}
	if !utf8.Valid(b) {
		return nil, fmt.Errorf("%s: 'utf-8' codec can't decode the file", p)
	}
	n, err := parseTree(b)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", p, err)
	}
	x, err := build(n)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", p, err)
	}
	return x, nil
}

// caught reports whether read.py's except (ParserError, TypeError[,
// XmlContextError]) clause handled err.
func caught(err error, withContext bool) bool {
	var pe *parseError
	if !errors.As(err, &pe) {
		return false
	}
	return pe.kind != kindContext || withContext
}

func (r *reader) readLoginBonus(rootDir string, optID *int64) error {
	return walkDirs(filepath.Join(rootDir, "loginBonusPreset"), func(root string, dirs []string) error {
		for dir := range r.each(dirs) {
			p := filepath.Join(root, dir, "LoginBonusPreset.xml")
			if !exists(p) {
				continue
			}
			preset, err := parseString(p, parseLoginBonusPreset)
			if err != nil {
				return err
			}
			if preset.Name.ID == nil || preset.Name.Str == nil {
				r.log.Warnf("Login bonus preset %s does not have a name", dir)
				continue
			}
			id, name := *preset.Name.ID, *preset.Name.Str
			if _, ok := r.data.Static.PutLoginBonusPreset(r.ctx, r.version, id, name, !preset.DisableFlag, optID); ok {
				r.log.Infof("Inserted login bonus preset %d", id)
			} else {
				r.log.Warnf("Failed to insert login bonus preset %d", id)
			}

			for idx, info := range preset.InfoBonusIDs {
				if info.ID == nil || info.Str == nil {
					r.log.Warnf("Login bonus preset %s, info index %d does not have a name", dir, idx)
					continue
				}
				bonusID, bonusName := *info.ID, *info.Str
				bp := filepath.Join(rootDir, "loginBonus", fmt.Sprintf("loginBonus%d", bonusID), "LoginBonus.xml")
				if !exists(bp) {
					continue
				}
				bonus, err := parseString(bp, parseLoginBonus)
				if err != nil {
					return err
				}
				if bonus.Present.ID == nil || bonus.Present.Str == nil {
					r.log.Warnf("Present of login bonus %d is missing", bonusID)
					continue
				}
				if r.refuseBlank("chuni_static_login_bonus", bonus.Blank) {
					r.log.Warnf("Failed to insert login bonus %d", bonusID)
				} else if _, ok := r.data.Static.PutLoginBonus(r.ctx, r.version, id, bonusID, bonusName,
					*bonus.Present.ID, *bonus.Present.Str, bonus.ItemNum, bonus.NeedLoginDayCount,
					bonus.LoginBonusCategoryType, optID); ok {
					r.log.Infof("Inserted login bonus %d", bonusID)
				} else {
					r.log.Warnf("Failed to insert login bonus %d", bonusID)
				}
			}
		}
		return nil
	})
}

// refuseBlank reports a row Python inserted with "" in the integer or
// boolean column col (blankCol): the database refused it, so the row is
// not written. It logs that error and returns true when col is set.
func (r *reader) refuseBlank(table, col string) bool {
	if col == "" {
		return false
	}
	r.log.Errorf("Incorrect value: '' for column %s.%s", table, col)
	return true
}

func (r *reader) readEvents(evtDir string, optID *int64) error {
	err := walkDirs(evtDir, func(root string, dirs []string) error {
		for dir := range r.each(dirs) {
			p := filepath.Join(root, dir, "Event.xml")
			if !exists(p) {
				continue
			}
			event, err := parsePath(p, parseEvent)
			if err != nil {
				if caught(err, false) {
					r.log.Warnf("Failed to parse %s/Event.xml: %v", dir, err)
					continue
				}
				return err
			}
			if event.Name.ID == nil || event.Name.Str == nil {
				r.log.Warnf("%s/Event.xml does not contain a name", dir)
				continue
			}
			id := *event.Name.ID
			if _, ok := r.data.Static.PutEvent(r.ctx, r.version, id, event.SubstancesType, *event.Name.Str, optID); ok {
				r.log.Infof("Inserted event %d", id)
			} else {
				r.log.Warnf("Failed to insert event %d", id)
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	if optID != nil {
		r.data.Static.DisableOldAnnouncementEvents(r.ctx, r.version, *optID)
	}
	return nil
}

func (r *reader) readMusic(musicDir string, weDiff int64, optID *int64) error {
	jacketAssetsDir := filepath.Join(assetDir, "jacket")
	return walkDirs(musicDir, func(root string, dirs []string) error {
		for dir := range r.each(dirs) {
			p := filepath.Join(root, dir, "Music.xml")
			if !exists(p) {
				continue
			}
			music, err := parsePath(p, parseMusic)
			if err != nil {
				if caught(err, true) {
					r.log.Warnf("Failed to parse %s/Music.xml: %v", dir, err)
					continue
				}
				return err
			}
			if music.Name.ID == nil || music.Name.Str == nil {
				r.log.Warnf("%s/Music.xml does not contain a name", dir)
				continue
			}

			// jacket_file.path is a required str, so it is never None.
			jacketPath := withWebPSuffix(pyPathJoin(jacketAssetsDir, assetname.Hash(r.hmacKey, music.JacketFile)))
			r.copyImage(pyOSJoin(filepath.Join(root, dir), music.JacketFile), jacketPath, 0)
			jacketName := pathName(jacketPath)

			var genre *string
			if len(music.Genres) > 0 {
				genre = music.Genres[0].Str
			}

			for _, chart := range music.Fumens {
				if !chart.Enable {
					continue
				}
				if chart.Type.ID == nil {
					r.log.Warnf("%s/Music.xml is missing a chart ID", dir)
					continue
				}
				chartID := *chart.Type.ID
				var level float64
				var weTag *string
				if chartID == weDiff {
					if (music.StarDifType == nil && !music.StarDifTypeBlank) || music.WorldsEndTagName == nil || music.WorldsEndTagName.Str == nil {
						r.log.Warnf("%s/Music.xml has an enabled WORLD'S END chart, but starDifType/worldsEndTagName is null.", dir)
						continue
					}
					if music.StarDifTypeBlank {
						// float("") raised ValueError
						return errors.New("could not convert string to float: ''")
					}
					level = float64(*music.StarDifType)
					weTag = music.WorldsEndTagName.Str
				} else {
					// float(f"{level}.{levelDecimal}"); a blank value
					// formats as nothing ("11." and ".5" are valid).
					lv, dec := strconv.FormatInt(chart.Level, 10), strconv.FormatInt(chart.LevelDecim, 10)
					if chart.LevelBlank {
						lv = ""
					}
					if chart.LevelDecimBlank {
						dec = ""
					}
					s := lv + "." + dec
					level, err = strconv.ParseFloat(s, 64)
					if err != nil {
						return fmt.Errorf("could not convert string to float: '%s'", s)
					}
				}

				if _, ok := r.data.Static.PutMusic(r.ctx, r.version, *music.Name.ID, chartID, *music.Name.Str,
					music.ArtistName.Str, level, genre, &jacketName, weTag, optID); ok {
					r.log.Infof("Inserted music %d chart %d", *music.Name.ID, chartID)
				} else {
					r.log.Warnf("Failed to insert music %d chart %d", *music.Name.ID, chartID)
				}
			}
		}
		return nil
	})
}

func (r *reader) readCharges(chargeDir string, optID *int64) error {
	return walkDirs(chargeDir, func(root string, dirs []string) error {
		for dir := range r.each(dirs) {
			p := filepath.Join(root, dir, "ChargeItem.xml")
			if !exists(p) {
				continue
			}
			charge, err := parseString(p, parseChargeItem)
			if err != nil {
				return err
			}
			if charge.Name.ID == nil || charge.Name.Str == nil {
				r.log.Warnf("%s/ChargeItem.xml does not contain a name", dir)
				continue
			}
			id := *charge.Name.ID
			if r.refuseBlank("chuni_static_charge", charge.Blank) {
				r.log.Warnf("Failed to insert charge %d", id)
			} else if _, ok := r.data.Static.PutCharge(r.ctx, r.version, id, *charge.Name.Str, charge.ExpirationDays,
				charge.ConsumeType, charge.SellingAppeal, optID); ok {
				r.log.Infof("Inserted charge %d", id)
			} else {
				r.log.Warnf("Failed to insert charge %d", id)
			}
		}
		return nil
	})
}

func (r *reader) readAvatar(avatarDir string, optID *int64) error {
	avatarAssetsPath := filepath.Join(assetDir, "avatar")
	return walkDirs(avatarDir, func(root string, dirs []string) error {
		for dir := range r.each(dirs) {
			p := filepath.Join(root, dir, "AvatarAccessory.xml")
			if !exists(p) {
				continue
			}
			acc, err := parseString(p, parseAvatarAccessory)
			if err != nil {
				return err
			}
			if acc.Name.ID == nil || acc.Name.Str == nil {
				r.log.Warnf("%s/AvatarAccessory.xml is missing a name", dir)
				continue
			}
			id := *acc.Name.ID

			// Icon and texture are resized to 50% of their dimensions.
			iconPath := withWebPSuffix(pyPathJoin(avatarAssetsPath, assetname.Hash(r.hmacKey, acc.Image)))
			r.copyImage(pyOSJoin(filepath.Join(root, dir), acc.Image), iconPath, 0.5)
			texturePath := withWebPSuffix(pyPathJoin(avatarAssetsPath, assetname.Hash(r.hmacKey, acc.Texture)))
			r.copyImage(pyOSJoin(filepath.Join(root, dir), acc.Texture), texturePath, 0.5)

			if r.refuseBlank("chuni_static_avatar", acc.Blank) {
				r.log.Warnf("Failed to insert avatarAccessory %d", id)
			} else if _, ok := r.data.Static.PutAvatar(r.ctx, r.version, id, *acc.Name.Str, acc.Category,
				pathName(iconPath), pathName(texturePath), optID); ok {
				r.log.Infof("Inserted avatarAccessory %d", id)
			} else {
				r.log.Warnf("Failed to insert avatarAccessory %d", id)
			}
		}
		return nil
	})
}

// plateKind describes one of the nameplate-shaped folders.
type plateKind struct {
	cls, xmlName, assets, label string
	hasCue                      bool
	put                         func(r *reader, p *plateLikeData, image string, optID *int64)
}

var (
	nameplateKind = plateKind{"NamePlateData", "NamePlate.xml", "nameplate", "nameplate", false,
		func(r *reader, p *plateLikeData, image string, optID *int64) {
			r.data.Cozynet.PutNameplate(r.ctx, r.version, *p.Name.ID, *p.Name.Str, p.SortName, p.ExplainText, image, optID)
		}}
	systemVoiceKind = plateKind{"SystemVoiceData", "SystemVoice.xml", "system_voice_thumbnails", "system voice", true,
		func(r *reader, p *plateLikeData, image string, optID *int64) {
			r.data.Cozynet.PutSystemVoice(r.ctx, r.version, *p.Name.ID, *p.Name.Str, p.ExplainText, image, optID)
		}}
	mapIconKind = plateKind{"MapIconData", "MapIcon.xml", "map_icon", "map icon", false,
		func(r *reader, p *plateLikeData, image string, optID *int64) {
			r.data.Cozynet.PutMapIcon(r.ctx, r.version, *p.Name.ID, *p.Name.Str, p.SortName, p.ExplainText, image, optID)
		}}
)

func (r *reader) readNameplate(dir string, optID *int64) error {
	return r.readPlateLike(dir, nameplateKind, optID)
}

func (r *reader) readSystemVoice(dir string, optID *int64) error {
	return r.readPlateLike(dir, systemVoiceKind, optID)
}

func (r *reader) readMapIcon(dir string, optID *int64) error {
	return r.readPlateLike(dir, mapIconKind, optID)
}

// readPlateLike is read_nameplate / read_system_voice / read_map_icon.
func (r *reader) readPlateLike(baseDir string, k plateKind, optID *int64) error {
	if !isDir(baseDir) {
		return nil
	}
	assets := filepath.Join(assetDir, k.assets)
	for sub := range r.each(listDirs(baseDir)) {
		p := filepath.Join(baseDir, sub, k.xmlName)
		x, err := parsePath(p, func(n *xnode) (*plateLikeData, error) { return parsePlateLike(n, k.cls, k.hasCue) })
		if err != nil {
			if caught(err, false) {
				r.log.Warnf("Failed to parse %s/%s: %v", sub, k.xmlName, err)
				continue
			}
			return err
		}
		if x.Image == "" {
			r.log.Warnf("%s/%s does not contain an image path", sub, k.xmlName)
			continue
		}
		if x.Name.ID == nil || x.Name.Str == nil {
			r.log.Warnf("%s/%s does not contain a name", sub, k.xmlName)
			continue
		}
		imagePath := withWebPSuffix(pyPathJoin(assets, assetname.Hash(r.hmacKey, x.Image)))
		k.put(r, x, pathName(imagePath), optID)
		r.log.Infof("Inserted %s %d", k.label, *x.Name.ID)
		r.copyImage(pyOSJoin(filepath.Join(baseDir, sub), x.Image), imagePath, 0)
		r.log.Infof("Converted %s %d", k.label, *x.Name.ID)
	}
	return nil
}

func (r *reader) readTrophy(trophyDir string, optID *int64) error {
	if !isDir(trophyDir) {
		return nil
	}
	for trophy := range r.each(listDirs(trophyDir)) {
		t, err := parsePath(filepath.Join(trophyDir, trophy, "Trophy.xml"), parseTrophy)
		if err != nil {
			if caught(err, false) {
				r.log.Warnf("Failed to parse %s/Trophy.xml: %v", trophy, err)
				continue
			}
			return err
		}
		if t.Name.ID == nil || t.Name.Str == nil {
			r.log.Warnf("%s/Trophy.xml does not contain a name", trophy)
			continue
		}
		var imagePath *string
		if t.ImagePath != nil {
			base, _ := assetname.SplitExt(assetname.Hash(r.hmacKey, *t.ImagePath))
			s := base + ".webp"
			imagePath = &s
		}
		if !r.refuseBlank("cozynet_static_chuni_trophy", t.Blank) {
			r.data.Cozynet.PutTrophy(r.ctx, r.version, *t.Name.ID, *t.Name.Str, t.ExplainText, t.RareType, imagePath, optID)
		}
		r.log.Infof("Inserted trophy %d", *t.Name.ID)

		if imagePath == nil {
			continue
		}
		if file := assetDir + "/honorBackgrounds/" + *imagePath; !exists(file) {
			// Not wrapped in a try in Python: a missing or unreadable
			// image aborts the import.
			b, err := os.ReadFile(pyOSJoin(filepath.Join(trophyDir, trophy), *t.ImagePath))
			if err != nil {
				return err
			}
			img, err := decodeImage(b)
			if err != nil {
				return fmt.Errorf("trophy %d image: %w", *t.Name.ID, err)
			}
			w := img.Rect.Dx()
			if err := saveWebP(cropTop(img, w, w*72/608), file); err != nil {
				return fmt.Errorf("trophy %d image: %w", *t.Name.ID, err)
			}
			r.log.Infof("Converted trophy %d", *t.Name.ID)
		}
	}
	return nil
}

func (r *reader) readCharacter(charaDir string, optID *int64) error {
	if !isDir(charaDir) {
		return nil
	}
	assets := filepath.Join(assetDir, "characters")
	for character := range r.each(listDirs(charaDir)) {
		c, err := parsePath(filepath.Join(charaDir, character, "Chara.xml"), parseChara)
		if err != nil {
			if caught(err, false) {
				r.log.Warnf("Failed to parse %s/Chara.xml: %v", character, err)
				continue
			}
			return err
		}
		if c.Name.ID == nil || c.Name.Str == nil {
			r.log.Warnf("%s/Chara.xml does not contain a name", character)
			continue
		}
		if c.DefaultImages.ID == nil {
			r.log.Warnf("%s/Chara.xml does not contain a default image", character)
			continue
		}
		key := fmt.Sprintf("ddsImage%06d", *c.DefaultImages.ID)
		dds, ok := r.ddsImages[key]
		if !ok {
			r.log.Warnf("No ddsImage data found for ID %d", *c.DefaultImages.ID)
			continue
		}
		if dds.data.DDSFile1 == "" {
			r.log.Warnf("%s/DDSImage.xml does not contain a DDS file", key)
			continue
		}
		imagePath := withWebPSuffix(pyPathJoin(assets, assetname.Hash(r.hmacKey, dds.data.DDSFile1)))
		r.data.Cozynet.PutCharacter(r.ctx, r.version, *c.Name.ID, *c.Name.Str, c.SortName, c.RareType,
			c.Works.Str, c.IllustratorName.Str, pathName(imagePath), optID)
		r.log.Infof("Inserted character %d", *c.Name.ID)
		r.copyImage(pyPathJoin(filepath.Dir(dds.path), dds.data.DDSFile1), imagePath, 0)
		r.log.Infof("Converted character %d", *c.Name.ID)
	}
	return nil
}

func (r *reader) readTicket(ticketDir string, optID *int64) error {
	if !isDir(ticketDir) {
		return nil
	}
	assets := filepath.Join(assetDir, "ticket")
	for ticket := range r.each(listDirs(ticketDir)) {
		t, err := parsePath(filepath.Join(ticketDir, ticket, "Ticket.xml"), parseTicket)
		if err != nil {
			if caught(err, false) {
				r.log.Warnf("Failed to parse %s/Ticket.xml: %v", ticket, err)
				continue
			}
			return err
		}
		if t.Name.ID == nil || t.Name.Str == nil {
			r.log.Warnf("%s/Ticket.xml does not contain a name", ticket)
			continue
		}
		original := fmt.Sprintf("ticket%08d.webp", *t.Name.ID)
		imagePath := pyPathJoin(assets, assetname.Hash(r.hmacKey, original))
		r.data.Cozynet.PutTicket(r.ctx, r.version, *t.Name.ID, *t.Name.Str, t.Type, t.Target, t.StockMaxNum,
			t.ExplainText, pathName(imagePath), optID)
		r.log.Infof("Inserted ticket %d", *t.Name.ID)
		r.copyImage(filepath.Join(ticketDir, ticket, original), imagePath, 0)
		r.log.Infof("Converted ticket %d", *t.Name.ID)
	}
	return nil
}

func (r *reader) readSkill(skillDir string, optID *int64) error {
	if !isDir(skillDir) {
		return nil
	}
	for skill := range r.each(listDirs(skillDir)) {
		s, err := parsePath(filepath.Join(skillDir, skill, "Skill.xml"), parseSkill)
		if err != nil {
			if caught(err, false) {
				r.log.Warnf("Failed to parse %s/Skill.xml: %v", skill, err)
				continue
			}
			return err
		}
		if s.Name.ID == nil || s.Name.Str == nil {
			r.log.Warnf("%s/Skill.xml does not contain a name", skill)
			continue
		}
		if s.Category.ID == nil || s.Category.Str == nil {
			r.log.Warnf("%s/Skill.xml does not contain a category", skill)
			continue
		}
		if !r.refuseBlank("cozynet_static_chuni_skill", s.Blank) {
			r.data.Cozynet.PutSkill(r.ctx, r.version, *s.Name.ID, *s.Name.Str, s.SkillVersion,
				*s.Category.ID, *s.Category.Str, optID)
		}
		r.log.Infof("Inserted skill %d", *s.Name.ID)
	}
	return nil
}

func (r *reader) readStages(stageDir string, optID *int64) error {
	if !isDir(stageDir) {
		return nil
	}
	assets := filepath.Join(assetDir, "stage")
	for stage := range r.each(listDirs(stageDir)) {
		s, err := parsePath(filepath.Join(stageDir, stage, "Stage.xml"), parseStage)
		if err != nil {
			if caught(err, false) {
				r.log.Warnf("Failed to parse %s/Stage.xml: %v", stage, err)
				continue
			}
			return err
		}
		if s.Name.ID == nil || s.Name.Str == nil {
			r.log.Warnf("%s/Stage.xml does not contain a name", stage)
			continue
		}
		var imageName *string
		if s.Image != "" {
			imagePath := withWebPSuffix(pyPathJoin(assets, assetname.Hash(r.hmacKey, s.Image)))
			r.copyImage(pyOSJoin(filepath.Join(stageDir, stage), s.Image), imagePath, 0)
			r.log.Infof("Converted stage %d", *s.Name.ID)
			n := pathName(imagePath)
			imageName = &n
		}
		r.data.Cozynet.PutStage(r.ctx, r.version, *s.Name.ID, *s.Name.Str, imageName, optID)
		r.log.Infof("Inserted stage %d", *s.Name.ID)
	}
	return nil
}

// copyImage is copy_image: convert src to WebP at dst (whose suffix is
// forced to .webp), resized when resizePercent is not 0, unless src is not
// a file or dst already exists. Failures are logged, not returned.
func (r *reader) copyImage(src, dst string, resizePercent float64) {
	dst = withWebPSuffix(dst)
	if !isFile(src) || exists(dst) {
		return
	}
	if err := convertImage(src, dst, resizePercent); err != nil {
		r.log.Warnf("Failed to convert %s to WEBP: %v", pathName(src), err)
	}
}

// readOptInfo is read_opt_info: the option row for this folder (created
// from data.conf when missing), nil when there is no usable data.conf.
func (r *reader) readOptInfo(optDir string) (*int64, error) {
	confFile := filepath.Join(optDir, "data.conf")
	if !exists(confFile) {
		r.log.Warnf("%s does not contain data.conf, option info will not be read", optDir)
		return nil, nil
	}
	conf, err := readINI(confFile)
	if err != nil {
		return nil, err
	}
	var vers [3]int64
	for i, opt := range []string{"VerMajor", "VerMinor", "VerRelease"} {
		v, err := conf.getInt("Version", opt)
		if err != nil {
			var noOpt *noOptionError
			if errors.As(err, &noOpt) {
				r.log.Errorf("Could not read version information from %s, option info will not be read: %v", confFile, err)
				return nil, nil
			}
			return nil, err
		}
		vers[i] = v
	}

	optName := filepath.Base(filepath.Clean(optDir))
	var optID int64
	if row := r.data.Static.GetOptByVersionFolder(r.ctx, r.version, optName); row != nil {
		optID = row.Int("id")
	} else {
		id, ok := r.data.Static.PutOpt(r.ctx, r.version, optName, vers[2])
		if !ok {
			return nil, nil
		}
		optID = id
	}
	r.log.Infof("option folder %s (database ID %d) contains v%d.%d.%d", optName, optID, vers[0], vers[1], vers[2])
	return &optID, nil
}
