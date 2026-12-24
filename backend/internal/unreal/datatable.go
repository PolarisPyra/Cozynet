package unreal

import (
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
)

// Row is a row of a DataTable.
type Row struct {
	Name   string
	Values map[string]any // int64, float64, string, bool, Color, []Row, or a struct's own values
}

// Color is a linear RGBA color.
type Color [4]float32

// Int is a number, 0 when the row has none by that name.
func (r Row) Int(name string) int64 { n, _ := r.Values[name].(int64); return n }

// Str is a text, a name, an enum value (EType::Value) or the package of an
// object (/Game/...), "" when the row has none by that name.
func (r Row) Str(name string) string { s, _ := r.Values[name].(string); return s }

// Struct is a struct as a row, without values when the row has none by that name.
func (r Row) Struct(name string) Row {
	v, _ := r.Values[name].(map[string]any)
	return Row{Name: r.Name, Values: v}
}

// Rows is an array of structs.
func (r Row) Rows(name string) []Row { rows, _ := r.Values[name].([]Row); return rows }

// Blueprint structs add an index and a GUID to their property names.
var reSuffix = regexp.MustCompile(`_\d+_[0-9A-F]{32}$`)

// rows reads a DataTable.
func (t *table) rows() ([]Row, error) {
	t.properties() // of the table itself
	t.guid()
	var rows []Row
	for n := t.count(16); n > 0 && t.err == nil; n-- {
		rows = append(rows, Row{Name: t.name(), Values: t.properties()})
	}
	return rows, t.end()
}

// strings reads a string table.
func (t *table) strings() (map[string]string, error) {
	t.properties()
	t.guid()
	t.str() // namespace
	texts := map[string]string{}
	for n := t.count(8); n > 0 && t.err == nil; n-- {
		key := t.str()
		texts[key] = t.str()
	}
	t.skip(4) // meta data, only in the editor
	return texts, t.end()
}

// guid skips the GUID an object may have after its properties.
func (t *table) guid() {
	if t.u32() != 0 {
		t.skip(16)
	}
}

// end checks that everything was read, up to the magic number.
func (t *table) end() error {
	if t.err == nil && t.pos != len(t.b)-4 {
		return fmt.Errorf("%d bytes were not read", len(t.b)-4-t.pos)
	}
	return t.err
}

// header is what a .uasset says about its .uexp.
type header struct {
	names              []string
	objects            []string // imports: the package each is in
	exports, exportsAt int
	size               int // of the .uasset, where the .uexp starts
}

func parseHeader(raw []byte) (*header, error) {
	r := reader{b: raw}
	if r.u32() != assetMagic {
		return nil, errors.New("not an Unreal asset")
	}
	r.skip(16)               // versions
	r.skip(20 * r.count(20)) // custom versions
	r.skip(4)                // header size
	r.str()                  // folder
	r.skip(4)                // flags
	names, namesAt := r.i32(), r.i32()
	r.skip(8) // texts
	h := &header{exports: r.i32(), exportsAt: r.i32(), size: len(raw)}
	imports, importsAt := r.i32(), r.i32()
	if r.err != nil {
		return nil, r.err
	}
	r.pos = 0
	r.skip(namesAt)
	for ; names > 0 && r.err == nil; names-- {
		h.names = append(h.names, r.str())
		r.skip(4) // hashes
	}
	if r.err != nil {
		return nil, r.err
	}
	t := h.table(raw)
	t.skip(importsAt)
	var outer []int
	for ; imports > 0 && t.err == nil; imports-- {
		t.skip(16) // class
		outer = append(outer, -t.i32()-1)
		h.objects = append(h.objects, t.name())
	}
	for i := range h.objects { // the outermost object is the package
		at := i
		for range 8 {
			if o := outer[at]; o >= 0 && o < len(outer) {
				at = o
			}
		}
		if outer[at] == -1 {
			outer[i] = -1 // so that the ones inside this one stop here
			h.objects[i] = h.objects[at]
		}
	}
	return h, t.err
}

