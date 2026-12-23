package chuni

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"math/big"
	"reflect"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// pyException is a Python exception raised inside a handler. The servlet
// recovers it (like the try/except around the handler call in render_POST)
// and answers with the default error response.
type pyException struct {
	Kind string
	Msg  string
}

func (e pyException) Error() string { return e.Kind + ": " + e.Msg }

// raise panics with a Python-style exception.
func raise(kind, format string, args ...any) {
	panic(pyException{Kind: kind, Msg: fmt.Sprintf(format, args...)})
}

// item is Python's d[k] on a request dict: KeyError when the key is
// missing, TypeError when d is not a dict (nil).
func item(o *jsonx.Obj, k string) any {
	if o == nil {
		raise("TypeError", "object is not subscriptable (key %q)", k)
	}
	v, ok := o.Lookup(k)
	if !ok {
		raise("KeyError", "%q", k)
	}
	return v
}

// itemObj is d[k] where the value must be a dict.
func itemObj(o *jsonx.Obj, k string) *jsonx.Obj { return asDict(item(o, k)) }

// itemList is d[k] where the value is iterated as a list.
func itemList(o *jsonx.Obj, k string) []any { return asIter(item(o, k)) }

// asDict returns v as a dict or raises TypeError.
func asDict(v any) *jsonx.Obj {
	o := jsonx.AsObj(v)
	if o == nil {
		raise("TypeError", "%T is not a dict", v)
	}
	return o
}

// asIter returns v as a list or raises TypeError (iterating None, an int,
// ...). Dicts iterate their keys and strings their characters, like Python.
func asIter(v any) []any {
	switch x := v.(type) {
	case []any:
		return x
	case *jsonx.Obj:
		return jsonx.List(x.Keys())
	case string:
		out := []any{}
		for _, r := range x {
			out = append(out, string(r))
		}
		return out
	}
	if l := jsonx.AsList(v); l != nil {
		return l
	}
	raise("TypeError", "%T object is not iterable", v)
	return nil
}

// index is Python's l[i] on a list value: IndexError / TypeError.
func index(v any, i int) any {
	switch x := v.(type) {
	case []any:
		if i < 0 || i >= len(x) {
			raise("IndexError", "list index out of range")
		}
		return x[i]
	case *jsonx.Obj:
		return item(x, strconv.Itoa(i))
	}
	raise("TypeError", "%T object is not subscriptable", v)
	return nil
}

// pyInt is Python's int(v): ints and bools as they are, floats truncated,
// strings must hold an integer literal. Anything else raises.
func pyInt(v any) int64 {
	switch x := v.(type) {
	case nil:
		raise("TypeError", "int() argument must be a string or a number, not 'NoneType'")
	case bool:
		if x {
			return 1
		}
		return 0
	case int:
		return int64(x)
	case int64:
		return x
	case int32:
		return int64(x)
	case float64:
		if math.IsNaN(x) || math.IsInf(x, 0) {
			raise("ValueError", "cannot convert float %v to integer", x)
		}
		return int64(x)
	case json.Number:
		s := string(x)
		if n, err := strconv.ParseInt(s, 10, 64); err == nil {
			return n
		}
		if strings.ContainsAny(s, ".eE") {
			f, err := strconv.ParseFloat(s, 64)
			if err == nil {
				return int64(f)
			}
		}
		raise("ValueError", "invalid literal for int(): %q", s)
	case string:
		s := strings.ReplaceAll(strings.TrimSpace(x), "_", "")
		if n, err := strconv.ParseInt(s, 10, 64); err == nil && s != "" {
			return n
		}
		raise("ValueError", "invalid literal for int() with base 10: %q", x)
	}
	if n, ok := jsonx.IntOK(v); ok {
		return n
	}
	raise("TypeError", "int() argument must be a string or a number, not %T", v)
	return 0
}

