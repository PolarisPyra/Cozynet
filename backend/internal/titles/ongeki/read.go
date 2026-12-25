package ongeki

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"image"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/PolarisPyra/Cozynet/backend/internal/assetname"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
	"github.com/PolarisPyra/Cozynet/backend/internal/unity"
)

// This file is read.py (OngekiReader). The XML files are parsed the way
// xsdata's XmlParser(fail_on_unknown_properties=False) bound them to the
// read.py dataclasses: the root element name is not checked, unknown
// elements are ignored, the first of repeated single elements wins, a
// missing or empty int/bool/enum element keeps the field default, and an
// int or enum that does not convert keeps the raw string (xsdata only
// warned); the code that then used such a value raised, which aborts the
// import here.

func init() {
	title.RegisterReader([]string{GameCode}, ReadData)
}

// ImgDir is the directory read() creates for extracted images, relative
// to the working directory like titles/ongeki/img.
const ImgDir = "titles/ongeki/img"

// xnode is one parsed XML element.
type xnode struct {
	name     string
	attrs    []xml.Attr
	children []*xnode
	text     strings.Builder
}

func parseXML(b []byte) (*xnode, error) {
	if !utf8.Valid(b) {
		return nil, errors.New("'utf-8' codec can't decode the file")
	}
	dec := xml.NewDecoder(bytes.NewReader(b))
	dec.CharsetReader = func(label string, input io.Reader) (io.Reader, error) {
		// the file was already decoded as UTF-8 by open(encoding="utf-8")
		return input, nil
	}
	var stack []*xnode
	var root *xnode
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
		switch t := tok.(type) {
		case xml.StartElement:
			n := &xnode{name: t.Name.Local, attrs: t.Attr}
			if len(stack) > 0 {
				p := stack[len(stack)-1]
				p.children = append(p.children, n)
			} else if root == nil {
				root = n
			}
			stack = append(stack, n)
		case xml.EndElement:
			stack = stack[:len(stack)-1]
		case xml.CharData:
			if len(stack) > 0 {
				stack[len(stack)-1].text.Write(t)
			}
		}
	}
	if root == nil {
		return nil, errors.New("no element found")
	}
	return root, nil
}

// child is the first child element with that name (nil when absent).
func (n *xnode) child(name string) *xnode {
	if n == nil {
		return nil
	}
	for _, c := range n.children {
		if c.name == name {
			return c
		}
	}
	return nil
}

func (n *xnode) all(name string) []*xnode {
	var out []*xnode
	if n == nil {
		return out
	}
	for _, c := range n.children {
		if c.name == name {
			out = append(out, c)
		}
	}
	return out
}

// primitive is the text of a primitive field; child elements inside one
// raised XmlContextError.
func (n *xnode) primitive() (string, error) {
	if len(n.children) > 0 {
		return "", fmt.Errorf("Primitive node doesn't support child nodes! (<%s>)", n.name)
	}
	return n.text.String(), nil
}

// xint is an int field: Valid is false when the text did not convert and
// Raw then holds the string xsdata kept.
type xint struct {
	V     int64
	Raw   string
	Valid bool
}

func (x xint) String() string {
	if x.Valid {
		return strconv.FormatInt(x.V, 10)
	}
	return x.Raw
}

// need is a use of the value as an int that Python would have failed on.
func (x xint) need(what string) (int64, error) {
	if !x.Valid {
		return 0, fmt.Errorf("%s: %q is not a valid int", what, x.Raw)
	}
	return x.V, nil
}

func (n *xnode) xInt(name string, def int64) (xint, error) {
	c := n.child(name)
	if c == nil {
		return xint{V: def, Valid: true}, nil
	}
	s, err := c.primitive()
	if err != nil {
		return xint{}, err
	}
	if s == "" {
		return xint{V: def, Valid: true}, nil
	}
	v, ok := pyParseInt(s)
	if !ok {
		return xint{Raw: s}, nil
	}
	return xint{V: v, Valid: true}, nil
}