func (h *header) table(body []byte) *table { return &table{reader{b: body}, h} }

type table struct {
	reader
	*header
}

// stringRef is a text in a string table.
type stringRef struct{ table, key string }

// objectRef is an object in the same package, by its index in the exports.
type objectRef int

// name is an FName: an index into the names and a number (0 for none).
func (t *table) name() string {
	i, n := t.i32(), t.i32()
	if i < 0 || i >= len(t.names) {
		t.take(-1)
		return ""
	}
	if n > 0 {
		return fmt.Sprintf("%s_%d", t.names[i], n-1)
	}
	return t.names[i]
}

// properties reads tagged properties up to the one named None.
func (t *table) properties() map[string]any {
	out := map[string]any{}
	for t.err == nil {
		name := t.name()
		if name == "None" || t.err != nil {
			break
		}
		kind, size := t.name(), t.i32()
		t.skip(4) // array index
		inner, flag := "", false
		switch kind {
		case "BoolProperty":
			flag = t.u8() != 0
		case "ByteProperty", "EnumProperty", "ArrayProperty", "SetProperty":
			inner = t.name()
		case "StructProperty":
			inner = t.name()
			t.skip(16) // GUID
		case "MapProperty":
			t.skip(8 + 8) // key and value type
		}
		if t.u8() != 0 {
			t.skip(16) // property GUID
		}
		// The size is known, so a value that is not understood does no harm.
		v := t.header.table(t.take(size))
		var value any
		switch kind {
		case "BoolProperty":
			value = flag
		case "IntProperty":
			value = int64(v.i32())
		case "FloatProperty":
			value = float64(math.Float32frombits(v.u32()))
		case "Int64Property":
			value = v.i64()
		case "UInt32Property":
			value = int64(v.u32())
		case "StrProperty":
			value = v.str()
		case "NameProperty", "EnumProperty":
			value = v.name()
		case "ByteProperty":
			if value = int64(v.u8()); inner != "None" {
				v.pos = 0
				value = v.name()
			}
		case "TextProperty":
			value = v.text()
		case "ObjectProperty":
			switch i := v.i32(); {
			case i > 0:
				value = objectRef(i - 1)
			case i < 0 && -i <= len(t.objects):
				value = t.objects[-i-1]
			}
		case "SoftObjectProperty":
			pkg, _, _ := strings.Cut(v.name(), ".")
			value = pkg
		case "ArrayProperty":
			if inner == "StructProperty" {
				value = v.structs()
			}
		case "StructProperty":
			value = v.structure(inner, size)
		}
		if value != nil && v.err == nil {
			out[reSuffix.ReplaceAllString(name, "")] = value
		}
	}
	return out
}

// structure is a struct as its properties, or a color. The engine's other
// structs have no names inside and are left out.
func (t *table) structure(kind string, size int) any {
	if kind == "LinearColor" {
		var c Color
		for i := range c {
			c[i] = math.Float32frombits(t.u32())
		}
		return c
	}
	if fields := t.properties(); t.pos == size {
		return fields
	}
	return nil
}

// structs is an array of structs with properties.
func (t *table) structs() any {
	n := t.count(8)
	t.skip(8 + 8 + 4 + 4) // name, type, size, array index
	kind := t.name()
	t.skip(16) // GUID
	if t.u8() != 0 {
		t.skip(16)
	}
	if kind == "LinearColor" || n == 0 {
		return nil
	}
	rows := make([]Row, 0, n)
	for ; n > 0 && t.err == nil; n-- {
		rows = append(rows, Row{Values: t.properties()})
	}
	if t.pos != len(t.b) {
		return nil
	}
	return rows
}

// text is an FText: the source text, or where it is.
func (t *table) text() any {
	t.skip(4) // flags
	switch int8(t.u8()) {
	case -1:
		if t.u32() == 0 {
			return ""
		}
	case 0:
		t.str() // namespace
		t.str() // key
	case 11:
		table, _, _ := strings.Cut(t.name(), ".")
		return stringRef{table, t.str()}
	default:
		return nil
	}
	return t.str()
}
