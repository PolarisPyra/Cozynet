package mai2

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/xml"
	"errors"
	"fmt"
	"image"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"

	"github.com/PolarisPyra/Cozynet/backend/internal/assetname"
	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
	"github.com/PolarisPyra/Cozynet/backend/internal/unity"
)

// Read is Mai2Reader(...).read(): the static data importer.
func Read(ctx context.Context, env *title.Env, log *logging.Logger, args title.ReaderArgs) error {
	if log == nil {
		log = logging.Nop()
	}
	r := &reader{data: NewData(env.Data), hmacKey: env.Core.Cdn.AssetHmacKey(), log: log, version: args.Version, args: args,
		bar: progress.From(ctx), jackets: map[int64]string{}}

	verIdx := args.Version
	if verIdx < 0 {
		verIdx += len(VersionString)
	}
	if verIdx < 0 || verIdx >= len(VersionString) {
		log.Errorf("Invalid maimai DX version %d", args.Version)
		return fmt.Errorf("invalid maimai DX version %d", args.Version)
	}
	log.Infof("Start importer for %s", VersionString[verIdx])
	return r.read(ctx)
}

type reader struct {
	data    *Data
	hmacKey string // cdn.asset_hmac_key
	log     *logging.Logger
	version int
	args    title.ReaderArgs
	bar     *progress.Bar
	jackets map[int64]string // pictures by song
	disable []int64          // events
}

// optDir is an optional directory argument as Python formatted it into a
// path: None became "None".
func optDir(s string) string {
	if s == "" {
		return "None"
	}
	return s
}

func (r *reader) read(ctx context.Context) error {
	for _, d := range []string{"chara", "jacket", "plate", "frame", "icon"} {
		p := "titles/mai2/img/" + d
		if !exists(p) {
			if err := os.MkdirAll(p, 0o755); err != nil {
				return err
			}
		}
	}

	if r.version >= VerMaimaiDX {
		var dataDirs []string
		if r.args.BinDir != "" {
			dataDirs = append(dataDirs, title.GetDataDirectories(r.args.BinDir)...)
		}
		if r.args.OptDir != "" {
			dataDirs = append(dataDirs, title.GetDataDirectories(r.args.OptDir)...)
		}
		total := 0
		for _, dir := range dataDirs {
			for _, sub := range []string{"event", "information", "scoreRanking", "music", "ticket"} {
				_ = walkSubdirs(dir+"/"+sub, func(string) error {
					total++
					return nil
				})
			}
			total += countFiles(dir + "/AssetBundleImages")
		}
		r.bar.SetTotal(total)
		r.disable = slices.Clone(disabledEvents)
		for _, dir := range dataDirs {
			r.log.Infof("Read from %s", dir)
			err := r.data.DB.InTx(ctx, func(ctx context.Context) error {
				if err := r.getEvents(ctx, dir+"/event"); err != nil {
					return err
				}
				if err := r.disableEvents(dir+"/information", dir+"/scoreRanking"); err != nil {
					return err
				}
				if err := r.readMusic(ctx, dir+"/music"); err != nil {
					return err
				}
				return r.readTickets(ctx, dir+"/ticket")
			})
			if err != nil {
				return err
			}
			r.extractAssetBundleImages(dir + "/AssetBundleImages")
		}
		// At the end, as each takes one statement for all folders.
		return r.data.DB.InTx(ctx, func(ctx context.Context) error {
			if err := r.data.Static.DisableEvents(ctx, int64(r.version), r.disable); err != nil {
				return err
			}
			return r.data.Static.SetJackets(ctx, r.jackets)
		})
	}

	binDir := optDir(r.args.BinDir)
	if !exists(binDir + "/tables") {
		r.log.Errorf("tables directory not found in %s", binDir)
		return nil
	}
	var key []byte
	if r.version >= VerMaimaiMilk {
		if r.args.Extra == "" {
			r.log.Errorf("Milk - Finale requre an AES key via a hex string send as the --extra flag")
			return nil
		}
		k, err := fromHex(r.args.Extra)
		if err != nil {
			return err
		}
		key = k
	}
	dirs := []string{binDir}
	if r.args.OptDir != "" {
		dirs = append(dirs, r.args.OptDir)
	}
	for _, d := range dirs {
		evt, err := r.loadTableRaw(d+"/tables", "mmEvent.bin", key)
		if err != nil {
			return err
		}
		txt, err := r.loadTableRaw(d+"/tables", "mmtextout_jp.bin", key)
		if err != nil {
			return err
		}
		score, err := r.loadTableRaw(d+"/tables", "mmScore.bin", key)
		if err != nil {
			return err
		}
		if err := r.data.DB.InTx(ctx, func(ctx context.Context) error {
			return r.readOldEvents(ctx, evt)
		}); err != nil {
			return err
		}
		r.readOldMusic(score, txt)
	}
	return r.data.Static.DisableEvents(ctx, int64(r.version), r.disable)
}

func exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// walkSubdirs calls fn for every directory below base, the "for root, dirs,
// files in os.walk(base): for dir in dirs" loops (symlinked directories are
// listed but not descended into; a missing base yields nothing).
func walkSubdirs(base string, fn func(dir string) error) error {
	return filepath.WalkDir(base, func(p string, d fs.DirEntry, err error) error {
		if err != nil || p == base {
			return nil
		}
		isDir := d.IsDir()
		if !isDir && d.Type()&fs.ModeSymlink != 0 {
			if st, err := os.Stat(p); err == nil && st.IsDir() {
				isDir = true
			}
		}
		if !isDir {
			return nil
		}
		return fn(p)
	})
}

// walk is walkSubdirs that moves the progress bar on.
func (r *reader) walk(base string, fn func(dir string) error) error {
	return walkSubdirs(base, func(dir string) error {
		defer r.bar.Add(1)
		return fn(dir)
	})
}

func countFiles(dir string) int {
	n := 0
	_ = filepath.WalkDir(dir, func(_ string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			n++
		}
		return nil
	})
	return n
}

// xnode is an xml.etree.ElementTree element: tag, text (the character data
// before the first child, nil for None) and children.
type xnode struct {
	tag      string
	text     *string
	children []*xnode
}

// parseXML is ET.fromstring(open(path, encoding="utf-8").read()).
func parseXML(path string) (*xnode, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	dec := xml.NewDecoder(bytes.NewReader(b))
	var stack []*xnode
	var root *xnode
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %w", path, err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			n := &xnode{tag: t.Name.Local}
			if t.Name.Space != "" {
				n.tag = "{" + t.Name.Space + "}" + t.Name.Local
			}
			if len(stack) > 0 {
				p := stack[len(stack)-1]
				p.children = append(p.children, n)
			} else if root == nil {
				root = n
			} else {
				return nil, fmt.Errorf("%s: junk after document element", path)
			}
			stack = append(stack, n)
		case xml.EndElement:
			stack = stack[:len(stack)-1]
		case xml.CharData:
			if len(stack) == 0 {
				continue
			}
			n := stack[len(stack)-1]
			if len(n.children) > 0 {
				continue
			}
			s := string(t)
			if n.text != nil {
				s = *n.text + s
			}
			n.text = &s
		}
	}
	if root == nil {
		return nil, fmt.Errorf("%s: no element found", path)
	}
	return root, nil
}

// find is Element.find(tag) chained: a missing element raised
// AttributeError on the next .find or .text.
func (n *xnode) find(path ...string) (*xnode, error) {
	cur := n
	for _, tag := range path {
		var next *xnode
		for _, c := range cur.children {
			if c.tag == tag {
				next = c
				break
			}
		}
		if next == nil {
			return nil, fmt.Errorf("AttributeError: 'NoneType' object has no attribute (element %s not found)", strings.Join(path, "/"))
		}
		cur = next
	}
	return cur, nil
}

func (n *xnode) findAll(tag string) []*xnode {
	var out []*xnode
	for _, c := range n.children {
		if c.tag == tag {
			out = append(out, c)
		}
	}
	return out
}

// text is find(path...).text (nil = None).
func (n *xnode) textOf(path ...string) (*string, error) {
	e, err := n.find(path...)
	if err != nil {
		return nil, err
	}
	return e.text, nil
}

func (n *xnode) intOf(path ...string) (int64, error) {
	s, err := n.textOf(path...)
	if err != nil {
		return 0, err
	}
	if s == nil {
		return 0, errors.New("TypeError: int() argument must be a string, a bytes-like object or a real number, not 'NoneType'")
	}
	return parsePyInt(*s)
}

var pyIntRe = regexp.MustCompile(`^[+-]?[0-9]+(_[0-9]+)*$`)