// pyParseInt is int(s) for a str: surrounding whitespace, a sign, Unicode
// decimal digits and single underscores between digits are accepted.
func pyParseInt(s string) (int64, bool) {
	s = strings.TrimSpace(s)
	neg := false
	if s != "" && (s[0] == '+' || s[0] == '-') {
		neg = s[0] == '-'
		s = s[1:]
	}
	if s == "" {
		return 0, false
	}
	var digits []byte
	prevDigit := false
	for _, r := range s {
		if r == '_' {
			if !prevDigit {
				return 0, false
			}
			prevDigit = false
			continue
		}
		if !unicode.Is(unicode.Nd, r) {
			return 0, false
		}
		start := r
		for unicode.Is(unicode.Nd, start-1) {
			start--
		}
		digits = append(digits, byte('0'+(r-start)%10))
		prevDigit = true
	}
	if !prevDigit {
		return 0, false
	}
	v, err := strconv.ParseInt(string(digits), 10, 64)
	if err != nil {
		return 0, false
	}
	if neg {
		v = -v
	}
	return v, true
}

// xStr is a str field: absent gives def (nil = None), empty gives "".
func (n *xnode) xStr(name string, def *string) (*string, error) {
	c := n.child(name)
	if c == nil {
		return def, nil
	}
	s, err := c.primitive()
	if err != nil {
		return nil, err
	}
	return &s, nil
}

func (n *xnode) xStrDef(name string) (string, error) {
	empty := ""
	s, err := n.xStr(name, &empty)
	if err != nil {
		return "", err
	}
	return *s, nil
}

// xBool is a bool field's truthiness: "true"/"1" and "false"/"0" convert,
// any other non-empty text stays a (truthy) string.
func (n *xnode) xBool(name string) (bool, error) {
	c := n.child(name)
	if c == nil {
		return false, nil
	}
	s, err := c.primitive()
	if err != nil {
		return false, err
	}
	switch s {
	case "", "false", "0":
		return false, nil
	}
	return true, nil
}

// xEnum is an Enum field's value: def when absent or empty; a value that
// is not one of the enum's makes ".value" raise AttributeError later.
func (n *xnode) xEnum(name, def string, values []string) (string, error) {
	c := n.child(name)
	if c == nil {
		return def, nil
	}
	s, err := c.primitive()
	if err != nil {
		return "", err
	}
	if s == "" {
		return def, nil
	}
	for _, v := range values {
		if v == s {
			return s, nil
		}
	}
	return "", fmt.Errorf("'str' object has no attribute 'value' (%s %q is not a valid enum value)", name, s)
}

// stringID is the StringID dataclass.
type stringID struct {
	ID  xint
	Str string
}

func (n *xnode) xStringID(name string) (stringID, error) {
	c := n.child(name)
	if c == nil {
		return stringID{ID: xint{V: -1, Valid: true}}, nil
	}
	id, err := c.xInt("id", -1)
	if err != nil {
		return stringID{}, err
	}
	s, err := c.xStrDef("str")
	if err != nil {
		return stringID{}, err
	}
	return stringID{ID: id, Str: s}, nil
}

var (
	eventTypeValues = []string{"None", "Announcement", "Movie", "AddMyList", "UnlockChapter", "JewelEvent",
		"RankingEvent", "AcceptRankingEvent", "UnlockMusic", "UnlockCard", "UnlockTrophy", "UnlockNamePlate",
		"UnlockLimitBreakItem", "MissionEvent", "DailyBonus", "UnlockBossLockEarly", "UnlockPurchaseItem",
		"TechChallengeEvent", "AcceptTechChallengeEvent", "SilverJewelEvent", "MapEvent"}
	cardAttributeValues = []string{"Fire", "Aqua", "Leaf", "Max"}
	cardRarityValues    = []string{"N", "R", "SR", "SSR", "SRPlus", "Max"}
	itemTypeValues      = []string{"None", "Card", "NamePlate", "Trophy", "LimitBreakItem", "AlmightyJewel",
		"Money", "Music", "ProfileVoice", "Present", "ChapterJewel", "GachaTicket", "KaikaItem", "ExpUpItem",
		"IntimateUpItem", "BookItem", "SystemVoice", "Costume", "Medal", "Attachment", "UnlockItem", "Sizuku", "Max"}
)

