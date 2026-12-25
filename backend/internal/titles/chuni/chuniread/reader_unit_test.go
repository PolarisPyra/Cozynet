package chuniread

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/png"
	"math/rand"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

func TestReadRejectsNegativeVersion(t *testing.T) {
	err := Read(context.Background(), &title.Env{}, nil, title.ReaderArgs{Version: -1})
	if err == nil || !strings.Contains(err.Error(), "invalid chunithm version -1") {
		t.Fatalf("Read(version=-1) = %v, want invalid chunithm version -1", err)
	}
}

func TestPyInt(t *testing.T) {
	good := map[string]int64{"0": 0, " 12 ": 12, "-7": -7, "+3": 3, "1_000": 1000, "\t5\n": 5}
	for s, want := range good {
		if v, ok := pyInt(s); !ok || v != want {
			t.Errorf("pyInt(%q) = %d, %v; want %d", s, v, ok, want)
		}
	}
	for _, s := range []string{"", " ", "1.5", "_1", "1_", "1__0", "abc", "+", "0x10", "99999999999999999999"} {
		if _, ok := pyInt(s); ok {
			t.Errorf("pyInt(%q) should fail", s)
		}
	}
}

func TestPathHelpers(t *testing.T) {
	joins := []struct{ dir, name, want string }{
		{"titles/chuni/assets/img/jacket", "CHU_UI.dds", "titles/chuni/assets/img/jacket/CHU_UI.dds"},
		{"a", "./b//c", "a/b/c"},
		{"a", "/abs/x", "/abs/x"},
		{"", "", "."},
	}
	for _, j := range joins {
		if got := pyPathJoin(j.dir, j.name); got != j.want {
			t.Errorf("pyPathJoin(%q, %q) = %q, want %q", j.dir, j.name, got, j.want)
		}
	}
	if got := pyOSJoin("a/", "b"); got != "a/b" {
		t.Errorf("pyOSJoin = %q", got)
	}
	if got := pyOSJoin("a", "/b"); got != "/b" {
		t.Errorf("pyOSJoin = %q", got)
	}
	suffix := map[string]string{
		"a/b/x.dds":      "a/b/x.webp",
		"x.tar.gz":       "x.tar.webp",
		"noext":          "noext.webp",
		"d/ticket1.webp": "d/ticket1.webp",
	}
	for in, want := range suffix {
		if got := withWebPSuffix(in); got != want {
			t.Errorf("withWebPSuffix(%q) = %q, want %q", in, got, want)
		}
	}
	if got := pathName("a/b/c.webp"); got != "c.webp" {
		t.Errorf("pathName = %q", got)
	}
}

