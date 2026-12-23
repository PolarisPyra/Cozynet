package allnet

import (
	"bytes"
	"compress/flate"
	"compress/zlib"
	"encoding/base64"
	"errors"
	"io"
	"math"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// parseQsl is dict(urllib.parse.parse_qsl(qs)): "&"-separated pairs, "+" as
// space, percent-decoding with invalid UTF-8 replaced, pairs without "=" or
// with an empty value dropped. A repeated key keeps its first position and
// the last value, like a dict built from the pairs.
func parseQsl(qs string) *jsonx.Obj {
	out := jsonx.New()
	for _, part := range strings.Split(qs, "&") {
		if part == "" {
			continue
		}
		k, v, ok := strings.Cut(part, "=")
		if !ok || v == "" {
			continue
		}
		out.Set(unquote(strings.ReplaceAll(k, "+", " ")), unquote(strings.ReplaceAll(v, "+", " ")))
	}
	return out
}

// reqToDict is allnet_req_to_dict / billing_req_to_dict after decoding:
// one dict per "\r\n" separated section.
func reqToDict(data string) []*jsonx.Obj {
	sections := strings.Split(data, "\r\n")
	out := make([]*jsonx.Obj, len(sections))
	for i, s := range sections {
		out[i] = parseQsl(s)
	}
	return out
}

func unhex(c byte) (byte, bool) {
	switch {
	case c >= '0' && c <= '9':
		return c - '0', true
	case c >= 'a' && c <= 'f':
		return c - 'a' + 10, true
	case c >= 'A' && c <= 'F':
		return c - 'A' + 10, true
	}
	return 0, false
}

// unquote is urllib.parse.unquote (utf-8, errors="replace"): valid %XX
// escapes become bytes, anything else is kept as is.
func unquote(s string) string {
	if !strings.Contains(s, "%") {
		return s
	}
	var b []byte
	for i := 0; i < len(s); i++ {
		if s[i] == '%' && i+2 < len(s) {
			h, ok1 := unhex(s[i+1])
			l, ok2 := unhex(s[i+2])
			if ok1 && ok2 {
				b = append(b, h<<4|l)
				i += 2
				continue
			}
		}
		b = append(b, s[i])
	}
	return decodeReplace(b)
}

// decodeReplace decodes UTF-8 with one U+FFFD per invalid byte.
func decodeReplace(b []byte) string {
	if utf8.Valid(b) {
		return string(b)
	}
	var sb strings.Builder
	for len(b) > 0 {
		r, n := utf8.DecodeRune(b)
		if r == utf8.RuneError && n <= 1 {
			sb.WriteRune(utf8.RuneError)
			b = b[1:]
			continue
		}
		sb.Write(b[:n])
		b = b[n:]
	}
	return sb.String()
}

// encodeUnquoted is urllib.parse.unquote(urllib.parse.urlencode(d)) over the
// non-None values: str() of each key and value joined with "=" and "&".
// quote_plus followed by unquote leaves everything as it was except spaces,
// which stay "+".
func encodeUnquoted(o *jsonx.Obj) string {
	var parts []string
	o.Range(func(k string, v any) bool {
		if v == nil {
			return true
		}
		parts = append(parts, strings.ReplaceAll(k, " ", "+")+"="+strings.ReplaceAll(jsonx.ToStr(v), " ", "+"))
		return true
	})
	return strings.Join(parts, "&")
}

// b64decodeLoose is base64.b64decode without validate: characters outside
// the alphabet are discarded before decoding.
func b64decodeLoose(data []byte) ([]byte, error) {
	clean := make([]byte, 0, len(data))
	for _, c := range data {
		if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '+' || c == '/' || c == '=' {
			clean = append(clean, c)
		}
	}
	// binascii stops at the first complete padded quantum.
	if i := bytes.IndexByte(clean, '='); i >= 0 {
		end := i
		for end < len(clean) && clean[end] == '=' {
			end++
		}
		clean = clean[:end]
	}
	out, err := base64.StdEncoding.DecodeString(string(clean))
	if err != nil {
		return nil, errors.New("Incorrect padding")
	}
	return out, nil
}

// FromDfi is AllnetServlet.from_dfi: base64, then zlib.
func FromDfi(data []byte) (string, error) {
	zipped, err := b64decodeLoose(data)
	if err != nil {
		return "", err
	}
	zr, err := zlib.NewReader(bytes.NewReader(zipped))
	if err != nil {
		return "", err
	}
	out, err := httpx.ReadLimited(zr)
	if err != nil {
		return "", err
	}
	if !utf8.Valid(out) {
		return "", errors.New("'utf-8' codec can't decode bytes")
	}
	return string(out), nil
}

// ToDfi is AllnetServlet.to_dfi: zlib (level 6, like zlib.compress), then
// base64.
func ToDfi(data string) []byte {
	var buf bytes.Buffer
	zw, _ := zlib.NewWriterLevel(&buf, 6)
	_, _ = zw.Write([]byte(data))
	_ = zw.Close()
	out := make([]byte, base64.StdEncoding.EncodedLen(buf.Len()))
	base64.StdEncoding.Encode(out, buf.Bytes())
	return out
}

// inflateRaw is zlib.decompressobj(-zlib.MAX_WBITS).decompress(data): a raw
// deflate stream; a truncated stream gives what could be decoded, data
// after the end of the stream is ignored.
func inflateRaw(data []byte) ([]byte, error) {
	fr := flate.NewReader(bytes.NewReader(data))
	defer fr.Close()
	out, err := httpx.ReadLimited(fr)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return nil, err
	}
	return out, nil
}