// cardVersionIDs is read_card's version_ids.
var cardVersionIDs = map[int64]int64{
	1000: VerOngeki,
	1005: VerOngekiPlus,
	1010: VerOngekiSummer,
	1015: VerOngekiSummerPlus,
	1020: VerOngekiRed,
	1025: VerOngekiRedPlus,
	1030: VerOngekiBright,
	1035: VerOngekiBrightMemory,
	1045: VerOngekiBrightMemory,
	1050: VerOngekiRefresh,
	1060: VerOngekiRefreshAct2,
}

// Reader is OngekiReader.
type Reader struct {
	Data    *Data
	HmacKey string // cdn.asset_hmac_key
	Log     *logging.Logger
	Version int64
	BinDir  string // "" = None
	OptDir  string // "" = None
	ctx     context.Context
	bar     *progress.Bar
	cards   map[int64]int64             // the first version with a card, nil until needed
	paths   map[string]map[int64]string // pictures by asset type and id
}

// ReadData is the registered importer: OngekiReader(...).read().
func ReadData(ctx context.Context, env *title.Env, log *logging.Logger, args title.ReaderArgs) error {
	r, err := NewReader(ctx, NewData(env.Data), env.Core.Cdn.AssetHmacKey(), log, args)
	if err != nil {
		return err
	}
	return r.Read()
}

// NewReader is OngekiReader.__init__. An unknown version was logged and
// exit(1)ed; it is an error here.
func NewReader(ctx context.Context, data *Data, hmacKey string, log *logging.Logger, args title.ReaderArgs) (*Reader, error) {
	r := &Reader{Data: data, HmacKey: hmacKey, Log: log, Version: int64(args.Version), BinDir: args.BinDir, OptDir: args.OptDir, ctx: ctx, bar: progress.From(ctx),
		paths: map[string]map[int64]string{}}
	// game_ver_to_string indexed a tuple: negative versions count from the end
	idx := args.Version
	if idx < 0 {
		idx += len(VersionNames)
	}
	if idx < 0 || idx >= len(VersionNames) {
		log.Errorf("Invalid ongeki version %d", args.Version)
		return nil, fmt.Errorf("invalid ongeki version %d", args.Version)
	}
	log.Infof("Start importer for %s", VersionNames[idx])
	return r, nil
}

// pyExists is os.path.exists.
func pyExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// walkDirs calls fn(root, dir) for every directory below base, top-down
// like os.walk (a missing base yields nothing).
func walkDirs(base string, fn func(root, dir string) error) error {
	var walk func(root string) error
	walk = func(root string) error {
		entries, err := os.ReadDir(root)
		if err != nil {
			return nil
		}
		var dirs []string
		for _, e := range entries {
			isDir := e.IsDir()
			if !isDir && e.Type()&os.ModeSymlink != 0 {
				if st, err := os.Stat(filepath.Join(root, e.Name())); err == nil && st.IsDir() {
					isDir = true
				}
			}
			if isDir {
				dirs = append(dirs, e.Name())
			}
		}
		sort.Strings(dirs)
		for _, d := range dirs {
			if err := fn(root, d); err != nil {
				return err
			}
		}
		for _, d := range dirs {
			// os.walk does not follow symlinked directories
			if fi, err := os.Lstat(filepath.Join(root, d)); err == nil && fi.Mode()&os.ModeSymlink != 0 {
				continue
			}
			if err := walk(root + "/" + d); err != nil {
				return err
			}
		}
		return nil
	}
	return walk(base)
}

func readXMLFile(p string) (*xnode, error) {
	b, err := os.ReadFile(p)
	if err != nil {
		return nil, err
	}
	n, err := parseXML(b)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", p, err)
	}
	return n, nil
}

