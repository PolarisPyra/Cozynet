package mai2

import (
	"context"
	"encoding/base64"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// uid is data["userId"] converted for a DB query.
func uid(data *jsonx.Obj) int64 { return pyInt(need(data, "userId")) }

// popKey is dict.pop(k) without a default: a missing key raises KeyError.
func popKey(o *jsonx.Obj, keys ...string) *jsonx.Obj {
	for _, k := range keys {
		if !o.Has(k) {
			raise("KeyError", "'%s'", k)
		}
		o.Del(k)
	}
	return o
}

// asdict is row._asdict() with the listed columns popped.
func asdict(r db.Row, drop ...string) *jsonx.Obj {
	return popKey(r.Clone(), drop...)
}

// pyStrftime is datetime.strftime(v, f); v must be a datetime.
func pyStrftime(v any, f string) string {
	t, ok := v.(time.Time)
	if !ok {
		raise("TypeError", "descriptor 'strftime' for 'datetime.datetime' objects doesn't apply to a '%T' object", v)
	}
	return jsonx.Strftime(t, f)
}

// floorDiv and floorMod are Python's // and % for ints.
func floorDiv(a, b int64) int64 {
	q := a / b
	if (a%b != 0) && ((a < 0) != (b < 0)) {
		q--
	}
	return q
}

func floorMod(a, b int64) int64 { return a - floorDiv(a, b)*b }

// rowsList turns rows into a JSON list.
func rowsList(rows []*jsonx.Obj) []any {
	out := make([]any, 0, len(rows))
	for _, r := range rows {
		out = append(out, r)
	}
	return out
}

// head is rows[:n] (Python slicing clamps; a negative n counts from the end).
func head(rows []db.Row, n int64) []db.Row {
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

// pyStr is a value that must be a str (str methods on anything else raise).
func pyStr(v any) string {
	s, ok := v.(string)
	if !ok {
		raise("AttributeError", "'%T' object has no attribute 'replace'", v)
	}
	return s
}

var dtRe = regexp.MustCompile(`^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{1,2}):(\d{1,2})(?:\.(\d{1,6}))?$`)

// strptimeDT is datetime.strptime(s, "%Y-%m-%d %H:%M:%S" + suffix) for the
// suffixes the handlers use: "", ".%f" and ".0". It raises ValueError on a
// mismatch like Python. The result is a naive (local) time.
func strptimeDT(v any, suffix string) time.Time {
	s, ok := v.(string)
	if !ok {
		raise("TypeError", "strptime() argument 1 must be str, not %T", v)
	}
	m := dtRe.FindStringSubmatch(s)
	bad := m == nil
	if !bad {
		switch suffix {
		case "":
			bad = m[7] != "" || strings.HasSuffix(s, ".")
		case ".0":
			bad = m[7] != "0"
		case ".%f":
			bad = m[7] == ""
		}
	}
	if bad {
		raise("ValueError", "time data '%s' does not match format '%%Y-%%m-%%d %%H:%%M:%%S%s'", s, suffix)
	}
	n := func(i int) int { x, _ := strconv.Atoi(m[i]); return x }
	ns := 0
	if m[7] != "" {
		us, _ := strconv.Atoi(m[7] + strings.Repeat("0", 6-len(m[7])))
		ns = us * 1000
	}
	mon, day, hr, mi, sec := n(2), n(3), n(4), n(5), n(6)
	if mon < 1 || mon > 12 || day < 1 || day > 31 || hr > 23 || mi > 59 || sec > 61 {
		raise("ValueError", "time data '%s' does not match format", s)
	}
	t := time.Date(n(1), time.Month(mon), day, hr, mi, sec, ns, time.Local)
	if t.Day() != day {
		raise("ValueError", "day is out of range for month")
	}
	return t
}

// b64decode is base64.b64decode without validate: characters outside the
// alphabet are discarded, bad padding raises binascii.Error.
func b64decode(v any) []byte {
	s := jsonx.ToStr(v)
	var sb strings.Builder
	for _, c := range s {
		if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '+' || c == '/' || c == '=' {
			sb.WriteRune(c)
		}
	}
	b, err := base64.StdEncoding.DecodeString(sb.String())
	if err != nil {
		raise("binascii.Error", "Incorrect padding")
	}
	return b
}

// selfCall calls the handler named goName on the outermost version object,
// the way self.handle_xxx(...) dispatches virtually in Python.
func selfCall(ctx context.Context, self any, goName string, data *jsonx.Obj) any {
	h, ok := title.FindHandler(self, goName)
	if !ok {
		raise("AttributeError", "object has no attribute '%s'", goName)
	}
	return h(ctx, data)
}