// parsePyInt is int(str).
func parsePyInt(s string) (int64, error) {
	t := strings.TrimFunc(s, isPySpace)
	if !pyIntRe.MatchString(t) {
		return 0, fmt.Errorf("ValueError: invalid literal for int() with base 10: %q", s)
	}
	return strconv.ParseInt(strings.ReplaceAll(t, "_", ""), 10, 64)
}

// parsePyFloat is float(str).
func parsePyFloat(s string) (float64, error) {
	t := strings.ReplaceAll(strings.TrimFunc(s, isPySpace), "_", "")
	f, err := strconv.ParseFloat(t, 64)
	if err != nil || strings.HasPrefix(strings.ToLower(strings.TrimLeft(t, "+-")), "0x") {
		return 0, fmt.Errorf("ValueError: could not convert string to float: %q", s)
	}
	return f, nil
}

// isPySpace is str.isspace for one character.
func isPySpace(r rune) bool {
	switch r {
	case 0x1c, 0x1d, 0x1e, 0x1f, 0x85:
		return true
	}
	return unicode.IsSpace(r)
}

func (r *reader) getEvents(ctx context.Context, base string) error {
	r.log.Infof("Reading events from %s...", base)
	return r.walk(base, func(dir string) error {
		p := dir + "/Event.xml"
		if !exists(p) {
			return nil
		}
		root, err := parseXML(p)
		if err != nil {
			return err
		}
		name, err := root.textOf("name", "str")
		if err != nil {
			return err
		}
		id, err := root.intOf("name", "id")
		if err != nil {
			return err
		}
		eventType, err := root.intOf("infoType")
		if err != nil {
			return err
		}
		if _, ok := r.data.Static.PutGameEvent(ctx, int64(r.version), eventType, id, name); !ok {
			// result.lastrowid on None: AttributeError
			return fmt.Errorf("put_game_event failed for event %d", id)
		}
		r.log.Infof("Added event %d...", id)
		return nil
	})
}

// disabledEvents are the events read.py always disables (known to be
// problematic).
var disabledEvents = []int64{
	1, 10, 220311, 220312, 220313, 220314, 220315, 220316, 220317, 220318,
	20121821, 21121651, 22091511, 22091512, 22091513, 22091514, 22091515,
	22091516, 22091517, 22091518, 22091519,
}

// disableEvents collects the events to turn off.
func (r *reader) disableEvents(infoDir, rankingDir string) error {
	r.log.Infof("Reading disabled events from %s...", infoDir)
	err := r.walk(infoDir, func(dir string) error {
		p := dir + "/Information.xml"
		if !exists(p) {
			return nil
		}
		root, err := parseXML(p)
		if err != nil {
			return err
		}
		id, err := root.intOf("name", "id")
		if err != nil {
			return err
		}
		r.disable = append(r.disable, id)
		r.log.Infof("Disabled event %d...", id)
		return nil
	})
	if err != nil {
		return err
	}
	return r.walk(rankingDir, func(dir string) error {
		p := dir + "/ScoreRanking.xml"
		if !exists(p) {
			return nil
		}
		root, err := parseXML(p)
		if err != nil {
			return err
		}
		id, err := root.intOf("eventName", "id")
		if err != nil {
			return err
		}
		r.disable = append(r.disable, id)
		r.log.Infof("Disabled event %d...", id)
		return nil
	})
}

func (r *reader) readMusic(ctx context.Context, base string) error {
	r.log.Infof("Reading music from %s...", base)
	return r.walk(base, func(dir string) error {
		p := dir + "/Music.xml"
		if !exists(p) {
			return nil
		}
		root, err := parseXML(p)
		if err != nil {
			return err
		}
		songID, err := root.intOf("name", "id")
		if err != nil {
			return err
		}
		title, err := root.textOf("name", "str")
		if err != nil {
			return err
		}
		artist, err := root.textOf("artistName", "str")
		if err != nil {
			return err
		}
		genre, err := root.textOf("genreName", "str")
		if err != nil {
			return err
		}
		bpm, err := root.intOf("bpm")
		if err != nil {
			return err
		}
		addedVer, err := root.textOf("AddVersion", "str")
		if err != nil {
			return err
		}
		notes, err := root.find("notesData")
		if err != nil {
			return err
		}
		for _, dif := range notes.findAll("Notes") {
			path, err := dif.textOf("file", "path")
			if err != nil {
				return err
			}
			if path == nil || !exists(dir+"/"+*path) {
				continue
			}
			parts := strings.Split(strings.Split(*path, ".")[0], "_")
			if len(parts) < 2 {
				return fmt.Errorf("IndexError: list index out of range (chart path %s)", *path)
			}
			chartID, err := parsePyInt(parts[1])
			if err != nil {
				return err
			}
			level, err := dif.textOf("level")
			if err != nil {
				return err
			}
			levelDec, err := dif.textOf("levelDecimal")
			if err != nil {
				return err
			}
			diff, err := parsePyFloat(pyText(level) + "." + pyText(levelDec))
			if err != nil {
				return err
			}
			designer, err := dif.textOf("notesDesigner", "str")
			if err != nil {
				return err
			}
			r.data.Static.PutGameMusic(ctx, int64(r.version), songID, chartID, title, artist, genre,
				bpm, addedVer, diff, designer)
			r.log.Infof("Added music id %d chart %d", songID, chartID)
		}
		return nil
	})
}