// Read is read().
func (r *Reader) Read() error {
	for _, d := range []string{"card", "jacket", "userplate", kindLogo, kindBadge} {
		if err := os.MkdirAll(ImgDir+"/"+d, 0o755); err != nil {
			return err
		}
	}

	var dataDirs []string
	if r.BinDir != "" {
		dataDirs = append(dataDirs, title.GetDataDirectories(r.BinDir)...)
	}
	if r.OptDir != "" {
		dataDirs = append(dataDirs, title.GetDataDirectories(r.OptDir)...)
	}

	// terrible hack that's basically
	// - traverse up bin_dir until it hits mu3_Data
	// - traverse down to get the root assets dir, since it's not in A000
	var gameData, gameAssets string
	if r.BinDir != "" {
		dir, err := streamingAssetsRoot(r.BinDir)
		if err != nil {
			return err
		}
		gameData = dir
		gameAssets = filepath.Join(dir, "StreamingAssets", "assets")
	}

	total := len(assetBundles(gameAssets))
	if gameData != "" {
		total += len(interfaceSprites)
	}
	for _, dir := range dataDirs {
		for _, sub := range []string{"event", "music", "card", "reward", "nameplate"} {
			_ = walkDirs(dir+"/"+sub, func(string, string) error {
				total++
				return nil
			})
		}
		total += len(assetBundles(dir + "/assets"))
	}
	r.bar.SetTotal(total)

	for _, dir := range dataDirs {
		err := r.inTx(func() error {
			optID := r.ReadOptInfo(dir)
			steps := []func() error{
				func() error { return r.ReadEvents(dir+"/event", optID) },
				func() error { return r.ReadMusic(dir+"/music", optID) },
				func() error { return r.ReadCard(dir+"/card", optID) },
				func() error { return r.ReadReward(dir+"/reward", optID) },
				func() error { return r.ReadNameplates(dir+"/nameplate", optID) },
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
		if err := r.ExtractAssets(dir + "/assets"); err != nil {
			return err
		}
	}

	if gameAssets != "" {
		if err := r.ExtractAssets(gameAssets); err != nil {
			return err
		}
	}
	return r.inTx(func() error {
		if gameData != "" {
			r.ReadInterface(gameData)
		}
		return r.savePaths()
	})
}

func (r *Reader) inTx(fn func() error) error {
	if r.Data == nil || r.Data.DB == nil {
		return fn()
	}
	return r.Data.DB.InTx(r.ctx, func(txCtx context.Context) error {
		prev := r.ctx
		r.ctx = txCtx
		defer func() { r.ctx = prev }()
		return fn()
	})
}

// walk is walkDirs that moves the progress bar on.
func (r *Reader) walk(base string, fn func(root, dir string) error) error {
	return walkDirs(base, func(root, dir string) error {
		defer r.bar.Add(1)
		return fn(root, dir)
	})
}

// streamingAssetsRoot finds the mu3_Data directory for a bin_dir.
func streamingAssetsRoot(binDir string) (string, error) {
	dir := binDir
	if !strings.Contains(strings.ToLower(dir), "mu3_data") {
		// we're given a parent folder of mu3_Data
		found := ""
		_ = filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
			if err != nil || !d.IsDir() || found != "" {
				if found != "" {
					return filepath.SkipAll
				}
				return nil
			}
			entries, _ := os.ReadDir(p)
			for _, e := range entries {
				if e.IsDir() && strings.ToLower(e.Name()) == "mu3_data" {
					found = filepath.Join(p, e.Name())
					return filepath.SkipAll
				}
			}
			return nil
		})
		if found != "" {
			dir = found
		}
		return dir, nil
	}
	// we're given a child folder of mu3_Data
	for strings.ToLower(filepath.Base(filepath.Clean(dir))) != "mu3_data" {
		parent := filepath.Dir(dir)
		if parent == dir {
			// Python looped forever here (dirname of the root is the root)
			return "", fmt.Errorf("%s contains mu3_data but no mu3_Data directory component", binDir)
		}
		dir = parent
	}
	return dir, nil
}

// ReadCard is read_card.
func (r *Reader) ReadCard(baseDir string, optID any) error {
	r.Log.Infof("Reading cards from %s...", baseDir)
	return r.walk(baseDir, func(root, dir string) error {
		p := root + "/" + dir + "/Card.xml"
		if !pyExists(p) {
			return nil
		}
		n, err := readXMLFile(p)
		if err != nil {
			return err
		}
		name, err := n.xStringID("Name")
		if err != nil {
			return err
		}
		versionID, err := n.xStringID("VersionID")
		if err != nil {
			return err
		}
		vid, err := versionID.ID.need("VersionID")
		if err != nil {
			return fmt.Errorf("%s: KeyError: %w", p, err)
		}
		version, ok := cardVersionIDs[vid]
		if !ok {
			return fmt.Errorf("%s: KeyError: %d", p, vid)
		}
		cardID, err := name.ID.need("card id")
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}

		// skip already existing cards
		if r.cards == nil {
			if r.cards, err = r.Data.Static.CardVersions(r.ctx); err != nil {
				return err
			}
		}
		if first, ok := r.cards[cardID]; ok && first <= version {
			r.Log.Infof("Card %d already added, skipping", cardID)
			db.Count(r.ctx, 0, 0, 1)
			return nil
		}

		rarityName, err := n.xEnum("Rarity", "N", cardRarityValues)
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		rarity, ok := RarityTypes[rarityName]
		if !ok {
			return fmt.Errorf("%s: KeyError: '%s'", p, rarityName)
		}
		attribute, err := n.xEnum("Attribute", "Fire", cardAttributeValues)
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		chara, err := n.xStringID("CharaID")
		if err != nil {
			return err
		}
		nick, err := n.xStrDef("NickName")
		if err != nil {
			return err
		}
		school, err := n.xStringID("School")
		if err != nil {
			return err
		}
		gakunen, err := n.xStringID("Gakunen")
		if err != nil {
			return err
		}
		var levels []string
		for _, v := range n.child("LevelParam").all("int") {
			s, err := v.primitive()
			if err != nil {
				return err
			}
			if s == "" {
				// an empty list item has no default to fall back to
				levels = append(levels, "None")
				continue
			}
			if i, ok := pyParseInt(s); ok {
				levels = append(levels, strconv.FormatInt(i, 10))
			} else {
				levels = append(levels, s)
			}
		}
		skill, err := n.xStringID("SkillID")
		if err != nil {
			return err
		}
		choKaika, err := n.xStringID("ChoKaikaSkillID")
		if err != nil {
			return err
		}
		cardNumber, err := n.xStrDef("CardNumberString")
		if err != nil {
			return err
		}
		charaID, err := chara.ID.need("CharaID")
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		skillID, err := skill.ID.need("SkillID")
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		choKaikaID, err := choKaika.ID.need("ChoKaikaSkillID")
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}

		_, ok = r.Data.Static.PutCard(r.ctx, version, cardID, optID, jsonx.O(
			"name", name.Str,
			"charaId", charaID,
			"nickName", nick,
			"school", school.Str,
			"attribute", attribute,
			"gakunen", gakunen.Str,
			"rarity", rarity,
			"levelParam", strings.Join(levels, ","),
			"skillId", skillID,
			"choKaikaSkillId", choKaikaID,
			"cardNumber", cardNumber,
			"imagePath", nil,
		))
		if !ok {
			return nil
		}
		r.cards[cardID] = version
		r.Log.Infof("Added card %d", cardID)
		return nil
	})
}