func writeTemp(t *testing.T, name, content string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestReadINI(t *testing.T) {
	ini, err := readINI(writeTemp(t, "data.conf", "# comment\n[DEFAULT]\nVerRelease = 9\n\n[Version]\nVerMajor = 2\n; c\nVERMINOR:30\nName = a\n  b\n"))
	if err != nil {
		t.Fatal(err)
	}
	for opt, want := range map[string]int64{"VerMajor": 2, "verminor": 30, "VerRelease": 9} {
		if v, err := ini.getInt("Version", opt); err != nil || v != want {
			t.Errorf("getInt(%s) = %d, %v", opt, v, err)
		}
	}
	if _, err := ini.getInt("Version", "Missing"); err == nil {
		t.Error("missing option should fail")
	} else {
		var noOpt *noOptionError
		if !errors.As(err, &noOpt) {
			t.Errorf("missing option error type %T", err)
		}
	}
	if v := ini.sections["Version"]["name"]; v != "a\nb" {
		t.Errorf("continuation value %q", v)
	}
	if _, err := ini.getInt("Version", "Name"); err == nil {
		t.Error("bad int should fail")
	}
	if _, err := ini.getInt("Nope", "VerMajor"); err == nil {
		t.Error("missing section should fail")
	} else {
		var noOpt *noOptionError
		if errors.As(err, &noOpt) {
			t.Error("missing section must not be a NoOptionError")
		}
	}
	for _, bad := range []string{"VerMajor = 1\n", "[A]\n[A]\n", "[A]\nx=1\nx=2\n", "[A]\njunkline\n"} {
		if _, err := readINI(writeTemp(t, "bad.conf", bad)); err == nil {
			t.Errorf("readINI(%q) should fail", bad)
		}
	}
	// Unreadable files are skipped, like ConfigParser.read.
	ini, err = readINI(filepath.Join(t.TempDir(), "missing.conf"))
	if err != nil || len(ini.sections) != 0 {
		t.Errorf("missing file: %v %v", ini, err)
	}
}

func mustTree(t *testing.T, s string) *xnode {
	t.Helper()
	n, err := parseTree([]byte(s))
	if err != nil {
		t.Fatalf("parseTree: %v", err)
	}
	return n
}

func kindOf(err error) (parseKind, bool) {
	var pe *parseError
	if errors.As(err, &pe) {
		return pe.kind, true
	}
	return 0, false
}

func TestXMLSemantics(t *testing.T) {
	// First duplicate wins, unknown elements are ignored, qualified children
	// do not match, empty Optional[str] is None.
	ev, err := parseEvent(mustTree(t, "\xef\xbb\xbf<?xml version=\"1.0\" encoding=\"utf-8\"?>"+
		"<EventData xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\">"+
		"<unknown><x/></unknown>"+
		"<name><id> 12 </id><str>first</str></name>"+
		"<name><id>13</id><str>second</str></name>"+
		"<substances><type>3</type></substances>"+
		"</EventData>"))
	if err != nil || ev.Name.ID == nil || *ev.Name.ID != 12 || *ev.Name.Str != "first" || ev.SubstancesType != 3 {
		t.Fatalf("parseEvent: %+v %v", ev, err)
	}
	ev, err = parseEvent(mustTree(t, "<EventData xmlns:p=\"urn:x\"><p:name><id>1</id></p:name><name><id/><str></str></name></EventData>"))
	if err != nil || ev.Name.ID != nil || ev.Name.Str != nil {
		t.Fatalf("parseEvent empty: %+v %v", ev, err)
	}
	ev, err = parseEvent(mustTree(t, "<EventData><name><id xsi:nil=\"true\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\">5</id><str>  s </str></name></EventData>"))
	if err != nil || ev.Name.ID != nil || *ev.Name.Str != "  s " {
		t.Fatalf("parseEvent nil: %+v %v", ev, err)
	}

	// A missing required field is a TypeError.
	_, err = parseTrophy(mustTree(t, "<TrophyData><dataName>x</dataName></TrophyData>"))
	if k, ok := kindOf(err); !ok || k != kindType {
		t.Fatalf("missing field: %v", err)
	}
	// A primitive with children is an XmlContextError.
	_, err = parseEvent(mustTree(t, "<EventData><priority><x/></priority></EventData>"))
	if k, ok := kindOf(err); !ok || k != kindContext {
		t.Fatalf("primitive with children: %v", err)
	}
	if caught(err, false) || !caught(err, true) || caught(errors.New("io"), true) {
		t.Fatal("caught() classification")
	}
	// Empty int with a default takes the default; a bad int fails.
	tk, err := parseTicket(mustTree(t, "<TicketData><type></type><target>4</target><stockMaxNum>x</stockMaxNum></TicketData>"))
	if k, ok := kindOf(err); !ok || k != kindType || tk.Type != 0 || tk.Target != 4 {
		t.Fatalf("ticket: %+v %v", tk, err)
	}
	// No document element at all is a ParserError.
	if _, err := parseTree([]byte("  ")); err == nil {
		t.Fatal("empty document")
	} else if k, _ := kindOf(err); k != kindParser {
		t.Fatalf("empty document kind %v", k)
	}
	// Truncated documents keep what was read.
	n, err := parseTree([]byte("<SkillData><name><id>4</id><str>s</str></name><cat"))
	if err != nil || n.child("name") == nil {
		t.Fatalf("lenient parse: %v", err)
	}

	// ChargeItemData without substances raises TypeError (the default
	// ChargeItemSubstance() misses its type).
	base := "<ChargeItemData><name><id>1</id><str>c</str></name><type>0</type><expirationDays>7</expirationDays>" +
		"<consumeType>1</consumeType><forceUse>false</forceUse><sellingAppeal>true</sellingAppeal>%s</ChargeItemData>"
	if _, err := parseChargeItem(mustTree(t, fmt.Sprintf(base, ""))); err == nil {
		t.Fatal("charge without substances should fail")
	}
	c, err := parseChargeItem(mustTree(t, fmt.Sprintf(base, "<substances><type>1</type></substances>")))
	if err != nil || !c.SellingAppeal || c.ExpirationDays != 7 || c.ConsumeType != 1 {
		t.Fatalf("charge: %+v %v", c, err)
	}

	// Music: required lists must not be empty.
	music := "<MusicData><dataName>m</dataName><releaseTagName/><netOpenName/><exType>0</exType>" +
		"<name><id>100</id><str>Song</str></name><sortName>S</sortName><artistName><str>A</str></artistName>" +
		"<genreNames><list>%s</list></genreNames><jaketFile><path>CHU_UI_Jacket_0100.dds</path></jaketFile>" +
		"<firstLock>false</firstLock><priority>0</priority><cueFileName/><stageName/><fumens>%s</fumens>" +
		"<starDifType>7</starDifType></MusicData>"
	fumen := "<MusicFumenData><type><id>0</id></type><enable>true</enable><file><path/></file><level>12</level>" +
		"<levelDecimal>50</levelDecimal><notesDesigner/><defaultBpm>120</defaultBpm></MusicFumenData>"
	m, err := parseMusic(mustTree(t, fmt.Sprintf(music, "<StringID><str>POPS</str></StringID>", fumen)))
	if err != nil || len(m.Fumens) != 1 || m.Fumens[0].Level != 12 || m.Fumens[0].LevelDecim != 50 ||
		*m.Genres[0].Str != "POPS" || m.JacketFile != "CHU_UI_Jacket_0100.dds" || *m.StarDifType != 7 {
		t.Fatalf("music: %+v %v", m, err)
	}
	if _, err := parseMusic(mustTree(t, fmt.Sprintf(music, "", fumen))); err == nil {
		t.Fatal("music without genres should fail")
	}
	if _, err := parseMusic(mustTree(t, fmt.Sprintf(music, "<StringID/>", ""))); err == nil {
		t.Fatal("music without fumens should fail")
	}
}

func ddsHeader(w, h int, pfFlags uint32, fourCC string, bitCount uint32, masks [4]uint32) []byte {
	b := make([]byte, 128)
	le := binary.LittleEndian
	copy(b, "DDS ")
	le.PutUint32(b[4:], 124)
	le.PutUint32(b[12:], uint32(h))
	le.PutUint32(b[16:], uint32(w))
	le.PutUint32(b[76:], 32)
	le.PutUint32(b[80:], pfFlags)
	copy(b[84:88], fourCC)
	le.PutUint32(b[88:], bitCount)
	for i, m := range masks {
		le.PutUint32(b[92+4*i:], m)
	}
	return b
}

func px(img *image.NRGBA, x, y int) [4]uint8 {
	p := img.Pix[y*img.Stride+x*4:]
	return [4]uint8{p[0], p[1], p[2], p[3]}
}

func TestDecodeDDS(t *testing.T) {
	// BC1, c0 (red) > c1 (blue): 4-colour block; row 0 uses indices 0..3.
	blk := []byte{0x00, 0xf8, 0x1f, 0x00, 0xe4, 0, 0, 0}
	img, err := decodeDDS(append(ddsHeader(4, 4, 0x4, "DXT1", 0, [4]uint32{}), blk...))
	if err != nil {
		t.Fatal(err)
	}
	want := [][4]uint8{{255, 0, 0, 255}, {0, 0, 255, 255}, {170, 0, 85, 255}, {85, 0, 170, 255}}
	for x, w := range want {
		if got := px(img, x, 0); got != w {
			t.Errorf("BC1 pixel %d = %v, want %v", x, got, w)
		}
	}
	// c0 <= c1: 3 colours plus transparent black; a 2x1 image crops the block.
	blk = []byte{0x1f, 0x00, 0x00, 0xf8, 0xfe, 0, 0, 0}
	img, err = decodeDDS(append(ddsHeader(2, 1, 0x4, "DXT1", 0, [4]uint32{}), blk...))
	if err != nil || img.Rect.Dx() != 2 || img.Rect.Dy() != 1 {
		t.Fatal(img.Rect, err)
	}
	if got := px(img, 0, 0); got != [4]uint8{127, 0, 127, 255} {
		t.Errorf("BC1 3-colour = %v", got)
	}
	if got := px(img, 1, 0); got != [4]uint8{0, 0, 0, 0} {
		t.Errorf("BC1 transparent = %v", got)
	}
	// Uncompressed BGRA.
	raw := []byte{1, 2, 3, 4, 10, 20, 30, 40}
	img, err = decodeDDS(append(ddsHeader(2, 1, 0x41, "", 32, [4]uint32{0xff0000, 0xff00, 0xff, 0xff000000}), raw...))
	if err != nil || px(img, 0, 0) != [4]uint8{3, 2, 1, 4} || px(img, 1, 0) != [4]uint8{30, 20, 10, 40} {
		t.Fatalf("BGRA: %v %v", img, err)
	}
	// 16-bit 565 without alpha.
	img, err = decodeDDS(append(ddsHeader(1, 1, 0x40, "", 16, [4]uint32{0xf800, 0x7e0, 0x1f, 0}), 0x1f, 0xf8))
	if err != nil || px(img, 0, 0) != [4]uint8{255, 0, 255, 255} {
		t.Fatalf("565: %v %v", px(img, 0, 0), err)
	}
	// Luminance ignores the masks.
	img, err = decodeDDS(append(ddsHeader(1, 1, 0x20000, "", 8, [4]uint32{0xff000000}), 77))
	if err != nil || px(img, 0, 0) != [4]uint8{77, 77, 77, 255} {
		t.Fatalf("L: %v %v", px(img, 0, 0), err)
	}
	// Errors.
	if _, err := decodeDDS(append(ddsHeader(4, 4, 0x4, "DXT1", 0, [4]uint32{}), 1, 2)); err == nil {
		t.Error("truncated BC1 should fail")
	}
	if _, err := decodeDDS(append(ddsHeader(4, 4, 0x4, "BC7X", 0, [4]uint32{}), make([]byte, 16)...)); err == nil {
		t.Error("unknown FourCC should fail")
	}
	if _, err := decodeImage([]byte("RIFF\x00\x00\x00\x00WEBPVP8L")); !errors.Is(err, errWebPSource) {
		t.Errorf("WebP source: %v", err)
	}
}

func TestResizeAndCrop(t *testing.T) {
	src := image.NewNRGBA(image.Rect(0, 0, 10, 7))
	for i := 0; i < len(src.Pix); i += 4 {
		copy(src.Pix[i:], []uint8{200, 100, 50, 255})
	}
	out, err := resizeBicubic(src, 5, 3)
	if err != nil || out.Rect.Dx() != 5 || out.Rect.Dy() != 3 {
		t.Fatal(out.Rect, err)
	}
	for y := 0; y < 3; y++ {
		for x := 0; x < 5; x++ {
			if px(out, x, y) != [4]uint8{200, 100, 50, 255} {
				t.Fatalf("flat resize changed colour at %d,%d: %v", x, y, px(out, x, y))
			}
		}
	}
	if _, err := resizeBicubic(src, 0, 3); err == nil {
		t.Error("zero width should fail")
	}
	c := cropTop(src, 10, 9)
	if c.Rect.Dy() != 9 || px(c, 0, 6) != [4]uint8{200, 100, 50, 255} || px(c, 0, 8) != [4]uint8{} {
		t.Errorf("cropTop: %v %v", px(c, 0, 6), px(c, 0, 8))
	}
}

// vp8lDecode is a minimal VP8L decoder for the subset encodeWebP writes
// (subtract green, no colour cache, no meta codes, plane-code distances).
func vp8lDecode(b []byte) (*image.NRGBA, error) {
	if len(b) < 21 || string(b[:4]) != "RIFF" || string(b[8:16]) != "WEBPVP8L" {
		return nil, errors.New("not a VP8L WebP")
	}
	if int(binary.LittleEndian.Uint32(b[4:])) != len(b)-8 {
		return nil, errors.New("bad RIFF size")
	}
	n := int(binary.LittleEndian.Uint32(b[16:]))
	if n+20 > len(b) {
		return nil, errors.New("bad chunk size")
	}
	br := &testBitReader{b: b[20 : 20+n]}
	if br.read(8) != 0x2f {
		return nil, errors.New("bad signature")
	}
	w, h := int(br.read(14))+1, int(br.read(14))+1
	br.read(1)
	if br.read(3) != 0 {
		return nil, errors.New("bad version")
	}
	subGreen := false
	for br.read(1) == 1 {
		if br.read(2) != 2 {
			return nil, errors.New("unexpected transform")
		}
		subGreen = true
	}
	if br.read(1) != 0 || br.read(1) != 0 {
		return nil, errors.New("unexpected colour cache / meta codes")
	}
	var codes [5]*testHuff
	for i, size := range []int{256 + 24, 256, 256, 256, 40} {
		h, err := br.readCode(size)
		if err != nil {
			return nil, err
		}
		codes[i] = h
	}
	argb := make([]uint32, w*h)
	for i := 0; i < len(argb); {
		if br.err != nil {
			return nil, br.err
		}
		g := codes[0].decode(br)
		if g < 256 {
			r, bl, a := codes[1].decode(br), codes[2].decode(br), codes[3].decode(br)
			argb[i] = uint32(a)<<24 | uint32(r)<<16 | uint32(g)<<8 | uint32(bl)
			i++
			continue
		}
		length := br.prefix(g - 256)
		dcode := br.prefix(codes[4].decode(br))
		var dist int
		switch dcode {
		case 1:
			dist = w
		case 2:
			dist = 1
		default:
			return nil, fmt.Errorf("unexpected distance code %d", dcode)
		}
		if dist > i || i+length > len(argb) {
			return nil, errors.New("bad backward reference")
		}
		for k := 0; k < length; k++ {
			argb[i] = argb[i-dist]
			i++
		}
	}
	if br.err != nil {
		return nil, br.err
	}
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for i, v := range argb {
		a, r, g, bl := uint8(v>>24), uint8(v>>16), uint8(v>>8), uint8(v)
		if subGreen {
			r += g
			bl += g
		}
		copy(img.Pix[i*4:], []uint8{r, g, bl, a})
	}
	return img, nil
}

type testBitReader struct {
	b   []byte
	pos int
	err error
}

func (r *testBitReader) read(n int) int {
	v := 0
	for i := 0; i < n; i++ {
		if r.pos >= len(r.b)*8 {
			r.err = errors.New("unexpected end of data")
			return 0
		}
		v |= int(r.b[r.pos/8]>>(r.pos%8)&1) << i
		r.pos++
	}
	return v
}

func (r *testBitReader) prefix(sym int) int {
	if sym < 4 {
		return sym + 1
	}
	extra := (sym - 2) >> 1
	offset := (2 + sym&1) << extra
	return offset + r.read(extra) + 1
}

type testHuff struct {
	single int // >= 0: the only symbol, decoded with 0 bits
	codes  map[[2]int]int
}

func newTestHuff(lengths []int) (*testHuff, error) {
	h := &testHuff{single: -1, codes: map[[2]int]int{}}
	nonzero := 0
	for s, l := range lengths {
		if l > 0 {
			nonzero++
			h.single = s
		}
	}
	if nonzero == 0 {
		return nil, errors.New("empty Huffman code")
	}
	if nonzero > 1 {
		h.single = -1
		code := 0
		for l := 1; l <= 15; l++ {
			for s, sl := range lengths {
				if sl == l {
					h.codes[[2]int{l, code}] = s
					code++
				}
			}
			code <<= 1
		}
	}
	return h, nil
}

func (h *testHuff) decode(r *testBitReader) int {
	if h.single >= 0 {
		return h.single
	}
	code := 0
	for l := 1; l <= 15; l++ {
		code = code<<1 | r.read(1)
		if s, ok := h.codes[[2]int{l, code}]; ok {
			return s
		}
	}
	r.err = errors.New("invalid Huffman code")
	return 0
}

func (r *testBitReader) readCode(size int) (*testHuff, error) {
	lengths := make([]int, size)
	if r.read(1) == 1 {
		num := r.read(1) + 1
		s0 := r.read(1 + 7*r.read(1))
		lengths[s0] = 1
		if num == 2 {
			lengths[r.read(8)] = 1
		}
		return newTestHuff(lengths)
	}
	order := []int{17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15}
	cl := make([]int, 19)
	for i, nc := 0, r.read(4)+4; i < nc; i++ {
		cl[order[i]] = r.read(3)
	}
	clh, err := newTestHuff(cl)
	if err != nil {
		return nil, err
	}
	maxSym := size
	if r.read(1) == 1 {
		maxSym = 2 + r.read(2+2*r.read(3))
	}
	prev := 8
	for s := 0; s < size; {
		if maxSym == 0 {
			break
		}
		maxSym--
		c := clh.decode(r)
		switch {
		case c < 16:
			lengths[s] = c
			s++
			if c != 0 {
				prev = c
			}
		case c == 16:
			for k := r.read(2) + 3; k > 0 && s < size; k-- {
				lengths[s] = prev
				s++
			}
		case c == 17:
			s += r.read(3) + 3
		default:
			s += r.read(7) + 11
		}
		if r.err != nil {
			return nil, r.err
		}
	}
	return newTestHuff(lengths)
}

func roundTrip(t *testing.T, name string, img *image.NRGBA) {
	t.Helper()
	b, err := encodeWebP(img)
	if err != nil {
		t.Fatalf("%s: encode: %v", name, err)
	}
	got, err := vp8lDecode(b)
	if err != nil {
		t.Fatalf("%s: decode: %v", name, err)
	}
	if got.Rect != img.Rect || !bytes.Equal(got.Pix, img.Pix) {
		t.Fatalf("%s: round trip mismatch", name)
	}
}

func TestWebPRoundTrip(t *testing.T) {
	rng := rand.New(rand.NewSource(1))
	mk := func(w, h int, f func(x, y int) [4]uint8) *image.NRGBA {
		img := image.NewNRGBA(image.Rect(0, 0, w, h))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				p := f(x, y)
				copy(img.Pix[y*img.Stride+x*4:], p[:])
			}
		}
		return img
	}
	roundTrip(t, "1x1", mk(1, 1, func(x, y int) [4]uint8 { return [4]uint8{1, 2, 3, 255} }))
	roundTrip(t, "flat", mk(64, 40, func(x, y int) [4]uint8 { return [4]uint8{9, 9, 9, 9} }))
	roundTrip(t, "column", mk(1, 300, func(x, y int) [4]uint8 { return [4]uint8{uint8(y / 50), 0, 0, 255} }))
	roundTrip(t, "noise", mk(97, 61, func(x, y int) [4]uint8 {
		return [4]uint8{uint8(rng.Intn(256)), uint8(rng.Intn(256)), uint8(rng.Intn(256)), uint8(rng.Intn(256))}
	}))
	roundTrip(t, "mixed", mk(300, 200, func(x, y int) [4]uint8 {
		switch {
		case y < 50:
			return [4]uint8{uint8(x), uint8(y), uint8(x ^ y), 255}
		case y < 120:
			return [4]uint8{uint8(x / 30 * 20), 80, 40, uint8(255 - x/2)}
		case x%7 == 0:
			return [4]uint8{uint8(rng.Intn(4)), 0, 0, 255}
		}
		return [4]uint8{0, 0, 0, 255}
	}))
	if _, err := encodeWebP(image.NewNRGBA(image.Rect(0, 0, 0, 5))); err == nil {
		t.Error("empty image should fail")
	}
}