// pyText is str(text) inside an f-string: None prints "None".
func pyText(s *string) string {
	if s == nil {
		return "None"
	}
	return *s
}

func (r *reader) readTickets(ctx context.Context, base string) error {
	r.log.Infof("Reading tickets from %s...", base)
	return r.walk(base, func(dir string) error {
		p := dir + "/Ticket.xml"
		if !exists(p) {
			return nil
		}
		root, err := parseXML(p)
		if err != nil {
			return err
		}
		name, err := root.textOf("name", "str")
		if err != nil {
			return err
		}
		id, err := root.intOf("name", "id")
		if err != nil {
			return err
		}
		kind, err := root.intOf("ticketKind", "id")
		if err != nil {
			return err
		}
		price, err := root.intOf("creditNum")
		if err != nil {
			return err
		}
		r.data.Static.PutGameTicket(ctx, int64(r.version), id, kind, price, name)
		r.log.Infof("Added ticket %d...", id)
		return nil
	})
}

// charaSkipSuffixes are the ui_chara_ sprite parts that are not exported.
var charaSkipSuffixes = []string{"star", "star_s", "base", "base_s", "frame", "frame_s", "level", "level_s", "lframe", "rframe", "lbase", "rbase"}

// assetBundleImageName is the name filter of extract_asset_bundle_images:
// the image type and id of a sprite name, or ok = false when the sprite is
// not exported.
func assetBundleImageName(name string) (assetType, assetID string, ok bool) {
	lower := strings.ToLower(name)
	hasPrefix := func(ps ...string) bool {
		for _, p := range ps {
			if strings.HasPrefix(lower, p) {
				return true
			}
		}
		return false
	}
	if !hasPrefix("ui_chara_", "ui_frame_", "ui_icon_", "ui_jacket_", "ui_plate_") {
		return "", "", false
	}
	if hasPrefix("ui_frame_", "ui_jacket_") && strings.HasSuffix(lower, "_s") {
		return "", "", false
	}
	if hasPrefix("ui_chara_") {
		for _, s := range charaSkipSuffixes {
			if strings.HasSuffix(lower, s) {
				return "", "", false
			}
		}
	}
	parts := strings.Split(strings.TrimPrefix(lower, "ui_"), "_")
	return parts[0], parts[1], true
}

// extractAssetBundleImages is extract_asset_bundle_images: every chara,
// frame, icon, jacket and plate Sprite in the AssetBundleImages folder is
// rendered and saved as titles/mai2/img/{type}/{name}.webp, unless it is
// already there. Jackets are kept for SetJackets. Python stopped the import on the first
// broken sprite or bad jacket id; this logs a warning and goes on with the
// next one.
func (r *reader) extractAssetBundleImages(dir string) {
	if !exists(dir) {
		return
	}
	r.log.Infof("Reading assets from %s", dir)
	files := countFiles(dir)
	env, err := unity.LoadFolder(dir, func(p string, err error) {
		r.log.Warnf("Could not load Unity file %s: %v", p, err)
	})
	if err != nil {
		r.log.Errorf("Could not read assets from %s: %v", dir, err)
		r.bar.Add(files)
		return
	}
	objects := env.Objects()
	if len(objects) == 0 {
		r.bar.Add(files)
	}
	pictures := imgcodec.NewQueue()
	defer pictures.Wait()
	for i, o := range objects {
		if o.ClassID == unity.ClassSprite {
			r.extractSprite(o, pictures)
		}
		r.bar.Add((i+1)*files/len(objects) - i*files/len(objects))
	}
}

