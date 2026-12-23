package ongeki

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// This file holds the small pieces of Python semantics the handlers rely
// on: equality across number types, the TypeErrors of int operations on
// other types, container membership and iteration, and json.dumps.

// typeError is a Python TypeError raised by a handler.
type typeError string

func (t typeError) Error() string { return string(t) }

// pyNum classifies a value as a Python number: ints (and bools, which are
// ints in Python) give isInt, floats give f. ok is false for anything else.
func pyNum(v any) (i int64, f float64, isInt, ok bool) {
	switch x := v.(type) {
	case bool:
		if x {
			return 1, 1, true, true
		}
		return 0, 0, true, true
	case int:
		return int64(x), float64(x), true, true
	case int32:
		return int64(x), float64(x), true, true
	case int64:
		return x, float64(x), true, true
	case float32:
		return 0, float64(x), false, true
	case float64:
		return 0, x, false, true
	case json.Number:
		if n, err := strconv.ParseInt(string(x), 10, 64); err == nil {
			return n, float64(n), true, true
		}
		if fl, err := strconv.ParseFloat(string(x), 64); err == nil {
			return 0, fl, false, true
		}
	}
	return 0, 0, false, false
}

// pyEq is Python's == for the scalar values requests and rows carry.
func pyEq(a, b any) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	ai, af, aInt, aok := pyNum(a)
	bi, bf, bInt, bok := pyNum(b)
	if aok && bok {
		if aInt && bInt {
			return ai == bi
		}
		return af == bf
	}
	if aok || bok {
		return false
	}
	as, aStr := a.(string)
	bs, bStr := b.(string)
	if aStr && bStr {
		return as == bs
	}
	if aStr || bStr {
		return false
	}
	if at, ok := a.(time.Time); ok {
		if bt, ok := b.(time.Time); ok {
			return at.Equal(bt)
		}
		return false
	}
	return reflect.DeepEqual(a, b)
}

// pyInt is a value used where Python needs an int (x & mask, range(x),
// x + 1 into a LIMIT): ints and bools pass, anything else raises TypeError.
func pyInt(v any, op string) int64 {
	i, _, isInt, ok := pyNum(v)
	if !ok || !isInt {
		panic(typeError(fmt.Sprintf("unsupported operand type(s) for %s: '%s' and 'int'", op, pyTypeName(v))))
	}
	return i
}

// pyAdd is a + b for numbers (str + str concatenates); other mixes raise.
func pyAdd(a, b any) any {
	ai, af, aInt, aok := pyNum(a)
	bi, bf, bInt, bok := pyNum(b)
	if aok && bok {
		if aInt && bInt {
			return ai + bi
		}
		return af + bf
	}
	if as, ok := a.(string); ok {
		if bs, ok := b.(string); ok {
			return as + bs
		}
	}
	panic(typeError(fmt.Sprintf("unsupported operand type(s) for +: '%s' and '%s'", pyTypeName(a), pyTypeName(b))))
}

// pyLess is a < b for numbers; other types raise TypeError.
func pyLess(a, b any) bool {
	ai, af, aInt, aok := pyNum(a)
	bi, bf, bInt, bok := pyNum(b)
	if !aok || !bok {
		panic(typeError(fmt.Sprintf("'<' not supported between instances of '%s' and '%s'", pyTypeName(a), pyTypeName(b))))
	}
	if aInt && bInt {
		return ai < bi
	}
	return af < bf
}

func pyTypeName(v any) string {
	switch x := v.(type) {
	case nil:
		return "NoneType"
	case bool:
		return "bool"
	case string:
		return "str"
	case *jsonx.Obj:
		return "dict"
	case []any:
		return "list"
	case time.Time:
		return "datetime.datetime"
	case pyCoroutine:
		return "coroutine"
	case json.Number:
		if _, err := strconv.ParseInt(string(x), 10, 64); err == nil {
			return "int"
		}
		return "float"
	case float32, float64:
		return "float"
	case int, int32, int64:
		return "int"
	}
	return fmt.Sprintf("%T", v)
}

// pyLen is len(v); len(None) and len(int) raise TypeError.
func pyLen(v any) int {
	switch x := v.(type) {
	case []any:
		return len(x)
	case []*jsonx.Obj:
		return len(x)
	case *jsonx.Obj:
		if x != nil {
			return x.Len()
		}
	case string:
		return utf8.RuneCountInString(x)
	}
	panic(typeError(fmt.Sprintf("object of type '%s' has no len()", pyTypeName(v))))
}

// pyIn is "key in container" for a string key.
func pyIn(key string, c any) bool {
	switch x := c.(type) {
	case *jsonx.Obj:
		if x != nil {
			return x.Has(key)
		}
	case []any:
		for _, e := range x {
			if pyEq(e, key) {
				return true
			}
		}
		return false
	case string:
		return strings.Contains(x, key)
	}
	panic(typeError(fmt.Sprintf("argument of type '%s' is not iterable", pyTypeName(c))))
}

// pyItem is container[key] for a string key: dicts raise KeyError, other
// types TypeError.
func pyItem(c any, key string) any {
	if o, ok := c.(*jsonx.Obj); ok && o != nil {
		return mustGet(o, key)
	}
	panic(typeError(fmt.Sprintf("'%s' object is not subscriptable by str", pyTypeName(c))))
}

