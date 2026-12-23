package mai2

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strconv"
	"time"
	"unicode/utf8"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// pyDumps is json.dumps(v, ensure_ascii=False): the default ", " and ": "
// separators (jsonx.Marshal is compact), non-ASCII written as UTF-8.
func pyDumps(v any) []byte {
	var b bytes.Buffer
	pyEncode(&b, v)
	return b.Bytes()
}

func pyEncode(b *bytes.Buffer, v any) {
	switch x := v.(type) {
	case nil:
		b.WriteString("null")
	case *jsonx.Obj:
		if x == nil {
			b.WriteString("null")
			return
		}
		b.WriteByte('{')
		for i, k := range x.Keys() {
			if i > 0 {
				b.WriteString(", ")
			}
			pyString(b, k)
			b.WriteString(": ")
			pyEncode(b, x.Get(k))
		}
		b.WriteByte('}')
	case map[string]any:
		pyEncode(b, jsonx.FromMap(x))
	case []any:
		b.WriteByte('[')
		for i, e := range x {
			if i > 0 {
				b.WriteString(", ")
			}
			pyEncode(b, e)
		}
		b.WriteByte(']')
	case []*jsonx.Obj:
		b.WriteByte('[')
		for i, e := range x {
			if i > 0 {
				b.WriteString(", ")
			}
			pyEncode(b, e)
		}
		b.WriteByte(']')
	case []int64:
		pyEncode(b, jsonx.List(x))
	case []string:
		pyEncode(b, jsonx.List(x))
	case string:
		pyString(b, x)
	case json.Number:
		b.WriteString(string(x))
	case bool:
		if x {
			b.WriteString("true")
		} else {
			b.WriteString("false")
		}
	case int:
		b.WriteString(strconv.FormatInt(int64(x), 10))
	case int32:
		b.WriteString(strconv.FormatInt(int64(x), 10))
	case int64:
		b.WriteString(strconv.FormatInt(x, 10))
	case uint64:
		b.WriteString(strconv.FormatUint(x, 10))
	case float32:
		b.WriteString(jsonx.PyFloat(float64(x)))
	case float64:
		b.WriteString(jsonx.PyFloat(x))
	case time.Time:
		// json.dumps raises TypeError on a datetime.
		raise("TypeError", "Object of type datetime is not JSON serializable")
	case json.RawMessage:
		b.Write(x)
	default:
		raw, err := jsonx.Marshal(x)
		if err != nil {
			raise("TypeError", "Object of type %T is not JSON serializable", x)
		}
		b.Write(raw)
	}
}

const hexDigits = "0123456789abcdef"

// pyString writes s the way json's py_encode_basestring does.
func pyString(b *bytes.Buffer, s string) {
	b.WriteByte('"')
	for i := 0; i < len(s); {
		c := s[i]
		if c < utf8.RuneSelf {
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
					b.WriteString("\\u00")
					b.WriteByte(hexDigits[c>>4])
					b.WriteByte(hexDigits[c&0xf])
				} else {
					b.WriteByte(c)
				}
			}
			i++
			continue
		}
		_, n := utf8.DecodeRuneInString(s[i:])
		b.WriteString(s[i : i+n])
		i += n
	}
	b.WriteByte('"')
}

// pyException emulates a Python exception escaping a handler. The servlet
// recovers it and answers with the same error body the Python try/except
// produced.
type pyException struct {
	Kind string
	Msg  string
}

func (e pyException) Error() string { return e.Kind + ": " + e.Msg }

func raise(kind, format string, args ...any) {
	panic(pyException{Kind: kind, Msg: fmt.Sprintf(format, args...)})
}

// need is data["key"]: a missing key (or a None dict) raises.
func need(o *jsonx.Obj, k string) any {
	if o == nil {
		raise("TypeError", "'NoneType' object is not subscriptable")
	}
	v, ok := o.Lookup(k)
	if !ok {
		raise("KeyError", "'%s'", k)
	}
	return v
}

