package popn

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/encoding/japanese"

	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// peFile is _PEFile: maps virtual addresses of the M39 DLL to file offsets.
type peFile struct {
	imageBase uint64
	sections  [][4]uint64 // virtual address, size, raw offset, raw size
}

var errPE = errors.New("popn: bad PE file")

func le16(d []byte, off int) (uint64, error) {
	if off < 0 || off+2 > len(d) {
		return 0, errPE
	}
	return uint64(binary.LittleEndian.Uint16(d[off:])), nil
}

func le32(d []byte, off int) (uint64, error) {
	if off < 0 || off+4 > len(d) {
		return 0, errPE
	}
	return uint64(binary.LittleEndian.Uint32(d[off:])), nil
}

func le64(d []byte, off int) (uint64, error) {
	if off < 0 || off+8 > len(d) {
		return 0, errPE
	}
	return binary.LittleEndian.Uint64(d[off:]), nil
}

func newPEFile(data []byte) (*peFile, error) {
	if !bytes.HasPrefix(data, []byte("MZ")) {
		return nil, errors.New("Pop'n music database input is not a PE file")
	}
	peOff, err := le32(data, 0x3C)
	if err != nil {
		return nil, err
	}
	po := int(peOff)
	if po+4 > len(data) || string(data[po:po+4]) != "PE\x00\x00" {
		return nil, errors.New("Pop'n music database input has no PE header")
	}
	count, err1 := le16(data, po+6)
	optSize, err2 := le16(data, po+20)
	optOff := po + 24
	magic, err3 := le16(data, optOff)
	if err := errors.Join(err1, err2, err3); err != nil {
		return nil, err
	}
	pe := &peFile{}
	switch magic {
	case 0x10B:
		pe.imageBase, err = le32(data, optOff+28)
	case 0x20B:
		pe.imageBase, err = le64(data, optOff+24)
	default:
		return nil, errors.New("Pop'n music database input has an unknown PE format")
	}
	if err != nil {
		return nil, err
	}
	secOff := optOff + int(optSize)
	for i := range int(count) {
		cur := secOff + i*40
		vsize, e1 := le32(data, cur+8)
		vaddr, e2 := le32(data, cur+12)
		rsize, e3 := le32(data, cur+16)
		roff, e4 := le32(data, cur+20)
		if err := errors.Join(e1, e2, e3, e4); err != nil {
			return nil, err
		}
		pe.sections = append(pe.sections, [4]uint64{vaddr, max(vsize, rsize), roff, rsize})
	}
	return pe, nil
}

func (pe *peFile) virtualToPhysical(off uint64) (uint64, error) {
	for _, s := range pe.sections {
		start := pe.imageBase + s[0]
		if start <= off && off < start+s[1] {
			phys := s[2] + (off - start)
			if phys >= s[2]+s[3] {
				return 0, fmt.Errorf("virtual offset 0x%08x is outside raw data", off)
			}
			return phys, nil
		}
	}
	return 0, fmt.Errorf("virtual offset 0x%08x is not in a PE section", off)
}

// accentLUT is ACCENT_LUT, applied in order.
var accentLUT = [][2]string{
	{"鵝", "7"}, {"圄", "à"}, {"圉", "ä"}, {"鵤", "Ä"}, {"鶸", "á"}, {"鵑", "👁"},
	{"鶤", "©"}, {"圈", "é"}, {"鵐", "ê"}, {"鵙", "Ə"}, {"鵲", "ë"}, {"！", "!"},
	{"囿", "♥"}, {"鶚", "㊙"}, {"鶉", "ó"}, {"鶇", "ö"}, {"鶲", "Ⓟ"}, {"鶫", "²"},
	{"鷆", "ř"}, {"鷏", "í"}, {"圍", "@"}, {"圖", "ţ"}, {"鵺", "Ü"}, {"鶺", "Ú"},
	{"囎", "⧗"}, {"囂", "♡"}, {"佰", "你"}, {"釁", "🐾"}, {"炙", "焱"}, {"罕", "έ"},
	{"罔", "ς"}, {"冫", "ꓘ"}, {"彑", "Ø"}, {"暠", "Ⓤ"},
	{"[/c][c:FF6d6d]Ⓤ[/c]", "Ⓤ"}, {"[/c][c:FF6d6d]鉑[/c]", ""},
}

func fixText(s string) string {
	for _, r := range accentLUT {
		s = strings.ReplaceAll(s, r[0], r[1])
	}
	return s
}

// song is one scraped record; difficulty holds the four standard charts.
type song struct {
	id                            int64
	genre, title, artist, comment string
	titleEn, artistEn             string
	folder                        uint64
	isLicense                     bool
	difficulty                    [4]int64
}

func (s *song) fix() {
	for _, p := range []*string{&s.genre, &s.title, &s.artist, &s.comment, &s.titleEn, &s.artistEn} {
		*p = fixText(*p)
	}
}