// pyFirst is v[0].
func pyFirst(v any) any {
	switch x := v.(type) {
	case []any:
		if len(x) > 0 {
			return x[0]
		}
		panic(typeError("list index out of range"))
	case string:
		if x != "" {
			r, _ := utf8.DecodeRuneInString(x)
			return string(r)
		}
		panic(typeError("string index out of range"))
	case *jsonx.Obj:
		if x != nil {
			panic(keyError("0"))
		}
	}
	panic(typeError(fmt.Sprintf("'%s' object is not subscriptable", pyTypeName(v))))
}

// pyIter is "for x in v": lists give their items, dicts their keys,
// strings their characters; anything else raises TypeError.
func pyIter(v any) []any {
	switch x := v.(type) {
	case []any:
		return x
	case []*jsonx.Obj:
		return jsonx.List(x)
	case *jsonx.Obj:
		if x != nil {
			return jsonx.List(x.Keys())
		}
	case string:
		out := []any{}
		for _, r := range x {
			out = append(out, string(r))
		}
		return out
	}
	panic(typeError(fmt.Sprintf("'%s' object is not iterable", pyTypeName(v))))
}

// asDict is a value a put_* method uses as a dict (item assignment,
// **spread); anything else raises TypeError there.
func asDict(v any) *jsonx.Obj {
	if o, ok := v.(*jsonx.Obj); ok && o != nil {
		return o
	}
	panic(typeError(fmt.Sprintf("'%s' object does not support item assignment", pyTypeName(v))))
}

// asDicts is a list of dicts for the put_* methods that take one.
func asDicts(v any) []*jsonx.Obj {
	items := pyIter(v)
	out := make([]*jsonx.Obj, len(items))
	for i, e := range items {
		out[i] = asDict(e)
	}
	return out
}

// rowList is "[dict(r) without keys for r in rows]": every row is cloned
// and the keys popped in order (a missing key raises KeyError like
// dict.pop).
func rowList(rows []*jsonx.Obj, pop ...string) []any {
	out := make([]any, 0, len(rows))
	for _, r := range rows {
		out = append(out, stripRow(r, pop...))
	}
	return out
}

// stripRow is tmp = row._asdict(); tmp.pop(k) for each k.
func stripRow(r *jsonx.Obj, pop ...string) *jsonx.Obj {
	if r == nil {
		panic(typeError("'NoneType' object has no attribute '_asdict'"))
	}
	t := r.Clone()
	for _, k := range pop {
		mustPop(t, k)
	}
	return t
}

// pyHead is rows[:n] with Python slice semantics for negative n.
func pyHead[T any](rows []T, n int64) []T {
	if n < 0 {
		n += int64(len(rows))
		if n < 0 {
			n = 0
		}
	}
	if n > int64(len(rows)) {
		n = int64(len(rows))
	}
	return rows[:n]
}

// rowTime is a row's datetime column for strftime; None and other types
// raise TypeError like datetime.strftime(None, ...).
func rowTime(v any) time.Time {
	if t, ok := v.(time.Time); ok {
		return t
	}
	panic(typeError(fmt.Sprintf("descriptor 'strftime' for 'datetime.date' objects doesn't apply to a '%s' object", pyTypeName(v))))
}

// pyDumps is json.dumps(v, ensure_ascii=False): Python's ", " and ": "
// separators. Values json.dumps cannot serialise (datetime, a coroutine)
// are an error, which the servlet answers with a 500 like the uncaught
// TypeError did.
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
			err = pyEncode(b, e)
			return err == nil
		})
		if err != nil {
			return err
		}
		b.WriteByte('}')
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
		return pyEncode(b, jsonx.List(x))
	case string:
		pyEncodeString(b, x)
	case json.Number:
		// json.loads made an int or a float of it; floats print in
		// Python's repr (1.50 -> 1.5).
		if strings.ContainsAny(string(x), ".eE") {
			if f, err := strconv.ParseFloat(string(x), 64); err == nil {
				b.WriteString(pyFloatJSON(f))
				return nil
			}
		}
		b.WriteString(string(x))
	case bool:
		if x {
			b.WriteString("true")
		} else {
			b.WriteString("false")
		}
	case int:
		b.WriteString(strconv.Itoa(x))
	case int32:
		b.WriteString(strconv.FormatInt(int64(x), 10))
	case int64:
		b.WriteString(strconv.FormatInt(x, 10))
	case float32:
		b.WriteString(pyFloatJSON(float64(x)))
	case float64:
		b.WriteString(pyFloatJSON(x))
	default:
		return typeError(fmt.Sprintf("Object of type %s is not JSON serializable", pyTypeName(v)))
	}
	return nil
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

// pyEncodeString writes a string the way json.dumps(ensure_ascii=False)
// does (only quotes, backslashes and control characters are escaped).
func pyEncodeString(b *bytes.Buffer, s string) {
	b.WriteByte('"')
	for _, r := range s {
		switch r {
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
			if r < 0x20 {
				fmt.Fprintf(b, "\\u%04x", r)
			} else {
				b.WriteRune(r)
			}
		}
	}
	b.WriteByte('"')
}
