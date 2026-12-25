// Package chimedb is core/chimedb.py: the WAHLAP chimedb QR lookup.
package chimedb

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"

	"github.com/jackc/pgx/v5"
)

// ErrKeyNotSet is returned by New when chimedb.key is empty (Python logged
// "!!!KEY NOT SET!!!" and exited).
var ErrKeyNotSet = errors.New("chimedb: key not set")

// Servlet is ChimeServlet.
type Servlet struct {
	Cfg  *config.Core
	Data *store.Data
	Log  *logging.Logger
}

// New is ChimeServlet.__init__. The logger uses the aimedb log level, like
// Python.
func New(cfg *config.Core, data *store.Data) (*Servlet, error) {
	s := &Servlet{
		Cfg: cfg, Data: data,
		Log: logging.New(cfg.Server.LogDir(), "chimedb", "Chimedb", cfg.Aimedb.Loglevel()),
	}
	if cfg.Chimedb.Key() == "" {
		s.Log.Errorf("!!!KEY NOT SET!!!")
		return nil, ErrKeyNotSet
	}
	s.Log.Infof("Serving")
	return s, nil
}

// Routes are the chimedb routes in core/app.py order.
func (s *Servlet) Routes() []router.Route {
	return []router.Route{
		router.R("/wc_aime/api/alive_check", s.HandleQrAlive, "POST"),
		router.R("/qrcode/api/alive_check", s.HandleQrAlive, "POST"),
		router.R("/wc_aime/api/get_data", s.HandleQrLookup, "POST"),
	}
}

// HandleQrAlive is handle_qr_alive.
func (s *Servlet) HandleQrAlive(w http.ResponseWriter, r *http.Request) {
	httpx.Text(w, http.StatusOK, "alive")
}

func internalError(w http.ResponseWriter) {
	router.PlainText(w, http.StatusInternalServerError, "Internal Server Error")
}

// HandleQrLookup is handle_qr_lookup. A body that is not a JSON object with
// a string qrCode and a timestamp raised in Python before the try block,
// so the answer is a 500.
func (s *Servlet) HandleQrLookup(w http.ResponseWriter, r *http.Request) {
	body, _ := httpx.Body(r)
	v, err := jsonx.Decode(body)
	if err != nil {
		s.Log.Errorf("get_data: %v", err)
		internalError(w)
		return
	}
	req, ok := v.(*jsonx.Obj)
	if !ok {
		s.Log.Errorf("get_data: request is not an object")
		internalError(w)
		return
	}
	qr, ok := req.Lookup("qrCode")
	qrs, isStr := qr.(string)
	if !ok || !isStr {
		s.Log.Errorf("get_data: bad qrCode %v", qr)
		internalError(w)
		return
	}
	rs := []rune(qrs)
	if len(rs) > 20 {
		rs = rs[len(rs)-20:]
	}
	accessCode := string(rs)
	timestamp, ok := req.Lookup("timestamp")
	if !ok {
		s.Log.Errorf("get_data: 'timestamp'")
		internalError(w)
		return
	}
	timestamp = normalise(timestamp)

	userID := s.lookup(r, accessCode)
	// The except branch put an Enum into json.dumps, which raised: it could
	// only ever produce a 500. The Go store does not raise, so it is not
	// reachable here.
	var b strings.Builder
	b.WriteString("{\"userID\": ")
	b.WriteString(strconv.FormatInt(userID, 10))
	b.WriteString(", \"errorID\": 0, \"timestamp\": ")
	dumps(&b, timestamp)
	b.WriteString(", \"key\": ")
	dumps(&b, s.hashKey(userID, timestamp))
	b.WriteString("}")
	httpx.Text(w, http.StatusOK, b.String())
}

// hashKey is _hash_key: sha256 of f"{chip_id}{timestamp}{key}" as 64
// uppercase hex digits.
func (s *Servlet) hashKey(chipID int64, timestamp any) string {
	in := strconv.FormatInt(chipID, 10) + pyStr(timestamp) + s.Cfg.Chimedb.Key()
	sum := sha256.Sum256([]byte(in))
	return strings.ToUpper(hex.EncodeToString(sum[:]))
}

func (s *Servlet) lookup(r *http.Request, accessCode string) int64 {
	userID, found := s.Data.Card.GetUserIdFromCard(r.Context(), accessCode)
	shown := "None"
	if found {
		shown = strconv.FormatInt(userID, 10)
	}
	s.Log.Infof("access_code %s -> user_id %s", accessCode, shown)
	if !found || userID <= 0 {
		userID = s.register(r, accessCode)
	} else if s.Data.Perm != nil && s.Data.Perm.IsUserCabinetRestricted(r.Context(), userID, "") {
		s.Log.Warnf("Blocked chimedb lookup for restricted user %d (access_code %s)", userID, accessCode)
		return -1
	}
	return userID
}