func (r *reader) extractSprite(o *unity.Object, pictures *imgcodec.Queue) {
	s, err := o.Read()
	if err != nil {
		r.log.Warnf("Could not read sprite %d in %s: %v", o.PathID, o.File.Name, err)
		return
	}
	mName, _ := s["m_Name"].(string)
	if mName == "" || strings.ContainsAny(mName, "/\\") || strings.Contains(mName, "..") {
		r.log.Warnf("Skipping sprite with unsafe name %q", mName)
		return
	}
	assetType, assetID, ok := assetBundleImageName(mName)
	if !ok {
		return
	}
	name := assetname.Hash(r.hmacKey, mName) + ".webp"
	file := "titles/mai2/img/" + assetType + "/" + name
	pictures.Add(file, func() (*image.NRGBA, error) { return unity.SpriteImage(o) }, func(saved bool, err error) {
		if err != nil {
			r.log.Warnf("Could not extract %s: %v", mName, err)
			return
		}
		if saved {
			r.log.Infof("Extracted %s -> %s", mName, name)
		}
		if assetType == "jacket" {
			id, err := parsePyInt(assetID)
			if err != nil {
				r.log.Warnf("Invalid asset ID found for %s: %s", mName, assetID)
				return
			}
			r.jackets[id] = name
		}
	})
}

// tableRow is one line of an old maimai table (a dict of str).
type tableRow map[string]string

// get is dict.get(k, def).
func (t tableRow) get(k, def string) string {
	if v, ok := t[k]; ok {
		return v
	}
	return def
}

var tableLineRe = regexp.MustCompile(`^([\p{L}\p{N}_]+)\((.*?)\)([ ]+/{3}<[ ]+(.*))?`)

// loadTableRaw is load_table_raw: nil (None) when the file is missing,
// empty or yields no rows.
func (r *reader) loadTableRaw(dir, file string, key []byte) ([]tableRow, error) {
	path := dir + "/" + file
	if !exists(path) {
		r.log.Warnf("file %s does not exist in directory %s, skipping", file, dir)
		return nil, nil
	}
	r.log.Infof("Load table %s from %s", file, dir)
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var fData []byte
	if key != nil {
		block, err := aes.NewCipher(key)
		if err != nil {
			return nil, err
		}
		if len(raw)%aes.BlockSize != 0 {
			return nil, errors.New("ValueError: Data must be padded to 16 byte boundary in CBC mode")
		}
		// Python used a random IV and dropped the first block, so the IV
		// does not matter.
		dec := make([]byte, len(raw))
		cipher.NewCBCDecrypter(block, make([]byte, aes.BlockSize)).CryptBlocks(dec, raw)
		fData = dec
	} else {
		fData = raw
	}
	if len(fData) > 0x10 {
		fData = fData[0x10:]
	} else {
		fData = nil
	}
	if len(fData) == 0 {
		r.log.Warnf("file %s could not be read, skipping", dir)
		return nil, nil
	}

	zr, err := gzip.NewReader(bytes.NewReader(fData))
	if err != nil {
		return nil, err
	}
	defer zr.Close()
	zr.Multistream(false)
	const maxTableInflated = 64 << 20
	inflated, err := io.ReadAll(io.LimitReader(zr, maxTableInflated+1))
	if err != nil {
		return nil, err
	}
	if len(inflated) > maxTableInflated {
		return nil, fmt.Errorf("table %s exceeds maximum decompressed size", file)
	}
	if len(inflated) > 0x12 {
		inflated = inflated[0x12:] // lop off the junk at the beginning
	} else {
		inflated = nil
	}
	decoded, err := utf16leDecode(inflated)
	if err != nil {
		return nil, err
	}
	lines := splitLines(decoded)

	hasStructDef := strings.Contains(decoded, "struct ")
	var structDef []string
	if hasStructDef {
		isStruct := false
		for _, x := range lines {
			if strings.HasPrefix(x, "struct ") {
				isStruct = true
				continue
			}
			if strings.HasPrefix(x, "};") {
				isStruct = false
				break
			}
			if isStruct {
				rs := []rune(x)
				i := strings.LastIndex(x, "  ")
				if i < 0 {
					r.log.Warnf("rindex failed on line %s", x)
					continue
				}
				start := len([]rune(x[:i])) + 2
				end := len(rs) - 1
				if end < start {
					structDef = append(structDef, "")
				} else {
					structDef = append(structDef, string(rs[start:end]))
				}
			}
		}
		if isStruct {
			r.log.Warnf("Struct not formatted properly")
		}
		if len(structDef) == 0 {
			r.log.Warnf("Struct def not found")
		}
	}

	name := file[:strings.Index(file, ".")]
	if strings.Contains(name, "_") {
		name = name[:strings.Index(file, "_")]
	}
	upper := strings.ToUpper(name)

	var content []tableRow
	for _, x := range lines {
		if !strings.HasPrefix(x, upper) {
			continue
		}
		m := tableLineRe.FindStringSubmatch(x)
		if m == nil {
			continue
		}
		if m[1] != upper {
			r.log.Warnf("Strange regex match for line %s -> %v", x, m)
			continue
		}
		row := tableRow{}
		for y, v := range strings.Split(m[2], ",") {
			stripped := strings.TrimRight(strings.TrimLeft(strings.TrimLeft(strings.TrimFunc(v, isPySpace), "L\""), "\""), "\"")
			if stripped == "" {
				continue
			}
			if hasStructDef && len(structDef) > y {
				row[structDef[y]] = stripped
			} else {
				row[fmt.Sprintf("item_%d", y)] = stripped
			}
		}
		if m[4] != "" {
			row["comment"] = m[4]
		}
		content = append(content, row)
	}
	if len(content) == 0 {
		r.log.Warnf("Failed load table content, skipping")
		return nil, nil
	}
	return content, nil
}