// pyNum reports v as a number for Python comparisons: (value, isNumber).
// bools count as numbers (True == 1).
func pyNum(v any) (*big.Float, bool) {
	switch x := v.(type) {
	case bool:
		if x {
			return big.NewFloat(1), true
		}
		return big.NewFloat(0), true
	case json.Number:
		f, _, err := big.ParseFloat(string(x), 10, 200, big.ToNearestEven)
		if err != nil {
			return nil, false
		}
		return f, true
	case float64:
		if math.IsNaN(x) || math.IsInf(x, 0) {
			return nil, false
		}
		return big.NewFloat(x), true
	case float32:
		return big.NewFloat(float64(x)), true
	case int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64:
		n, _ := jsonx.IntOK(v)
		return new(big.Float).SetPrec(200).SetInt64(n), true
	}
	return nil, false
}

// pyEq is Python's a == b for the JSON-ish values handlers compare: numbers
// compare by value (1 == 1.0 == True), strings by content, a string never
// equals a number.
func pyEq(a, b any) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	if na, ok := pyNum(a); ok {
		if nb, ok := pyNum(b); ok {
			return na.Cmp(nb) == 0
		}
		return false
	}
	if sa, ok := a.(string); ok {
		sb, ok := b.(string)
		return ok && sa == sb
	}
	if _, ok := b.(string); ok {
		return false
	}
	if _, ok := pyNum(b); ok {
		return false
	}
	return string(jsonx.MustMarshal(a)) == string(jsonx.MustMarshal(b))
}

// pyCmp compares two numbers like Python's <, raising TypeError when one
// of them is not a number. It returns -1, 0 or 1.
func pyCmp(a, b any) int {
	na, ok1 := pyNum(a)
	nb, ok2 := pyNum(b)
	if !ok1 || !ok2 {
		if sa, ok := a.(string); ok {
			if sb, ok := b.(string); ok {
				return strings.Compare(sa, sb)
			}
		}
		raise("TypeError", "'<' not supported between instances of %T and %T", a, b)
	}
	return na.Cmp(nb)
}

// pyIn is Python's x in list.
func pyIn(x any, list []any) bool {
	for _, e := range list {
		if pyEq(x, e) {
			return true
		}
	}
	return false
}

// readWtf8 is ChuniBase.read_wtf8: bytes([ord(c) for c in src]).decode("utf-8").
// Raises like Python when src is not a str, has a character above U+00FF or
// does not decode as UTF-8.
func readWtf8(src any) string {
	s, ok := src.(string)
	if !ok {
		raise("TypeError", "%T object is not iterable", src)
	}
	b := make([]byte, 0, len(s))
	for _, r := range s {
		if r > 255 {
			raise("ValueError", "bytes must be in range(0, 256)")
		}
		b = append(b, byte(r))
	}
	if !utf8.Valid(b) {
		raise("UnicodeDecodeError", "'utf-8' codec can't decode bytes")
	}
	return string(b)
}

// tryReadWtf8 runs readWtf8 and reports whether it worked (try/except: pass).
func tryReadWtf8(src any) (out string, ok bool) {
	defer func() {
		if recover() != nil {
			ok = false
		}
	}()
	return readWtf8(src), true
}

// strftime is datetime.strftime(v, layout); raises TypeError when v is not
// a datetime (None).
func strftime(v any, layout string) string {
	t, ok := v.(time.Time)
	if !ok {
		raise("TypeError", "descriptor 'strftime' requires a 'datetime.datetime' object but received %T", v)
	}
	return jsonx.Strftime(t, layout)
}

// asdict is row._asdict(): a copy of the row that can be changed. A nil row
// raises AttributeError like calling a method on None.
func asdict(row *jsonx.Obj) *jsonx.Obj {
	if row == nil {
		raise("AttributeError", "'NoneType' object has no attribute '_asdict'")
	}
	return row.Clone()
}

// pop is dict.pop(k) without a default: KeyError when missing.
func pop(o *jsonx.Obj, keys ...string) {
	for _, k := range keys {
		if o == nil {
			raise("AttributeError", "'NoneType' object has no attribute 'pop'")
		}
		if !o.Has(k) {
			raise("KeyError", "%q", k)
		}
		o.Del(k)
	}
}