func isDash(s string) bool { return s == "-" || s == "‐" }

func (s *song) placeholder() bool {
	return isDash(s.title) && isDash(s.genre) && isDash(s.artist) && isDash(s.comment)
}

var errDecode = errors.New("popn: cp932 decode error")

// cstring is data[off:data.index(b"\0", off)].decode("cp932").
func cstring(data []byte, off uint64) (string, error) {
	if off >= uint64(len(data)) {
		return "", fmt.Errorf("string offset 0x%x is out of range", off)
	}
	end := bytes.IndexByte(data[off:], 0)
	if end < 0 {
		return "", errors.New("unterminated string")
	}
	raw := data[off : off+uint64(end)]
	out, err := japanese.ShiftJIS.NewDecoder().Bytes(raw)
	if err != nil || !utf8.Valid(out) || (bytes.ContainsRune(out, utf8.RuneError) && !bytes.ContainsRune(raw, utf8.RuneError)) {
		return "", errDecode
	}
	return string(out), nil
}

// Read is PopnReader.read: imports the charts of the M39 DLL or MDB given as
// --binfolder, --optfolder or the extra argument.
func Read(ctx context.Context, env *title.Env, log *logging.Logger, args title.ReaderArgs) error {
	if args.Version < 0 || args.Version >= len(VersionNames) {
		log.Errorf("Invalid Pop'n version %d", args.Version)
		return fmt.Errorf("invalid Pop'n version %d", args.Version)
	}
	log.Infof("Start importer for %s", GameVerToString(args.Version))
	data := NewData(env.Data)

	var bins []string
	seen := map[string]bool{}
	for _, c := range []string{args.BinDir, args.Extra, args.OptDir} {
		if c == "" || seen[c] {
			continue
		}
		if st, err := os.Stat(c); err == nil && st.Mode().IsRegular() {
			bins = append(bins, c)
			seen[c] = true
		}
	}
	if len(bins) == 0 {
		log.Errorf("Pop'n reader requires --binfolder to point to the M39 executable or MDB")
		return nil
	}

	for _, bin := range bins {
		songs, err := scrape(bin)
		if err != nil {
			return err
		}
		err = env.DB.InTx(ctx, func(ctx context.Context) error {
			for _, s := range songs {
				if s.placeholder() {
					continue
				}
				if s.title == "ＤＵＭＭＹ" && s.artist == "ＤＵＭＭＹ" && s.genre == "ＤＵＭＭＹ" {
					continue
				}
				t, a := s.titleEn, s.artistEn
				if t == "" {
					t = s.title
				}
				if a == "" {
					a = s.artist
				}
				for chart, diff := range s.difficulty {
					_, ok := data.PutMusic(ctx, int64(args.Version), s.id, int64(chart), t, a, s.genre,
						strconv.FormatUint(s.folder, 10), diff, s.isLicense)
					if ok {
						log.Infof("Imported song %d chart %d: %s", s.id, chart, t)
					} else {
						log.Warnf("Failed to import song %d chart %d: %s", s.id, chart, t)
					}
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

func scrape(filename string) ([]song, error) {
	data, err := os.ReadFile(filename)
	if err != nil {
		return nil, err
	}
	var pe *peFile
	if bytes.HasPrefix(data, []byte("MZ")) {
		if pe, err = newPEFile(data); err != nil {
			return nil, err
		}
	}
	if mdb := scrapeMDB(data, pe); len(mdb) > 0 {
		return mdb, nil
	}
	if pe == nil {
		return nil, errors.New("Pop'n music database input is not a supported PE or MDB file")
	}
	readString := func(ptr uint64) (string, error) {
		if ptr == 0 {
			return "", nil
		}
		off, err := pe.virtualToPhysical(ptr)
		if err != nil {
			return "", err
		}
		return cstring(data, off)
	}
	if modern := scrapeModern(data, pe, readString); len(modern) > 0 {
		return modern, nil
	}
	return scrapeLegacy(data, readString)
}

var mdbMarker, _ = hex.DecodeString("1c001d0000000807010000000000000000000000030e1326")

const mdbRecordSize = 7*8 + 2*2 + 4*4 + 8 + 2 + 6*2

// scrapeMDB is _scrape_mdb: the 312-byte High☆Cheers records. The file
// columns Python also reads are never stored, so they are skipped.
func scrapeMDB(data []byte, pe *peFile) []song {
	m := bytes.Index(data, mdbMarker)
	if m < 0 {
		return nil
	}
	offset := m - 0x38
	const step = 312
	if offset < 0 || offset+mdbRecordSize > len(data) {
		return nil
	}
	length := 0
	for offset+(length+1)*step <= len(data) {
		if data[offset+(length+1)*step-8] != 0 {
			break
		}
		length++
	}
	readString := func(ptr uint64) (string, error) {
		if ptr == 0 {
			return "", nil
		}
		off := ptr
		if pe != nil {
			if p, err := pe.virtualToPhysical(ptr); err == nil {
				off = p
			}
		}
		return cstring(data, off)
	}
	var songs []song
	for i := range length {
		rec := offset + i*step
		if rec+mdbRecordSize > len(data) {
			break
		}
		var ptrs [7]uint64
		for j := range ptrs {
			ptrs[j] = binary.LittleEndian.Uint64(data[rec+j*8:])
		}
		mask := binary.LittleEndian.Uint32(data[rec+60:])
		folder := binary.LittleEndian.Uint32(data[rec+64:])
		d := data[rec+76 : rec+84]
		var strs [7]string
		bad := false
		for j, p := range ptrs {
			s, err := readString(p)
			if err != nil {
				bad = true
				break
			}
			strs[j] = s
		}
		if bad {
			continue
		}
		pick := func(v byte, bit uint32) int64 {
			if bit == 0 || mask&bit != 0 {
				return int64(v)
			}
			return 0
		}
		s := song{
			id: int64(i), genre: strs[0], title: strs[1], artist: strs[2],
			comment: strs[4], titleEn: strs[5], artistEn: strs[6],
			folder:    uint64(folder),
			isLicense: mask&0x00020000 != 0,
			difficulty: [4]int64{
				pick(d[0], 0x0080000), pick(d[1], 0),
				pick(d[2], 0x1000000), pick(d[3], 0x2000000),
			},
		}
		s.fix()
		if !s.placeholder() {
			songs = append(songs, s)
		}
	}
	return songs
}

const (
	modernOffset = 0x78A020
	modernStep   = 0x138
	modernMax    = 626
	legacyOffset = 0x2C5510
	legacyStep   = 172
	legacyLength = 2189
)

// scrapeModern is _scrape_modern.
func scrapeModern(data []byte, pe *peFile, readString func(uint64) (string, error)) []song {
	var songs []song
	for i := range modernMax {
		off := modernOffset + modernStep*i
		if off+modernStep > len(data) {
			break
		}
		var ptrs [7]uint64
		valid, invalid := 0, false
		for j := range ptrs {
			ptrs[j] = binary.LittleEndian.Uint64(data[off+j*8:])
			if ptrs[j] == 0 {
				valid++
			} else if _, err := pe.virtualToPhysical(ptrs[j]); err == nil {
				valid++
			} else {
				invalid = true
			}
		}
		if invalid || valid < 6 {
			break
		}
		var strs [7]string
		bad := false
		for _, j := range []int{0, 1, 2, 4, 5, 6} {
			s, err := readString(ptrs[j])
			if err != nil {
				bad = true
				break
			}
			strs[j] = s
		}
		if bad {
			continue
		}
		d := data[off+0x4C : off+0x50]
		s := song{
			id:    int64(binary.LittleEndian.Uint32(data[off+0x38:]) & 0xFFFF),
			genre: strs[0], title: strs[1], artist: strs[2], comment: strs[4],
			titleEn: strs[5], artistEn: strs[6],
			folder:     uint64(binary.LittleEndian.Uint32(data[off+0x3C:])),
			difficulty: [4]int64{int64(d[0]), int64(d[1]), int64(d[2]), int64(d[3])},
		}
		s.fix()
		if s.title == "" && s.artist == "" && s.genre == "" {
			continue
		}
		if s.difficulty == [4]int64{} {
			continue
		}
		songs = append(songs, s)
	}
	return songs
}

// scrapeLegacy is _scrape_legacy; like Python, any bad record fails the
// whole read.
func scrapeLegacy(data []byte, readString func(uint64) (string, error)) ([]song, error) {
	songs := make([]song, 0, legacyLength)
	for id := range legacyLength {
		off := legacyOffset + legacyStep*id
		if off+legacyStep > len(data) {
			return nil, fmt.Errorf("popn: legacy record %d is past the end of the file", id)
		}
		var strs [6]string
		for j := range strs {
			s, err := readString(uint64(binary.LittleEndian.Uint32(data[off+j*4:])))
			if err != nil {
				return nil, fmt.Errorf("popn: legacy record %d: %w", id, err)
			}
			strs[j] = s
		}
		mask := binary.LittleEndian.Uint32(data[off+28:])
		d := data[off+44 : off+48]
		diff := [4]int64{int64(d[0]), int64(d[1]), 0, 0}
		if mask&0x1000000 != 0 {
			diff[2] = int64(d[2])
		}
		if mask&0x2000000 != 0 {
			diff[3] = int64(d[3])
		}
		s := song{
			id: int64(id), genre: strs[0], title: strs[1], artist: strs[2], comment: strs[3],
			titleEn: strs[4], artistEn: strs[5],
			folder:     uint64(binary.LittleEndian.Uint32(data[off+32:])),
			difficulty: diff,
		}
		s.fix()
		songs = append(songs, s)
	}
	return songs, nil
}
