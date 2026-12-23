package eaapi

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
)

// testdata/vectors.json was made by ARTEMiS's Python eaapi (core/eaapi) from
// the same trees as below.
type vectors struct {
	Trees  []struct{ Bin, XML string }
	Crypt  []struct{ Info, Secret, In, Out string }
	LZ     []struct{ Raw, Comp string }
	Card   []struct{ UID, Key, Kid string }
	TextIn struct{ XML, Bin string }
}

func loadVectors(t *testing.T) vectors {
	b, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v vectors
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func unhex(t *testing.T, s string) []byte {
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func tree1() *Node {
	r := V("response", "dstid", "0120000000000000000F", "status", "0")
	p := r.AddVoid("player24", "status", "0")
	p.Add("result", U8, 2)
	p.Add("name", Str, "ぽぷ テスト&<>")
	p.Add("s8", S8, -5)
	p.Add("s16", S16, -300)
	p.Add("u16", U16, 65000)
	p.Add("s32", S32, -70000)
	p.Add("u32", U32, 4000000000)
	p.Add("s64", S64, -5000000000)
	p.Add("u64", U64, uint64(18000000000000000000))
	p.Add("b", Bool, true)
	p.Add("b2", U8, 7)
	p.Add("ip", IPv4, "192.168.1.20")
	p.Add("t", Time, 1700000000)
	p.Add("f", Float, 1.5)
	p.Add("d", Double, 2.25)
	p.Add("arr", S16, []int{1, -2, 3, 4, 5})
	p.Add("arr8", U8, []int{1, 2, 3})
	p.Add("v2", TwoS16, []int{3, -4})
	p.Add("v3", ThreeU8, []int{1, 2, 3})
	p.Add("bin", Blob, []byte{1, 2, 0xff})
	p.Add("empty", Str, "")
	p.Add("barr", Bool, []bool{true, false, true})
	c := p.AddVoid("customize", "kind", "x", "a", "1")
	c.Add("ss", S16, make([]int, 12))
	return r
}

func tree2() *Node {
	r := V("call", "model", "M39:J:A:A:2024121700", "srcid", "0120000000000000000F", "tag", "abc")
	n := r.Add("a_name_that_is_longer_than_thirty_six_characters_x", S32, 7)
	n.Add("child", Str, "hello")
	n.AddVoid("v", "x", "y")
	return r
}

func TestEncodeMatchesPython(t *testing.T) {
	v := loadVectors(t)
	for i, tr := range []*Node{tree1(), tree2()} {
		got, err := Encode(tr, EncShiftJIS)
		if err != nil {
			t.Fatal(err)
		}
		want := unhex(t, v.Trees[i].Bin)
		if !bytes.Equal(got, want) {
			t.Errorf("tree %d binary:\n got %x\nwant %x", i, got, want)
		}
		// Python's text form of a non-array multi-value node is a tuple repr;
		// only compare trees without those.
		if i == 1 {
			if x := tr.XML(EncShiftJIS, false); x != v.Trees[i].XML {
				t.Errorf("tree %d xml:\n got %s\nwant %s", i, x, v.Trees[i].XML)
			}
		}
		// decode the Python bytes and re-encode them
		d, enc, err := Decode(want)
		if err != nil {
			t.Fatalf("tree %d decode: %v", i, err)
		}
		if enc != EncShiftJIS {
			t.Errorf("tree %d encoding %x", i, enc)
		}
		again, err := Encode(d, enc)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(again, want) {
			t.Errorf("tree %d round trip:\n got %x\nwant %x", i, again, want)
		}
	}
}

func TestDecodedValues(t *testing.T) {
	v := loadVectors(t)
	r, _, err := Decode(unhex(t, v.Trees[0].Bin))
	if err != nil {
		t.Fatal(err)
	}
	p := r.Child("player24")
	if s, _ := p.ChildText("name"); s != "ぽぷ テスト&<>" {
		t.Errorf("name %q", s)
	}
	checks := map[string]int64{"s8": -5, "s16": -300, "u16": 65000, "s32": -70000, "u32": 4000000000, "s64": -5000000000, "b": 1}
	for k, want := range checks {
		if got, _ := p.ChildInt(k); got != want {
			t.Errorf("%s = %d, want %d", k, got, want)
		}
	}
	if a := p.Child("arr"); !a.Array || a.Count() != 5 || a.Ints[1] != -2 {
		t.Errorf("arr %+v", a)
	}
	if ip := p.Child("ip").Text(); ip != "192.168.1.20" {
		t.Errorf("ip %s", ip)
	}
	if got := p.Child("customize").Attr("kind"); got != "x" {
		t.Errorf("attr %q", got)
	}
	if r.Attr("dstid") != "0120000000000000000F" {
		t.Errorf("root attr")
	}
}

func TestTextXML(t *testing.T) {
	v := loadVectors(t)
	n, enc, err := Decode([]byte(v.TextIn.XML))
	if err != nil {
		t.Fatal(err)
	}
	if enc != EncShiftJIS {
		t.Errorf("enc %x", enc)
	}
	got, err := Encode(n, enc)
	if err != nil {
		t.Fatal(err)
	}
	if want := unhex(t, v.TextIn.Bin); !bytes.Equal(got, want) {
		t.Errorf("text->bin:\n got %x\nwant %x", got, want)
	}
	// our own text output parses back to the same tree
	tr := tree1()
	b, err := EncodeText(tr, EncShiftJIS)
	if err != nil {
		t.Fatal(err)
	}
	back, _, err := Decode(b)
	if err != nil {
		t.Fatal(err)
	}
	b1, _ := Encode(tr, EncShiftJIS)
	b2, _ := Encode(back, EncShiftJIS)
	if !bytes.Equal(b1, b2) {
		t.Errorf("text round trip differs:\n%s", b)
	}
}

func TestCrypt(t *testing.T) {
	for _, c := range loadVectors(t).Crypt {
		got, err := Crypt(unhex(t, c.In), c.Info, unhex(t, c.Secret))
		if err != nil {
			t.Fatal(err)
		}
		if hex.EncodeToString(got) != c.Out {
			t.Errorf("crypt %s mismatch", c.Info)
		}
	}
	if _, err := Crypt(nil, "2-00000000-0000", nil); err == nil {
		t.Error("version 2 accepted")
	}
}

func TestDecompress(t *testing.T) {
	for i, c := range loadVectors(t).LZ {
		got, err := Decompress(unhex(t, c.Comp))
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(got, unhex(t, c.Raw)) {
			t.Errorf("lz %d mismatch", i)
		}
	}
}

func TestUIDToKonami(t *testing.T) {
	for _, c := range loadVectors(t).Card {
		got, err := UIDToKonami(c.UID, []byte(c.Key))
		if err != nil {
			t.Fatal(err)
		}
		if got != c.Kid {
			t.Errorf("%s: got %s want %s", c.UID, got, c.Kid)
		}
	}
}

func TestParseModel(t *testing.T) {
	m, err := ParseModel("M39:J:A:A:20241217")
	if err != nil || m.GameCode != "M39" || m.Ext != 2024121700 {
		t.Fatalf("%+v %v", m, err)
	}
	if _, err := ParseModel("m39:J:A:A"); err == nil {
		t.Error("lowercase accepted")
	}
}

func TestDecodeRejectsGarbage(t *testing.T) {
	for _, b := range [][]byte{nil, {0xA0}, {0xA0, 0x42, 0x80, 0x00}, {0xA0, 0x42, 0x80, 0x7F, 0, 0, 0, 9}} {
		if _, _, err := Decode(b); err == nil {
			t.Errorf("accepted %x", b)
		}
	}
}

func TestDecodeDeepNestingRejected(t *testing.T) {
	// Build a binary XML packet with 80 nested void nodes (> maxXMLDepth).
	const depth = maxXMLDepth + 16
	var schema bytes.Buffer
	for i := 0; i < depth; i++ {
		schema.WriteByte(Void.ID)
		schema.WriteByte(0x40) // uncompressed name length 1 ("a")
		schema.WriteByte('a')
	}
	for i := 0; i < depth; i++ {
		schema.WriteByte(endNode)
	}
	schema.WriteByte(endDoc)
	for schema.Len()%4 != 0 {
		schema.WriteByte(0)
	}
	var pkt bytes.Buffer
	pkt.Write([]byte{0xA0, contentASCIIFull, 0xA0, ^byte(0xA0)})
	_ = binary.Write(&pkt, binary.BigEndian, uint32(schema.Len()))
	pkt.Write(schema.Bytes())
	_ = binary.Write(&pkt, binary.BigEndian, uint32(0))

	if _, _, err := Decode(pkt.Bytes()); !errors.Is(err, ErrDecode) {
		t.Fatalf("deep binary XML: got err %v, want ErrDecode", err)
	}

	// Same check for deeply nested text XML.
	textXML := `<?xml version="1.0" encoding="UTF-8"?>` + strings.Repeat("<a>", depth) + strings.Repeat("</a>", depth)
	if _, _, err := Decode([]byte(textXML)); !errors.Is(err, ErrDecode) {
		t.Fatalf("deep text XML: got err %v, want ErrDecode", err)
	}
}

func TestDecompressLZ77Cap(t *testing.T) {
	// LZ77 bomb: emit 1 literal byte ('A'), then repeat 18-byte backreferences
	// at offset 1 until exceeding httpx.MaxInflated.
	var bomb bytes.Buffer
	// First group: bit 0 = literal 'A', bits 1..7 = 7 matches of len 18 (126 bytes).
	bomb.WriteByte(0x01)
	bomb.WriteByte('A')
	for i := 0; i < 7; i++ {
		bomb.Write([]byte{0x00, 0x1F}) // offset=1 (1<<4 = 0x10), len=0xF+3=18 -> w=0x001F
	}
	// Each subsequent 17-byte block expands to 8 * 18 = 144 bytes.
	reps := int(httpx.MaxInflated/144) + 10
	for i := 0; i < reps; i++ {
		bomb.WriteByte(0x00)
		for j := 0; j < 8; j++ {
			bomb.Write([]byte{0x00, 0x1F})
		}
	}
	if _, err := Decompress(bomb.Bytes()); !errors.Is(err, httpx.ErrTooLarge) {
		t.Fatalf("lz77 bomb: got err %v, want httpx.ErrTooLarge", err)
	}
}
