package cm

import (
	"bufio"
	"context"
	"encoding/csv"
	"encoding/xml"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chunidb"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/mai2"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/ongeki"
)

func init() {
	title.RegisterReader([]string{GameCode}, Read)
}

// reader is CardMakerReader.
type reader struct {
	log    *logging.Logger
	chuni  *chunidb.Data
	mai2   *mai2.Data
	ongeki *ongeki.Data
}

// Read is CardMakerReader.read. Like read.py it reads the static gacha CSVs
// from <bindir>/MU3 (the copies shipped with the port are in data/cm, so
// --binfolder data/cm imports them) and cards/gachas from the Card Maker
// data folder found under bindir and from every option folder under optdir.
func Read(ctx context.Context, env *title.Env, log *logging.Logger, args title.ReaderArgs) error {
	if args.Version < 0 || args.Version >= len(VersionNames) {
		log.Errorf("Invalid Card Maker version %d", args.Version)
		return fmt.Errorf("invalid Card Maker version %d", args.Version)
	}
	log.Infof("Start importer for %s", GameVerToString(args.Version))
	r := &reader{log: log, chuni: chunidb.New(env.Data), mai2: mai2.NewData(env.Data), ongeki: ongeki.NewData(env.Data)}

	if args.BinDir != "" {
		dataDir := cardMakerDirectory(args.BinDir)
		err := env.DB.InTx(ctx, func(ctx context.Context) error {
			if err := r.readChuniCard(ctx, dataDir+"/CHU/Data/A000/card"); err != nil {
				return err
			}
			if err := r.readChuniGacha(ctx, dataDir+"/CHU/Data/A000/gacha"); err != nil {
				return err
			}
			if err := r.readMai2Card(ctx, dataDir+"/MAI/Data/A000/card"); err != nil {
				return err
			}
			for _, f := range []struct {
				file string
				fn   func(context.Context, string) error
			}{
				{"static_gachas.csv", r.readOngekiGachaCSV},
				{"static_gacha_cards.csv", r.readOngekiGachaCardCSV},
			} {
				p := args.BinDir + "/MU3/" + f.file
				if _, err := os.Stat(p); err != nil {
					log.Warnf("Couldn't find %s file in %s, skipping", f.file, args.BinDir)
					continue
				}
				if err := f.fn(ctx, p); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
	}

	if args.OptDir != "" {
		// ONGEKI (MU3) cannot easily access the bin data (A000.pac), so only
		// the option folders are read for it.
		for _, dir := range title.GetDataDirectories(args.OptDir) {
			err := env.DB.InTx(ctx, func(ctx context.Context) error {
				if err := r.readChuniCard(ctx, dir+"/CHU/card"); err != nil {
					return err
				}
				if err := r.readChuniGacha(ctx, dir+"/CHU/gacha"); err != nil {
					return err
				}
				if err := r.readMai2Card(ctx, dir+"/MAI/card"); err != nil {
					return err
				}
				return r.readOngekiGacha(ctx, dir+"/MU3/gacha")
			})
			if err != nil {
				return err
			}
		}
	}
	return nil
}

// cardMakerDirectory is _get_card_maker_directory: the first directory below
// dir holding MU3, MAI and CHU. Python returned None when there was none and
// then walked "None/..." paths, which found nothing; "None" does the same.
func cardMakerDirectory(dir string) string {
	found := "None"
	_ = filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
		if err != nil || !d.IsDir() || path == dir {
			return nil
		}
		if isDir(path+"/MU3") && isDir(path+"/MAI") && isDir(path+"/CHU") {
			found = path
			return filepath.SkipAll
		}
		return nil
	})
	return found
}

func isDir(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// xnode is a minimal xml.etree.ElementTree element.
type xnode struct {
	XMLName xml.Name
	Text    string  `xml:",chardata"`
	Nodes   []xnode `xml:",any"`
}

// find is Element.find(tag): the first direct child, or nil.
func (n *xnode) find(tag string) *xnode {
	if n == nil {
		return nil
	}
	for i := range n.Nodes {
		if n.Nodes[i].XMLName.Local == tag {
			return &n.Nodes[i]
		}
	}
	return nil
}

// text is Element.text for leaf elements; a missing element is an error
// (Python raised AttributeError on None.text).
func (n *xnode) text(path ...string) (string, error) {
	cur := n
	for _, p := range path {
		cur = cur.find(p)
		if cur == nil {
			return "", fmt.Errorf("element %s not found", strings.Join(path, "/"))
		}
	}
	return cur.Text, nil
}

func (n *xnode) int(path ...string) (int64, error) {
	s, err := n.text(path...)
	if err != nil {
		return 0, err
	}
	v, err := strconv.ParseInt(strings.TrimSpace(s), 10, 64)
	if err != nil {
		return 0, fmt.Errorf("%s: %w", strings.Join(path, "/"), err)
	}
	return v, nil
}

// iter is Element.iter(tag): the element and its descendants in document order.
func (n *xnode) iter(tag string, out []*xnode) []*xnode {
	if n.XMLName.Local == tag {
		out = append(out, n)
	}
	for i := range n.Nodes {
		out = n.Nodes[i].iter(tag, out)
	}
	return out
}

func parseXML(path string) (*xnode, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var root xnode
	dec := xml.NewDecoder(strings.NewReader(string(b)))
	dec.CharsetReader = func(_ string, in io.Reader) (io.Reader, error) { return in, nil }
	if err := dec.Decode(&root); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return &root, nil
}

// walkXML is the os.walk(base_dir) / "for dir in dirs: if exists(dir/name)"
// loop: every directory below base holding the file, in walk order.
func walkXML(base, name string, fn func(path string) error) error {
	var paths []string
	_ = filepath.WalkDir(base, func(path string, d os.DirEntry, err error) error {
		if err != nil || !d.IsDir() || path == base {
			return nil
		}
		if p := path + "/" + name; fileExists(p) {
			paths = append(paths, p)
		}
		return nil
	})
	for _, p := range paths {
		if err := fn(p); err != nil {
			return err
		}
	}
	return nil
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

var chuniCMVersions = map[string]int64{
	"v2_00": chuniconst.VerChunithmNew,
	"v2_05": chuniconst.VerChunithmNewPlus,
	"v2_10": chuniconst.VerChunithmSun,
}

func chuniVersion(root *xnode) (int64, error) {
	s, err := root.text("netOpenName", "str")
	if err != nil {
		return 0, err
	}
	if len(s) > 5 {
		s = s[:5]
	}
	v, ok := chuniCMVersions[s]
	if !ok {
		return 0, fmt.Errorf("unknown CHUNITHM netOpenName %q", s)
	}
	return v, nil
}

func (r *reader) readChuniCard(ctx context.Context, base string) error {
	r.log.Infof("Reading cards from %s...", base)
	return walkXML(base, "Card.xml", func(p string) error {
		t, err := parseXML(p)
		if err != nil {
			return err
		}
		cardID, err := t.int("name", "id")
		if err != nil {
			return err
		}
		version, err := chuniVersion(t)
		if err != nil {
			return err
		}
		kw := jsonx.New()
		for _, f := range []struct {
			key  string
			path []string
			num  bool
		}{
			{"charaName", []string{"chuniCharaName", "str"}, false},
			{"charaId", []string{"chuniCharaName", "id"}, false},
			{"presentName", []string{"chuniPresentName", "str"}, false},
			{"rarity", []string{"rareType"}, true},
			{"labelType", []string{"labelType"}, true},
			{"difType", []string{"difType"}, true},
			{"miss", []string{"miss"}, true},
			{"combo", []string{"combo"}, true},
			{"chain", []string{"chain"}, true},
			{"skillName", []string{"skillName"}, false},
		} {
			if f.num {
				v, err := t.int(f.path...)
				if err != nil {
					return err
				}
				kw.Set(f.key, v)
			} else {
				v, err := t.text(f.path...)
				if err != nil {
					return err
				}
				kw.Set(f.key, v)
			}
		}
		r.chuni.Static.PutCard(ctx, version, cardID, kw)
		r.log.Infof("Added chuni card %d", cardID)
		return nil
	})
}

func (r *reader) readChuniGacha(ctx context.Context, base string) error {
	r.log.Infof("Reading gachas from %s...", base)
	return walkXML(base, "Gacha.xml", func(p string) error {
		t, err := parseXML(p)
		if err != nil {
			return err
		}
		name, err := t.text("gachaName")
		if err != nil {
			return err
		}
		gachaID, err := t.int("name", "id")
		if err != nil {
			return err
		}
		version, err := chuniVersion(t)
		if err != nil {
			return err
		}
		ceilingCnt, err := t.int("ceilingNum")
		if err != nil {
			return err
		}
		gachaType, err := t.int("gachaType")
		if err != nil {
			return err
		}
		ceilingType, err := t.text("ceilingType")
		if err != nil {
			return err
		}
		r.chuni.Static.PutGacha(ctx, version, gachaID, name,
			jsonx.O("type", gachaType, "isCeiling", ceilingType == "1", "ceilingCnt", ceilingCnt))
		r.log.Infof("Added chuni gacha %d", gachaID)

		infos := t.find("infos")
		if infos == nil {
			return fmt.Errorf("%s: element infos not found", p)
		}
		for _, gc := range infos.iter("GachaCardDataInfo", nil) {
			cardStr, err := gc.text("cardName", "id")
			if err != nil {
				return err
			}
			cardID, err := strconv.ParseInt(strings.TrimSpace(cardStr), 10, 64)
			if err != nil {
				return fmt.Errorf("%s: card id %q: %w", p, cardStr, err)
			}
			weight, err := gc.int("weight")
			if err != nil {
				return err
			}
			pickup, err := gc.text("pickup")
			if err != nil {
				return err
			}
			r.chuni.Static.PutGachaCard(ctx, gachaID, cardID,
				jsonx.O("weight", weight, "rarity", 2, "isPickup", pickup == "1"))
			r.log.Infof("Added chuni card %s to gacha %d", cardStr, gachaID)
		}
		return nil
	})
}

var mai2CMVersions = map[string]int64{
	"1.00": mai2.VerMaimaiDX,
	"1.05": mai2.VerMaimaiDXPlus,
	"1.09": mai2.VerMaimaiDXPlus,
	"1.10": mai2.VerMaimaiDXSplash,
	"1.15": mai2.VerMaimaiDXSplashPlus,
	"1.20": mai2.VerMaimaiDXUniverse,
	"1.25": mai2.VerMaimaiDXUniversePlus,
	"1.30": mai2.VerMaimaiDXFestival,
	"1.35": mai2.VerMaimaiDXFestivalPlus,
	"1.40": mai2.VerMaimaiDXBuddies,
	"1.45": mai2.VerMaimaiDXBuddiesPlus,
	"1.50": mai2.VerMaimaiDXPrism,
	"1.55": mai2.VerMaimaiDXPrismPlus,
	"1.60": mai2.VerMaimaiDXCircle,
}

func (r *reader) readMai2Card(ctx context.Context, base string) error {
	r.log.Infof("Reading cards from %s...", base)
	return walkXML(base, "Card.xml", func(p string) error {
		t, err := parseXML(p)
		if err != nil {
			return err
		}
		name, err := t.text("name", "str")
		if err != nil {
			return err
		}
		cardID, err := t.int("name", "id")
		if err != nil {
			return err
		}
		vs, err := t.text("enableVersion", "str")
		if err != nil {
			return err
		}
		version, ok := mai2CMVersions[vs]
		if !ok {
			return fmt.Errorf("%s: unknown maimai DX version %q", p, vs)
		}
		disable, err := t.text("disable")
		if err != nil {
			return err
		}
		r.mai2.Static.PutCard(ctx, version, cardID, name, jsonx.O("enabled", disable == "false"))
		r.log.Infof("Added mai2 card %d", cardID)
		return nil
	})
}

// readCSV is csv.DictReader over a UTF-8 file. A leading BOM is skipped
// (Python kept it in the first key and then failed on row["version"]).
func readCSV(path string, fn func(row map[string]string) error) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	br := bufio.NewReader(f)
	if bom, _ := br.Peek(3); string(bom) == "\xef\xbb\xbf" {
		_, _ = br.Discard(3)
	}
	cr := csv.NewReader(br)
	header, err := cr.Read()
	if err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	for {
		rec, err := cr.Read()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return fmt.Errorf("%s: %w", path, err)
		}
		row := make(map[string]string, len(header))
		for i, h := range header {
			if i < len(rec) {
				row[h] = rec[i]
			}
		}
		if err := fn(row); err != nil {
			return err
		}
	}
}

func atoi(field, s string) (int64, error) {
	v, err := strconv.ParseInt(strings.TrimSpace(s), 10, 64)
	if err != nil {
		return 0, fmt.Errorf("%s %q: %w", field, s, err)
	}
	return v, nil
}

func (r *reader) readOngekiGachaCSV(ctx context.Context, path string) error {
	r.log.Infof("Reading gachas from %s...", path)
	return readCSV(path, func(row map[string]string) error {
		version, err := atoi("version", row["version"])
		if err != nil {
			return err
		}
		gachaID, err := atoi("gachaId", row["gachaId"])
		if err != nil {
			return err
		}
		kind, err := atoi("kind", row["kind"])
		if err != nil {
			return err
		}
		r.ongeki.Static.PutGacha(ctx, version, gachaID, row["gachaName"], kind, jsonx.O(
			"type", row["type"],
			"isCeiling", row["isCeiling"] == "1",
			"maxSelectPoint", row["maxSelectPoint"],
		))
		r.log.Infof("Added ongeki gacha %s", row["gachaId"])
		return nil
	})
}

func (r *reader) readOngekiGachaCardCSV(ctx context.Context, path string) error {
	r.log.Infof("Reading gacha cards from %s...", path)
	return readCSV(path, func(row map[string]string) error {
		gachaID, err := atoi("gachaId", row["gachaId"])
		if err != nil {
			return err
		}
		cardID, err := atoi("cardId", row["cardId"])
		if err != nil {
			return err
		}
		r.ongeki.Static.PutGachaCard(ctx, gachaID, cardID, jsonx.O(
			"rarity", row["rarity"],
			"weight", row["weight"],
			"isPickup", row["isPickup"] == "1",
			"isSelect", row["isSelect"] == "1",
		))
		r.log.Infof("Added ongeki card %s to gacha", row["cardId"])
		return nil
	})
}

// ongekiTypeToKind assumes some GachaKinds based on the GachaType.
var ongekiTypeToKind = map[string]string{
	"Normal":              "Normal",
	"Pickup":              "Pickup",
	"RecoverFiveShotFlag": "BonusRestored",
	"Free":                "Free",
	"FreeSR":              "Free",
}

func (r *reader) readOngekiGacha(ctx context.Context, base string) error {
	r.log.Infof("Reading gachas from %s...", base)
	return walkXML(base, "Gacha.xml", func(p string) error {
		t, err := parseXML(p)
		if err != nil {
			return err
		}
		name, err := t.text("Name", "str")
		if err != nil {
			return err
		}
		gachaID, err := t.int("Name", "id")
		if err != nil {
			return err
		}
		if r.ongeki.Static.GetGacha(ctx, ongeki.VerOngekiBrightMemory, gachaID) != nil {
			r.log.Infof("Gacha %d already added, skipping", gachaID)
			return nil
		}
		// 1140 is the first bright memory gacha
		version := int64(ongeki.VerOngekiBrightMemory)
		if gachaID < 1140 {
			version = ongeki.VerOngekiBright
		}
		typ, err := t.text("Type")
		if err != nil {
			return err
		}
		kindName, ok := ongekiTypeToKind[typ]
		if !ok {
			return fmt.Errorf("%s: unknown gacha Type %q", p, typ)
		}
		kind := ongeki.CMGachaKinds[kindName]
		// hardcode which gachas get "Select Gacha" with 33 points
		isCeiling, maxSelectPoint := 0, 0
		if gachaID >= 1163 && gachaID <= 1168 {
			isCeiling, maxSelectPoint = 1, 33
		}
		r.ongeki.Static.PutGacha(ctx, version, gachaID, name, kind,
			jsonx.O("isCeiling", isCeiling, "maxSelectPoint", maxSelectPoint))
		r.log.Infof("Added ongeki gacha %d", gachaID)
		return nil
	})
}