// pyInt is Python int(str): optional whitespace, sign and underscores
// between digits.
func pyInt(s string) (int64, bool) {
	s = strings.TrimSpace(s)
	if s == "" || strings.HasPrefix(s, "_") || strings.HasSuffix(s, "_") || strings.Contains(s, "__") {
		return 0, false
	}
	t := strings.TrimLeft(s, "+-")
	if len(s)-len(t) > 1 || strings.HasPrefix(t, "_") {
		return 0, false
	}
	n, err := strconv.ParseInt(strings.ReplaceAll(s, "_", ""), 10, 64)
	return n, err == nil
}

// pyFloat is Python float(str).
func pyFloat(s string) (float64, bool) {
	s = strings.TrimSpace(s)
	l := strings.ToLower(strings.TrimLeft(s, "+-"))
	if s == "" || strings.HasPrefix(l, "0x") || strings.Contains(s, "__") || strings.HasPrefix(s, "_") || strings.HasSuffix(s, "_") {
		return 0, false
	}
	switch l {
	case "inf", "infinity", "nan":
	default:
		for _, c := range l {
			if !(c >= '0' && c <= '9') && c != '.' && c != 'e' && c != '+' && c != '-' && c != '_' {
				return 0, false
			}
		}
	}
	f, err := strconv.ParseFloat(strings.ReplaceAll(s, "_", ""), 64)
	if err != nil {
		var ne *strconv.NumError
		if errors.As(err, &ne) && ne.Err == strconv.ErrRange {
			return f, true
		}
		return 0, false
	}
	return f, true
}

// float5Str is float5.to_str: "%.{2 - int(log10(f)) + 1}f" % f. ok is false
// where Python raised (f <= 0, or a negative precision).
func float5Str(f float64) (string, bool) {
	if f <= 0 || math.IsNaN(f) || math.IsInf(f, 0) {
		return "", false
	}
	prec := 2 - int(math.Trunc(math.Log10(f))) + 1
	if prec < 0 {
		return "", false
	}
	return strconv.FormatFloat(f, 'f', prec, 64), true
}

// pyRepr is a rough repr() for log lines.
func pyRepr(v any) string {
	switch x := v.(type) {
	case nil:
		return "None"
	case string:
		return "'" + strings.ReplaceAll(strings.ReplaceAll(x, "\\", "\\\\"), "'", "\\'") + "'"
	case *jsonx.Obj:
		var parts []string
		x.Range(func(k string, v any) bool {
			parts = append(parts, pyRepr(k)+": "+pyRepr(v))
			return true
		})
		return "{" + strings.Join(parts, ", ") + "}"
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			parts[i] = pyRepr(e)
		}
		return "[" + strings.Join(parts, ", ") + "]"
	}
	return jsonx.ToStr(v)
}

// pyStr is str() of a decoded JSON value (containers use repr()).
func pyStr(v any) string {
	switch v.(type) {
	case *jsonx.Obj, []any:
		return pyRepr(v)
	}
	return jsonx.ToStr(v)
}