// rowGet is row[k] on a database row: TypeError on None.
func rowGet(row *jsonx.Obj, k string) any {
	if row == nil {
		raise("TypeError", "'NoneType' object is not subscriptable")
	}
	return item(row, k)
}

// objList turns []*jsonx.Obj into the []any a response holds.
func objList(l []*jsonx.Obj) []any {
	out := make([]any, len(l))
	for i, o := range l {
		out[i] = o
	}
	return out
}

// pyDumps is json.dumps(v, ensure_ascii=False): Python's ", " and ": "
// separators and string escaping. It fails on values json.dumps could not
// serialise (datetime), where Python raised outside the handler's try block.
func pyDumps(v any) ([]byte, error) {
	var b bytes.Buffer
	if err := pyEncode(&b, v); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}

func pyEncode(b *bytes.Buffer, v any) error {
	switch x := v.(type) {
	case nil:
		b.WriteString("null")
	case *jsonx.Obj:
		if x == nil {
			b.WriteString("null")
			return nil
		}
		b.WriteByte('{')
		var err error
		first := true
		x.Range(func(k string, e any) bool {
			if !first {
				b.WriteString(", ")
			}
			first = false
			pyEncodeString(b, k)
			b.WriteString(": ")
			if err = pyEncode(b, e); err != nil {
				return false
			}
			return true
		})
		if err != nil {
			return err
		}
		b.WriteByte('}')
	case map[string]any:
		return pyEncode(b, jsonx.FromMap(x))
	case []any:
		b.WriteByte('[')
		for i, e := range x {
			if i > 0 {
				b.WriteString(", ")
			}
			if err := pyEncode(b, e); err != nil {
				return err
			}
		}
		b.WriteByte(']')
	case []*jsonx.Obj:
		return pyEncode(b, objList(x))
	case string:
		pyEncodeString(b, x)
	case json.Number:
		b.WriteString(string(x))
	case bool:
		if x {
			b.WriteString("true")
		} else {
			b.WriteString("false")
		}
	case float64:
		b.WriteString(pyFloatJSON(x))
	case float32:
		b.WriteString(pyFloatJSON(float64(x)))
	case time.Time:
		return fmt.Errorf("TypeError: Object of type datetime is not JSON serializable")
	case json.RawMessage:
		v, err := jsonx.Decode(x)
		if err != nil {
			return err
		}
		return pyEncode(b, v)
	default:
		if n, ok := jsonx.IntOK(v); ok && isIntKind(v) {
			b.WriteString(strconv.FormatInt(n, 10))
			return nil
		}
		rv := reflect.ValueOf(v)
		if rv.Kind() == reflect.Slice {
			l := make([]any, rv.Len())
			for i := range l {
				l[i] = rv.Index(i).Interface()
			}
			return pyEncode(b, l)
		}
		raw, err := jsonx.Marshal(v)
		if err != nil {
			return err
		}
		dv, err := jsonx.Decode(raw)
		if err != nil {
			return err
		}
		return pyEncode(b, dv)
	}
	return nil
}

func isIntKind(v any) bool {
	switch v.(type) {
	case int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64:
		return true
	}
	return false
}

func pyFloatJSON(f float64) string {
	switch {
	case math.IsNaN(f):
		return "NaN"
	case math.IsInf(f, 1):
		return "Infinity"
	case math.IsInf(f, -1):
		return "-Infinity"
	}
	return jsonx.PyFloat(f)
}

// pyEncodeString writes a JSON string the way json.dumps(ensure_ascii=False)
// does.
func pyEncodeString(b *bytes.Buffer, s string) {
	b.WriteByte('"')
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch c {
		case '"':
			b.WriteString("\\\"")
		case '\\':
			b.WriteString("\\\\")
		case '\n':
			b.WriteString("\\n")
		case '\r':
			b.WriteString("\\r")
		case '\t':
			b.WriteString("\\t")
		case '\b':
			b.WriteString("\\b")
		case '\f':
			b.WriteString("\\f")
		default:
			if c < 0x20 {
				fmt.Fprintf(b, "\\u%04x", c)
			} else {
				b.WriteByte(c)
			}
		}
	}
	b.WriteByte('"')
}