// xsiType is the local part of an element's xsi:type attribute.
func (n *xnode) xsiType() string {
	for _, a := range n.attrs {
		if a.Name.Local == "type" && a.Name.Space == "http://www.w3.org/2001/XMLSchema-instance" {
			v := a.Value
			if i := strings.LastIndexByte(v, ':'); i >= 0 {
				v = v[i+1:]
			}
			return v
		}
	}
	return ""
}

// ReadEvents is read_events.
func (r *Reader) ReadEvents(baseDir string, optID any) error {
	r.Log.Infof("Reading events from %s...", baseDir)
	return r.walk(baseDir, func(root, dir string) error {
		p := root + "/" + dir + "/Event.xml"
		if !pyExists(p) {
			return nil
		}
		n, err := readXMLFile(p)
		if err != nil {
			return err
		}
		nameID, err := n.xStringID("Name")
		if err != nil {
			return err
		}
		eventType, err := n.xEnum("EventType", "None", eventTypeValues)
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		name := nameID.Str
		// <Event xsi:type="EventMissionEvent"> binds EventMissionEvent
		if ev := n.child("Event"); ev != nil && ev.xsiType() == "EventMissionEvent" {
			mission, err := ev.xStringID("MissionName")
			if err != nil {
				return err
			}
			name = mission.Str
		}
		id, err := nameID.ID.need("event id")
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		evt, ok := EvtTypes[eventType]
		if !ok {
			return fmt.Errorf("%s: KeyError: '%s'", p, eventType)
		}
		r.Data.Static.PutEvent(r.ctx, r.Version, id, evt, name, optID, false)
		r.Log.Infof("Added event %d", id)
		return nil
	})
}

