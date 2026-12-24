package unreal

import (
	"bytes"
	"compress/zlib"
	"crypto/sha1"
	"encoding/binary"
	"errors"
	"image/color"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"unicode/utf16"
)

var le = binary.LittleEndian

func i32(n int) []byte     { return le.AppendUint32(nil, uint32(int32(n))) }
func i64(n int) []byte     { return le.AppendUint64(nil, uint64(n)) }
func f32(f float32) []byte { return le.AppendUint32(nil, math.Float32bits(f)) }
func str(s string) []byte  { return append(i32(len(s)+1), s+"\x00"...) }
func wide(s string) []byte {
	u := append(utf16.Encode([]rune(s)), 0)
	b := i32(-len(u))
	for _, c := range u {
		b = le.AppendUint16(b, c)
	}
	return b
}
func cat(parts ...[]byte) []byte { return bytes.Join(parts, nil) }

// asset builds a package.
type asset struct {
	path    string // /Game/...
	names   []string
	imports [][]byte
	exports []export
}

type export struct {
	name  []byte
	outer int
	body  []byte
}

func newAsset(path string) *asset {
	a := &asset{path: path}
	a.name(path)
	return a
}

func (a *asset) numbered(s string, number int) []byte {
	for i, n := range a.names {
		if n == s {
			return cat(i32(i), i32(number))
		}
	}
	a.names = append(a.names, s)
	return cat(i32(len(a.names)-1), i32(number))
}

func (a *asset) name(s string) []byte { return a.numbered(s, 0) }

// object imports an object of another package and returns its index.
func (a *asset) object(pkg string) []byte {
	class := make([]byte, 16)
	a.imports = append(a.imports, cat(class, i32(0), a.name(pkg)))
	a.imports = append(a.imports, cat(class, i32(-len(a.imports)), a.name(pkg[strings.LastIndexByte(pkg, '/')+1:])))
	return i32(-len(a.imports))
}

func (a *asset) prop(name, kind string, extra, value []byte) []byte {
	return cat(a.name(name), a.name(kind), i32(len(value)), i32(0), extra, []byte{0}, value)
}

func (a *asset) structure(name, kind string, value ...[]byte) []byte {
	return a.prop(name, "StructProperty", cat(a.name(kind), make([]byte, 16)), cat(value...))
}

// file is a file of a pak.
type file struct {
	name      string
	raw       []byte
	encrypted bool
}

// files returns the package. Without exports, body is its only one.
func (a *asset) files(body ...[]byte) []file {
	if len(a.exports) == 0 {
		a.exports = []export{{a.name(a.path[strings.LastIndexByte(a.path, '/')+1:]), 0, cat(body...)}}
	}
	var names, exports, uexp []byte
	for _, n := range a.names {
		names = cat(names, str(n), i32(0))
	}
	imports := cat(a.imports...)
	h := cat(le.AppendUint32(nil, assetMagic), make([]byte, 16), i32(1), make([]byte, 20), i32(0), str("None"), i32(0))
	namesAt := len(h) + 32
	importsAt := namesAt + len(names)
	exportsAt := importsAt + len(imports)
	size := exportsAt + exportSize*len(a.exports)
	for _, e := range a.exports {
		exports = cat(exports, make([]byte, 12), i32(e.outer), e.name, i32(0), i64(len(e.body)), i64(size+len(uexp)), make([]byte, 60))
		uexp = cat(uexp, e.body)
	}
	h = cat(h, i32(len(a.names)), i32(namesAt), make([]byte, 8), i32(len(a.exports)), i32(exportsAt), i32(len(a.imports)), i32(importsAt),
		names, imports, exports)
	path := contentPath(a.path)
	return []file{{name: path + ".uasset", raw: h}, {name: path + ".uexp", raw: le.AppendUint32(uexp, assetMagic)}}
}

func (a *asset) table(rows int, body ...[]byte) []file {
	return a.files(a.prop("RowStruct", "ObjectProperty", nil, i32(-1)), a.name("None"), i32(0), i32(rows), cat(body...))
}

// oneRow is a table with one number.
func oneRow(path string, number int) []file {
	a := newAsset(path)
	return a.table(1, a.name("Row"), a.prop("ID", "IntProperty", nil, i32(number)), a.name("None"))
}