func (s *Servlet) register(r *http.Request, accessCode string) int64 {
	userID := int64(-1)
	if !s.Cfg.Server.AllowUserRegistration() {
		s.Log.Infof("Registration blocked!: access code %s", accessCode)
		return userID
	}
	ctx := r.Context()
	err := s.Data.DB.Tx(ctx, func(tx pgx.Tx) error {
		var uid int64
		if err := tx.QueryRow(ctx, `INSERT INTO aime_user (username, email, password, permissions) VALUES (NULL, NULL, NULL, 1) RETURNING id`).Scan(&uid); err != nil {
			return fmt.Errorf("create user: %w", err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO aime_card ("user", access_code) VALUES ($1, $2)`, uid, accessCode); err != nil {
			return fmt.Errorf("create card: %w", err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO diana_user_roles ("user", role_id) SELECT $1, id FROM diana_roles WHERE name = 'member' ON CONFLICT ("user", role_id) DO NOTHING`, uid); err != nil {
			return fmt.Errorf("assign member role: %w", err)
		}
		userID = uid
		return nil
	})
	if err != nil {
		s.Log.Errorf("Failed to register card %s: %v", accessCode, err)
		userID = -1
	}
	s.Log.Infof("Register access code %s -> user_id %d", accessCode, userID)
	return userID
}

// normalise turns decoded JSON numbers into what json.loads made of them:
// int for integer literals, float otherwise.
func normalise(v any) any {
	switch x := v.(type) {
	case json.Number:
		t := string(x)
		if !strings.ContainsAny(t, ".eE") {
			if n, err := strconv.ParseInt(t, 10, 64); err == nil {
				return n
			}
			return x // a big int keeps its digits
		}
		f, err := strconv.ParseFloat(t, 64)
		if err != nil && !errors.Is(err, strconv.ErrRange) {
			return x
		}
		return f
	case *jsonx.Obj:
		out := jsonx.New()
		x.Range(func(k string, e any) bool {
			out.Set(k, normalise(e))
			return true
		})
		return out
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = normalise(e)
		}
		return out
	}
	return v
}

func pyFloatStr(f float64) string {
	switch {
	case math.IsInf(f, 1):
		return "inf"
	case math.IsInf(f, -1):
		return "-inf"
	case math.IsNaN(f):
		return "nan"
	}
	return jsonx.PyFloat(f)
}

// pyStr is str() of a json.loads value (containers use repr()).
func pyStr(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case float64:
		return pyFloatStr(x)
	case *jsonx.Obj, []any:
		return pyRepr(v)
	}
	return jsonx.ToStr(v)
}

func pyRepr(v any) string {
	switch x := v.(type) {
	case string:
		q := "'"
		if strings.Contains(x, "'") && !strings.Contains(x, "\"") {
			q = "\""
		}
		var b strings.Builder
		b.WriteString(q)
		for _, c := range x {
			switch {
			case c == '\\':
				b.WriteString("\\\\")
			case string(c) == q:
				b.WriteString("\\" + q)
			case c == '\n':
				b.WriteString("\\n")
			case c == '\r':
				b.WriteString("\\r")
			case c == '\t':
				b.WriteString("\\t")
			case c < 0x20 || c == 0x7f:
				fmt.Fprintf(&b, "\\x%02x", c)
			default:
				b.WriteRune(c)
			}
		}
		b.WriteString(q)
		return b.String()
	case *jsonx.Obj:
		var parts []string
		x.Range(func(k string, e any) bool {
			parts = append(parts, pyRepr(k)+": "+pyRepr(e))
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
	return pyStr(v)
}

// dumps is json.dumps with its defaults: ", " and ": " separators,
// ensure_ascii, NaN/Infinity allowed.
func dumps(b *strings.Builder, v any) {
	switch x := v.(type) {
	case nil:
		b.WriteString("null")
	case bool:
		if x {
			b.WriteString("true")
		} else {
			b.WriteString("false")
		}
	case string:
		dumpString(b, x)
	case int64:
		b.WriteString(strconv.FormatInt(x, 10))
	case json.Number:
		b.WriteString(string(x))
	case float64:
		switch {
		case math.IsInf(x, 1):
			b.WriteString("Infinity")
		case math.IsInf(x, -1):
			b.WriteString("-Infinity")
		case math.IsNaN(x):
			b.WriteString("NaN")
		default:
			b.WriteString(jsonx.PyFloat(x))
		}
	case *jsonx.Obj:
		b.WriteString("{")
		first := true
		x.Range(func(k string, e any) bool {
			if !first {
				b.WriteString(", ")
			}
			first = false
			dumpString(b, k)
			b.WriteString(": ")
			dumps(b, e)
			return true
		})
		b.WriteString("}")
	case []any:
		b.WriteString("[")
		for i, e := range x {
			if i > 0 {
				b.WriteString(", ")
			}
			dumps(b, e)
		}
		b.WriteString("]")
	default:
		dumpString(b, jsonx.ToStr(v))
	}
}

func dumpString(b *strings.Builder, s string) {
	b.WriteByte('"')
	for _, c := range s {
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
			switch {
			case c < 0x20 || (c > 0x7e && c < 0x10000):
				fmt.Fprintf(b, "\\u%04x", c)
			case c >= 0x10000:
				c -= 0x10000
				fmt.Fprintf(b, "\\u%04x\\u%04x", 0xd800+(c>>10), 0xdc00+(c&0x3ff))
			default:
				b.WriteRune(c)
			}
		}
	}
	b.WriteByte('"')
}