// needObj is data["key"] used as a dict.
func needObj(o *jsonx.Obj, k string) *jsonx.Obj {
	v := need(o, k)
	x, ok := v.(*jsonx.Obj)
	if !ok || x == nil {
		raise("TypeError", "%s is not a dict", k)
	}
	return x
}

// needList is data["key"] used as a list.
func needList(o *jsonx.Obj, k string) []any {
	v := need(o, k)
	x, ok := v.([]any)
	if !ok {
		raise("TypeError", "%s is not a list", k)
	}
	return x
}

// needInt is int(data["key"]).
func needInt(o *jsonx.Obj, k string) int64 {
	return pyInt(need(o, k))
}

// getDef is data.get(key, def).
func getDef(o *jsonx.Obj, k string, def any) any {
	if o == nil {
		raise("AttributeError", "'NoneType' object has no attribute 'get'")
	}
	if v, ok := o.Lookup(k); ok {
		return v
	}
	return def
}

// pyInt is int(v): raises for None or a non-numeric string. Like Python,
// int("1.5") raises while int(1.5) truncates.
func pyInt(v any) int64 {
	switch x := v.(type) {
	case nil:
		raise("TypeError", "int() argument must be a string, a bytes-like object or a real number, not 'NoneType'")
	case string:
		n, err := strconv.ParseInt(trimSpace(x), 10, 64)
		if err != nil {
			raise("ValueError", "invalid literal for int() with base 10: '%s'", x)
		}
		return n
	case json.Number:
		if n, err := strconv.ParseInt(string(x), 10, 64); err == nil {
			return n
		}
		f, err := strconv.ParseFloat(string(x), 64)
		if err != nil {
			raise("ValueError", "invalid number %s", string(x))
		}
		return int64(f)
	case *jsonx.Obj, []any:
		raise("TypeError", "int() argument must be a string, a bytes-like object or a real number")
	}
	n, ok := jsonx.IntOK(v)
	if !ok {
		raise("TypeError", "int() argument must be a string, a bytes-like object or a real number, not %T", v)
	}
	return n
}

func trimSpace(s string) string { return string(bytes.TrimSpace([]byte(s))) }

// asObj is a list element used as a dict.
func asObj(v any) *jsonx.Obj {
	x, ok := v.(*jsonx.Obj)
	if !ok || x == nil {
		raise("TypeError", "list element is not a dict")
	}
	return x
}

// first is lst[0] for a list of dicts.
func first(l []any) *jsonx.Obj {
	if len(l) == 0 {
		raise("IndexError", "list index out of range")
	}
	return asObj(l[0])
}

// pyLen is len(v) for a value that must be a list (len(None) raises).
func pyLen(v any) int {
	switch x := v.(type) {
	case []any:
		return len(x)
	case *jsonx.Obj:
		if x != nil {
			return x.Len()
		}
	case string:
		return utf8.RuneCountInString(x)
	}
	raise("TypeError", "object of type '%T' has no len()", v)
	return 0
}

// pyEq is Python == for the JSON-ish values compared in the handlers.
func pyEq(a, b any) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	ai, aok := numVal(a)
	bi, bok := numVal(b)
	if aok && bok {
		return ai == bi
	}
	as, aok := a.(string)
	bs, bok := b.(string)
	if aok && bok {
		return as == bs
	}
	return false
}

func numVal(v any) (float64, bool) {
	switch v.(type) {
	case string, nil, *jsonx.Obj, []any:
		return 0, false
	}
	if n, ok := jsonx.IntOK(v); ok {
		if f, isF := v.(float64); isF {
			return f, true
		}
		if jn, isN := v.(json.Number); isN {
			f, _ := strconv.ParseFloat(string(jn), 64)
			return f, true
		}
		return float64(n), true
	}
	return 0, false
}