func bigTable() []file {
	a := newAsset("/Game/Big")
	const id = "_12_0123456789ABCDEF0123456789ABCDEF"
	return a.table(2,
		a.name("First"),
		a.prop("ID"+id, "IntProperty", nil, i32(-7)),
		a.prop("名前"+id, "StrProperty", nil, wide("峠")),
		a.prop("Text", "TextProperty", nil, cat(i32(0), []byte{0}, str(""), str("KEY"), str("source"))),
		a.prop("Plain", "TextProperty", nil, cat(i32(0), []byte{0xff}, i32(1), str("plain"))),
		a.prop("Shared", "TextProperty", nil, cat(i32(0), []byte{11}, a.name("/Game/Texts.Texts"), str("KEY"))),
		a.prop("On", "BoolProperty", []byte{1}, nil),
		a.prop("Float", "FloatProperty", nil, f32(1.5)),
		a.prop("Kind", "EnumProperty", a.name("EKind"), a.name("EKind::B")),
		a.prop("Byte", "ByteProperty", a.name("None"), []byte{200}),
		a.prop("Icon", "ObjectProperty", nil, a.object("/Game/UI/Icon")),
		a.prop("Own", "ObjectProperty", nil, i32(1)),
		a.prop("Soft", "SoftObjectProperty", nil, cat(a.name("/Game/UI/Soft.Soft"), str(""))),
		a.structure("Color", "LinearColor", f32(1), f32(0.5), f32(0), f32(1)),
		a.structure("Inner", "Blueprint", a.prop("N"+id, "IntProperty", nil, i32(3)), a.name("None")),
		a.structure("Vector", "Vector", make([]byte, 12)),
		a.prop("Map", "MapProperty", cat(a.name("IntProperty"), a.name("IntProperty")), make([]byte, 8)),
		a.prop("List", "ArrayProperty", a.name("IntProperty"), cat(i32(1), i32(5))),
		a.prop("Rows", "ArrayProperty", a.name("StructProperty"), cat(i32(2),
			a.name("Rows"), a.name("StructProperty"), i32(0), i32(0), a.name("Blueprint"), make([]byte, 17),
			a.prop("T", "TextProperty", nil, cat(i32(0), []byte{11}, a.name("/Game/Texts.Texts"), str("KEY2"))), a.name("None"),
			a.name("None"))),
		a.name("None"),
		a.numbered("Row", 3), // Row_2
		a.prop("ID"+id, "IntProperty", nil, i32(9)), a.name("None"),
	)
}

func textTable() []file {
	a := newAsset("/Game/Texts")
	return a.files(a.name("None"), i32(0), str("Space"), i32(2), str("KEY"), str("shared"), str("KEY2"), wide("峠道"), i32(0))
}

func textureAsset(format string, flags int, data []byte) []file {
	a := newAsset("/Game/Tex")
	side := 4
	return a.files(a.name("None"), i32(0), i32(0), i32(1), a.name(format), i64(0), i32(side), i32(side), i32(1), str(format),
		i32(0), i32(1), i32(1), i32(flags), i32(len(data)), i32(len(data)), i64(0), data)
}

func widget() []file {
	a := newAsset("/Game/Widget")
	none := a.name("None")
	img := func(texture string) []byte {
		return cat(a.structure("Brush", "SlateBrush", a.prop("ResourceObject", "ObjectProperty", nil, a.object(texture)), none), none)
	}
	slot := func(content int, top float32) []byte {
		return cat(a.structure("LayoutData", "AnchorData",
			a.structure("Offsets", "Margin", a.prop("Top", "FloatProperty", nil, f32(top)), none), none),
			a.prop("Content", "ObjectProperty", nil, i32(content)), none)
	}
	a.exports = []export{
		{a.name("Widget_C"), 0, none},
		{a.name("CanvasPanel"), 1, none},
		{a.numbered("CanvasPanelSlot", 1), 2, slot(5, 0)},
		{a.numbered("CanvasPanelSlot", 2), 2, slot(6, 40)},
		{a.numbered("Image", 1), 1, img("/Game/UI/Texture/Back")},
		{a.numbered("Image", 2), 1, img("/Game/UI/Texture/Badge")},
		{a.numbered("CanvasPanel", 1), 1, none}, // the second copy
		{a.numbered("CanvasPanelSlot", 1), 7, slot(5, 0)},
	}
	return a.files()
}

type pakKind struct{ packed, hidden bool } // hidden: with an encrypted index