// chartNoteCount scans a chart file for its T_TOTAL line (lines end in
// \r\n only, like open(newline="\r\n")).
func chartNoteCount(p string) (any, error) {
	b, err := os.ReadFile(p)
	if err != nil {
		return nil, err
	}
	for len(b) > 0 {
		var line []byte
		if i := bytes.Index(b, []byte("\r\n")); i >= 0 {
			line, b = b[:i+2], b[i+2:]
		} else {
			line, b = b, nil
		}
		if !utf8.Valid(line) {
			return nil, fmt.Errorf("%s: 'utf-8' codec can't decode the file", p)
		}
		parts := strings.Split(string(line), "\t")
		if parts[0] == "T_TOTAL" {
			if len(parts) < 2 {
				return nil, fmt.Errorf("%s: IndexError: list index out of range", p)
			}
			n, ok := pyParseInt(parts[1])
			if !ok {
				return nil, fmt.Errorf("%s: invalid literal for int() with base 10: %q", p, parts[1])
			}
			return n, nil
		}
	}
	return nil, nil
}

// ReadMusic is read_music.
func (r *Reader) ReadMusic(baseDir string, optID any) error {
	r.Log.Infof("Reading music from %s...", baseDir)
	return r.walk(baseDir, func(root, dir string) error {
		p := root + "/" + dir + "/Music.xml"
		if !pyExists(p) {
			return nil
		}
		n, err := readXMLFile(p)
		if err != nil {
			return err
		}
		name, err := n.xStringID("Name")
		if err != nil {
			return err
		}
		artist, err := n.xStringID("ArtistName")
		if err != nil {
			return err
		}
		genre, err := n.xStringID("Genre")
		if err != nil {
			return err
		}
		dataName, err := n.xStrDef("dataName")
		if err != nil {
			return err
		}
		isLunatic, err := n.xBool("IsLunatic")
		if err != nil {
			return err
		}
		for idx, chart := range n.child("FumenData").all("FumenData") {
			chartPath := ""
			if f := chart.child("FumenFile"); f != nil {
				if chartPath, err = f.xStrDef("path"); err != nil {
					return err
				}
			}
			full := root + "/" + dir + "/" + chartPath
			if chartPath == "" || !pyExists(full) {
				continue
			}
			notecount, err := chartNoteCount(full)
			if err != nil {
				return err
			}
			if notecount == nil {
				r.Log.Warnf("%s/%s: invalid chart file: cannot find notecount", dir, chartPath)
			}
			if idx == 4 && !isLunatic {
				r.Log.Warnf("%s: Found filled-in LUNATIC difficulty, but IsLunatic is false?", dataName)
			}
			chartID := int64(idx)
			if idx == 4 {
				chartID = 10 // LUNATIC/Re:MASTER
			}
			ip, err := chart.xInt("FumenConstIntegerPart", 0)
			if err != nil {
				return err
			}
			fp, err := chart.xInt("FumenConstFractionalPart", 0)
			if err != nil {
				return err
			}
			ipv, err := ip.need("FumenConstIntegerPart")
			if err != nil {
				return fmt.Errorf("%s: %w", p, err)
			}
			fpv, err := fp.need("FumenConstFractionalPart")
			if err != nil {
				return fmt.Errorf("%s: %w", p, err)
			}
			level := float64(ipv*100+fpv) / 100
			songID, err := name.ID.need("song id")
			if err != nil {
				return fmt.Errorf("%s: %w", p, err)
			}
			r.Data.Static.PutChart(r.ctx, r.Version, songID, chartID, name.Str, artist.Str, genre.Str, level, notecount, optID)
			r.Log.Infof("Added song %d chart %d", songID, chartID)
		}
		return nil
	})
}