func TestConvertImage(t *testing.T) {
	dir := t.TempDir()
	src := image.NewNRGBA(image.Rect(0, 0, 9, 5))
	for i := range src.Pix {
		src.Pix[i] = uint8(i * 7)
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, src); err != nil {
		t.Fatal(err)
	}
	pngPath := filepath.Join(dir, "a.png")
	if err := os.WriteFile(pngPath, buf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	out := filepath.Join(dir, "a.webp")
	if err := convertImage(pngPath, out, 0); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(out)
	got, err := vp8lDecode(b)
	if err != nil || !bytes.Equal(got.Pix, src.Pix) {
		t.Fatalf("convert without resize: %v", err)
	}
	// int(9 * 0.5) x int(5 * 0.5)
	if err := convertImage(pngPath, out, 0.5); err != nil {
		t.Fatal(err)
	}
	b, _ = os.ReadFile(out)
	if got, err = vp8lDecode(b); err != nil || got.Rect.Dx() != 4 || got.Rect.Dy() != 2 {
		t.Fatalf("convert with resize: %v %v", got.Rect, err)
	}
	// A WebP source is copied as is.
	ws := filepath.Join(dir, "w.webp")
	os.WriteFile(ws, b, 0o644)
	if err := convertImage(ws, filepath.Join(dir, "w2.webp"), 0); err != nil {
		t.Fatal(err)
	}
	if b2, _ := os.ReadFile(filepath.Join(dir, "w2.webp")); !bytes.Equal(b, b2) {
		t.Error("WebP copy differs")
	}
	if err := convertImage(ws, filepath.Join(dir, "w3.webp"), 0.5); err == nil {
		t.Error("resizing a WebP source should fail")
	}
}