// utf16leDecode is codecs.utf_16_le_decode(b) (strict, final=False: an odd
// trailing byte or a trailing high surrogate is left undecoded).
func utf16leDecode(b []byte) (string, error) {
	units := make([]uint16, 0, len(b)/2)
	for i := 0; i+1 < len(b); i += 2 {
		units = append(units, uint16(b[i])|uint16(b[i+1])<<8)
	}
	var sb strings.Builder
	for i := 0; i < len(units); i++ {
		u := units[i]
		switch {
		case u >= 0xd800 && u < 0xdc00:
			if i+1 == len(units) {
				return sb.String(), nil
			}
			n := units[i+1]
			if n < 0xdc00 || n >= 0xe000 {
				return "", errors.New("UnicodeDecodeError: 'utf-16-le' codec can't decode bytes: illegal UTF-16 surrogate")
			}
			sb.WriteRune(utf16.DecodeRune(rune(u), rune(n)))
			i++
		case u >= 0xdc00 && u < 0xe000:
			return "", errors.New("UnicodeDecodeError: 'utf-16-le' codec can't decode bytes: illegal encoding")
		default:
			sb.WriteRune(rune(u))
		}
	}
	return sb.String(), nil
}

// splitLines is str.splitlines().
func splitLines(s string) []string {
	var out []string
	rs := []rune(s)
	start := 0
	for i := 0; i < len(rs); i++ {
		switch rs[i] {
		case '\n', '\v', '\f', 0x1c, 0x1d, 0x1e, 0x85, 0x2028, 0x2029:
			out = append(out, string(rs[start:i]))
			start = i + 1
		case '\r':
			out = append(out, string(rs[start:i]))
			if i+1 < len(rs) && rs[i+1] == '\n' {
				i++
			}
			start = i + 1
		}
	}
	if start < len(rs) {
		out = append(out, string(rs[start:]))
	}
	return out
}

// readOldEvents is read_old_events.
func (r *reader) readOldEvents(ctx context.Context, events []tableRow) error {
	for _, ev := range events {
		id, err := parsePyInt(ev.get("イベントID", "0"))
		if err != nil {
			return err
		}
		if _, err := parsePyFloat(ev.get("オフ時強制時期", "0.0")); err != nil {
			return err
		}
		exp, err := parsePyInt(ev.get("海外許可", "0"))
		if err != nil {
			return err
		}
		aou, err := parsePyInt(ev.get("AOU許可", "0"))
		if err != nil {
			return err
		}
		name := ev.get("comment", fmt.Sprintf("evt_%d", id))
		if _, ok := r.data.Static.PutGameEvent(ctx, int64(r.version), 0, id, &name); !ok {
			return fmt.Errorf("put_game_event failed for event %d", id)
		}
		if !(exp != 0 || aou != 0) {
			r.disable = append(r.disable, id)
		}
	}
	return nil
}

// readOldMusic is read_old_music, which Python left as a TODO (no-op).
func (r *reader) readOldMusic(scores, text []tableRow) {}