// ReadReward is read_reward.
func (r *Reader) ReadReward(baseDir string, optID any) error {
	r.Log.Infof("Reading rewards from %s...", baseDir)
	return r.walk(baseDir, func(root, dir string) error {
		p := root + "/" + dir + "/Reward.xml"
		if !pyExists(p) {
			return nil
		}
		n, err := readXMLFile(p)
		if err != nil {
			return err
		}
		name, err := n.xStringID("Name")
		if err != nil {
			return err
		}
		itemType, err := n.xEnum("ItemType", "None", itemTypeValues)
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		itemKind, ok := RewardTypes[itemType]
		if !ok {
			return fmt.Errorf("%s: KeyError: '%s'", p, itemType)
		}
		// RewardItem.item_name defaulted to the StringID class itself, whose
		// id class attribute is -1 too.
		itemName := stringID{ID: xint{V: -1, Valid: true}}
		if ri := n.child("RewardItem"); ri != nil {
			if itemName, err = ri.xStringID("ItemName"); err != nil {
				return err
			}
		}
		rewardID, err := name.ID.need("reward id")
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		itemID, err := itemName.ID.need("item id")
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		r.Data.Static.PutReward(r.ctx, r.Version, rewardID, name.Str, itemKind, itemID, optID)
		r.Log.Infof("Added reward %d", rewardID)
		return nil
	})
}

// ReadNameplates is read_nameplates.
func (r *Reader) ReadNameplates(baseDir string, optID any) error {
	r.Log.Infof("Reading nameplates from %s...", baseDir)
	return r.walk(baseDir, func(root, dir string) error {
		p := root + "/" + dir + "/NamePlate.xml"
		if !pyExists(p) {
			return nil
		}
		n, err := readXMLFile(p)
		if err != nil {
			return err
		}
		name, err := n.xStringID("Name")
		if err != nil {
			return err
		}
		desc, err := n.xStr("Description", nil)
		if err != nil {
			return err
		}
		id, err := name.ID.need("nameplate id")
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		var description any
		if desc != nil {
			description = *desc
		}
		r.Data.Cozynet.PutNameplate(r.ctx, r.Version, optID, id, name.Str, description, nil)
		r.Log.Infof("Added nameplate %d", id)
		return nil
	})
}

var (
	assetSkipPrefixes = []string{"ui_card_chara", "ui_card_icon", "ui_userplate_icon"}
	assetPrefixes     = []string{"ui_jacket", "ui_card", "ui_userplate"}
)

func hasAnyPrefix(s string, prefixes []string) bool {
	for _, p := range prefixes {
		if strings.HasPrefix(s, p) {
			return true
		}
	}
	return false
}

// assetBundles are the names of the bundles with pictures in dir.
func assetBundles(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range entries {
		f := e.Name()
		if hasAnyPrefix(f, assetPrefixes) && !hasAnyPrefix(f, assetSkipPrefixes) && !strings.HasSuffix(f, "_s") {
			out = append(out, f)
		}
	}
	return out
}

// ExtractAssets is extract_assets: the Texture2D images of every
// ui_jacket/ui_card/ui_userplate Unity asset bundle are saved as
// titles/ongeki/img/{type}/{name}.webp, for savePaths to record. Images that
// are already there are not made again.
// Bundles are read in name order (Python used os.listdir order). The WebP
// files are lossless (Pillow wrote lossy quality 85). Python stopped the
// import on a file it could not read, a broken texture or a name without an
// id; this logs a warning and goes on.
func (r *Reader) ExtractAssets(assetsDir string) error {
	if !pyExists(assetsDir) {
		return nil
	}
	r.Log.Infof("Reading assets from %s", assetsDir)
	pictures := imgcodec.NewQueue()
	defer pictures.Wait()
	for _, f := range assetBundles(assetsDir) {
		env, err := unity.LoadFile(filepath.Join(assetsDir, f))
		if err != nil {
			r.Log.Warnf("Could not load Unity file %s: %v", filepath.Join(assetsDir, f), err)
			r.bar.Add(1)
			continue
		}
		for _, o := range env.Objects() {
			if o.ClassID == unity.ClassTexture2D {
				r.extractTexture(o, pictures)
			}
		}
		r.bar.Add(1)
	}
	return nil
}

// savePaths records the pictures ExtractAssets has seen in the static tables.
func (r *Reader) savePaths() error {
	if err := r.Data.Static.SetJacketPaths(r.ctx, r.Version, r.paths["jacket"]); err != nil {
		return err
	}
	if err := r.Data.DB.SetPaths(r.ctx, "ongeki_static_cards", "cardId", "imagePath", r.paths["card"]); err != nil {
		return err
	}
	return r.Data.DB.SetPaths(r.ctx, "cozynet_static_ongeki_nameplates", "nameplateId", "imagePath", r.paths["userplate"])
}