func writePak(t *testing.T, name string, kind pakKind, files ...file) string {
	t.Helper()
	index := cat(str("../../../"), i32(len(files)))
	var data []byte
	for i, f := range files {
		stored, method, blocks := f.raw, 0, []byte(nil)
		if kind.packed {
			var z bytes.Buffer
			half := len(f.raw) / 2
			header := entrySize + 4 + 32
			at := []int{header}
			for _, part := range [][]byte{f.raw[:half], f.raw[half:]} {
				w := zlib.NewWriter(&z)
				w.Write(part)
				w.Close()
				at = append(at, header+z.Len())
			}
			stored, method = z.Bytes(), 1
			blocks = cat(i32(2), i64(at[0]), i64(at[1]), i64(at[1]), i64(at[2]))
		}
		flag := []byte{0}
		if f.encrypted {
			flag[0] = 1
		}
		hash := sha1.Sum(stored)
		entry := func(at int) []byte {
			return cat(i64(at), i64(len(stored)), i64(len(f.raw)), i32(method), hash[:], blocks, flag, i32(65536))
		}
		index = cat(index, str(f.name), entry(len(data)))
		data = cat(data, entry(0), stored, make([]byte, 7*i)) // with padding
	}
	flag := []byte{0}
	if kind.hidden {
		flag[0] = 1
		for i := range index {
			index[i] ^= 0x5a
		}
	}
	path := filepath.Join(t.TempDir(), name)
	pak := cat(data, index, make([]byte, 16), flag, le.AppendUint32(nil, pakMagic), i32(8), i64(len(data)), i64(len(index)), make([]byte, 180))
	if err := os.WriteFile(path, pak, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func openGame(t *testing.T, paks ...string) *Game {
	t.Helper()
	last, all := int64(0), int64(0)
	g, err := OpenGame(paks, func(done, total int64) {
		if done < last || done > total || all != 0 && total != all {
			t.Errorf("progress went from %d/%d to %d/%d", last, all, done, total)
		}
		last, all = done, total
	})
	if err != nil {
		t.Fatal(err)
	}
	if last != all {
		t.Errorf("progress ended at %d/%d", last, all)
	}
	t.Cleanup(func() { g.Close() })
	return g
}

var pakKinds = []pakKind{{}, {packed: true}, {hidden: true}, {packed: true, hidden: true}}

func TestDataTable(t *testing.T) {
	want := []Row{
		{"First", map[string]any{
			"ID": int64(-7), "名前": "峠", "Text": "source", "Plain": "plain", "Shared": "shared", "On": true, "Float": 1.5,
			"Kind": "EKind::B", "Byte": int64(200), "Icon": "/Game/UI/Icon", "Soft": "/Game/UI/Soft", "Color": Color{1, 0.5, 0, 1},
			"Inner": map[string]any{"N": int64(3)}, "Rows": []Row{{Values: map[string]any{"T": "峠道"}}, {Values: map[string]any{}}},
		}},
		{"Row_2", map[string]any{"ID": int64(9)}},
	}
	for _, kind := range pakKinds {
		g := openGame(t, writePak(t, "a.pak", kind, append(bigTable(), textTable()...)...))
		for _, path := range []string{"GameProject/Content/Big", "/Game/Big", "/Game/bIG"} {
			rows, err := g.DataTable(path)
			if err != nil {
				t.Fatalf("%+v: %v", kind, err)
			}
			if !reflect.DeepEqual(rows, want) {
				t.Errorf("%+v:\n got %v\nwant %v", kind, rows, want)
			}
		}
		if _, err := g.DataTable("/Game/Other"); !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("missing table: %v", err)
		}
	}
	g := openGame(t, writePak(t, "a.pak", pakKind{}, bigTable()...))
	if _, err := g.DataTable("/Game/Big"); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("missing texts: %v", err)
	}
}

func TestEncryptedFile(t *testing.T) {
	files := append(oneRow("/Game/A", 1), oneRow("/Game/B", 2)...)
	files[0].encrypted = true
	files[1].encrypted = true
	for _, kind := range pakKinds {
		g := openGame(t, writePak(t, "a.pak", kind, files...))
		if _, err := g.DataTable("/Game/A"); err == nil {
			t.Errorf("%+v: read an encrypted table", kind)
		}
		if rows, err := g.DataTable("/Game/B"); err != nil || rows[0].Int("ID") != 2 {
			t.Errorf("%+v: the table after it: %v, %v", kind, rows, err)
		}
	}
}