// extractTexture is the body of extract_assets' Texture2D loop.
func (r *Reader) extractTexture(o *unity.Object, pictures *imgcodec.Queue) {
	t, err := o.Read()
	if err != nil {
		r.Log.Warnf("Could not read texture %d in %s: %v", o.PathID, o.File.Name, err)
		return
	}
	mName, _ := t["m_Name"].(string)
	lower := strings.ToLower(mName)
	if !hasAnyPrefix(lower, assetPrefixes) || strings.HasSuffix(lower, "_s") {
		return
	}
	parts := strings.SplitN(lower, "_", 3)
	if len(parts) != 3 {
		r.Log.Warnf("Invalid asset name %s", mName)
		return
	}
	assetType := parts[1]
	id, ok := pyParseInt(parts[2])
	if !ok {
		r.Log.Warnf("Invalid asset ID found for %s: %s", mName, parts[2])
		return
	}
	filename := assetname.Hash(r.HmacKey, mName+".webp")
	pictures.Add(ImgDir+"/"+assetType+"/"+filename, func() (*image.NRGBA, error) {
		img, err := unity.TextureImage(o)
		if err == nil && assetType == "userplate" {
			img = unpackUserPlate(img)
		}
		return img, err
	},
		func(saved bool, err error) {
			if err != nil {
				r.Log.Warnf("Could not extract %s: %v", mName, err)
				return
			}
			if saved {
				r.Log.Infof("Extracted %s", mName)
			}
			if r.paths[assetType] == nil {
				r.paths[assetType] = map[int64]string{}
			}
			r.paths[assetType][id] = filename
		})
}

// ReadOptInfo is read_opt_info: the database id of the option folder, or
// nil (None) when it has no readable DataConfig.xml.
func (r *Reader) ReadOptInfo(optDir string) any {
	dataConfigFile := filepath.Join(optDir, "DataConfig.xml")
	if !pyExists(dataConfigFile) {
		r.Log.Warnf("%s does not contain DataConfig.xml, option info will not be read", optDir)
		return nil
	}
	type ver struct{ major, minor, release xint }
	var v, cm ver
	err := func() error {
		n, err := readXMLFile(dataConfigFile)
		if err != nil {
			return err
		}
		for _, x := range []struct {
			name string
			dst  *ver
		}{{"version", &v}, {"cardMakerVersion", &cm}} {
			c := n.child(x.name)
			if c == nil {
				return fmt.Errorf("DataConfig.__init__() missing required argument: '%s'", x.name)
			}
			if x.dst.major, err = c.xInt("major", 0); err != nil {
				return err
			}
			if x.dst.minor, err = c.xInt("minor", 0); err != nil {
				return err
			}
			if x.dst.release, err = c.xInt("release", 0); err != nil {
				return err
			}
		}
		return nil
	}()
	if err != nil {
		r.Log.Errorf("%s could not be parsed, option info will not be read: %v", dataConfigFile, err)
		return nil
	}

	optName := filepath.Base(filepath.Clean(optDir))
	var optID int64
	if row := r.Data.Static.GetOptByVersionFolder(r.ctx, r.Version, optName); row == nil {
		seq, err1 := v.release.need("version.release")
		cmSeq, err2 := cm.release.need("cardMakerVersion.release")
		if err1 != nil || err2 != nil {
			// the insert of a str into an int column failed (logged, None)
			r.Log.Warnf("Failed to insert option! version=%d name=%s sequence=%s card_maker_sequence=%s", r.Version, optName, v.release, cm.release)
			return nil
		}
		id, ok := r.Data.Static.PutOpt(r.ctx, r.Version, optName, seq, cmSeq)
		if !ok {
			return nil
		}
		optID = id
	} else {
		optID = jsonx.ToInt(row.Get("id"))
	}

	r.Log.Infof("option folder %s (database ID %d) contains v%s.%s.%s (cm v%s.%s.%s)",
		optName, optID, v.major, v.minor, v.release, cm.major, cm.minor, cm.release)
	return optID
}