// An update can have a .uexp without the .uasset that names it.
func TestUpdate(t *testing.T) {
	main := join(oneRow("/Game/A", 1), oneRow("/Game/B", 1), oneRow("/Game/C", 1), oneRow("/Game/D", 1), oneRow("/Game/E", 1))
	id := func(g *Game, table string) int64 {
		rows, err := g.DataTable("/Game/" + table)
		if errors.Is(err, fs.ErrNotExist) {
			t.Errorf("%s: %v", table, err)
		}
		if err != nil {
			return -1
		}
		return rows[0].Int("ID")
	}
	for _, c := range []struct {
		name   string
		update []file
		want   [5]int64
	}{
		{"whole packages", join(oneRow("/Game/B", 2), oneRow("/Game/D", 2)), [5]int64{1, 2, 1, 2, 1}},
		{"between two", join(oneRow("/Game/A", 2), oneRow("/Game/B", 2)[1:], oneRow("/Game/C", 2)), [5]int64{2, 2, 2, 1, 1}},
		{"two at the end", join(oneRow("/Game/C", 2), oneRow("/Game/D", 3)[1:], oneRow("/Game/E", 4)[1:]), [5]int64{1, 1, 2, 3, 4}},
		{"one of two", join(oneRow("/Game/A", 2), oneRow("/Game/B", 2)[1:], oneRow("/Game/D", 2)), [5]int64{2, -1, -1, 2, 1}},
	} {
		g := openGame(t, writePak(t, "x.pak", pakKind{}, main...), writePak(t, "x_0_P.pak", pakKind{hidden: true}, c.update...))
		var got [5]int64
		for i, name := range []string{"A", "B", "C", "D", "E"} {
			got[i] = id(g, name)
		}
		if got != c.want {
			t.Errorf("%s: got %v, want %v (-1 is an error)", c.name, got, c.want)
		}
	}
}

func join(lists ...[]file) []file {
	var all []file
	for _, l := range lists {
		all = append(all, l...)
	}
	return all
}

func TestTexture(t *testing.T) {
	bgra := bytes.Repeat([]byte{3, 2, 1, 4}, 16)
	red := []byte{0x00, 0xf8, 0, 0, 0, 0, 0, 0}
	for format, c := range map[string]struct {
		data []byte
		want color.NRGBA
	}{"PF_B8G8R8A8": {bgra, color.NRGBA{1, 2, 3, 4}}, "PF_DXT1": {red, color.NRGBA{255, 0, 0, 255}}} {
		g := openGame(t, writePak(t, "a.pak", pakKind{}, textureAsset(format, 0, c.data)...))
		img, err := g.Texture("/Game/Tex")
		if err != nil {
			t.Fatal(format, err)
		}
		if img.Rect.Dx() != 4 || img.Rect.Dy() != 4 || img.NRGBAAt(3, 3) != c.want {
			t.Errorf("%s: %v of %v, want %v", format, img.NRGBAAt(3, 3), img.Rect, c.want)
		}
	}
	for name, files := range map[string][]file{
		"unknown format": textureAsset("PF_Other", 0, bgra),
		"bulk elsewhere": textureAsset("PF_B8G8R8A8", 0x100, bgra),
		"too short":      textureAsset("PF_B8G8R8A8", 0, bgra[4:]),
	} {
		if _, err := openGame(t, writePak(t, "a.pak", pakKind{}, files...)).Texture("/Game/Tex"); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

func TestLayers(t *testing.T) {
	g := openGame(t, writePak(t, "a.pak", pakKind{hidden: true}, widget()...))
	got, err := g.Layers("/Game/Widget")
	want := []Layer{{"/Game/UI/Texture/Back", 0}, {"/Game/UI/Texture/Badge", 40}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, %v, want %v", got, err, want)
	}
}

// Damaged files must give an error, not a panic.
func TestDamaged(t *testing.T) {
	read := func(files []file) error {
		h, err := parseHeader(files[0].raw)
		if err != nil {
			return err
		}
		packageNames(files[0].raw)
		h.table(files[1].raw).strings()
		h.table(files[1].raw).texture()
		h.table(files[1].raw).layers(files[0].raw)
		_, err = h.table(files[1].raw).rows()
		return err
	}
	for _, files := range [][]file{bigTable(), textTable(), widget(), textureAsset("PF_DXT1", 0, make([]byte, 8))} {
		for n := range files {
			whole := files[n].raw
			for i := range whole {
				files[n].raw = whole[:i]
				if err := read(files); err == nil && n == 1 && files[n].name == "GameProject/Content/Big.uexp" {
					t.Fatalf("a table of %d bytes was accepted", i)
				}
			}
			files[n].raw = whole
			for i, old := range whole {
				for _, v := range []byte{0, 1, 0x7f, 0x80, 0xff} {
					whole[i] = v
					read(files)
				}
				whole[i] = old
			}
		}
	}
	for _, kind := range pakKinds {
		path := writePak(t, "a.pak", kind, oneRow("/Game/A", 1)...)
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		for i, old := range raw {
			for _, v := range []byte{1, 0x7f, 0xff} {
				raw[i] = v
				if err := os.WriteFile(path, raw, 0o600); err != nil {
					t.Fatal(err)
				}
				if g, err := OpenGame([]string{path}, nil); err == nil {
					g.DataTable("/Game/A")
					g.Close()
				}
			}
			raw[i] = old
		}
	}
}
