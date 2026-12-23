// Command difftest replays request scenarios against the Python ARTEMiS
// (MySQL/MariaDB) and the Go port (Postgres) and compares the responses and
// the resulting database rows.
//
//	difftest -py http://127.0.0.1:18090 -go http://127.0.0.1:18080 \
//	  -mysql 'root:x@tcp(127.0.0.1:53306)/aime' \
//	  -pg 'host=127.0.0.1 port=55432 user=postgres dbname=diana_diff sslmode=disable' \
//	  scenarios/*.json
package main

import (
	"bytes"
	"compress/zlib"
	"context"
	"database/sql"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"reflect"
	"sort"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// Step is one request of a scenario.
type Step struct {
	Name     string            `json:"name"`
	Method   string            `json:"method"`
	Path     string            `json:"path"`
	Body     json.RawMessage   `json:"body"`
	Encoding string            `json:"encoding"` // zlib (default), json, raw, form, none
	Headers  map[string]string `json:"headers"`
	Ignore   []string          `json:"ignore"` // keys ignored anywhere in the response
	// Unordered lists the response keys whose list order is not defined
	// (SQL without ORDER BY): they are compared as multisets.
	Unordered []string `json:"unordered"`
}

// Scenario is a scenario file.
type Scenario struct {
	Name   string   `json:"name"`
	Tables []string `json:"tables"` // compared after the scenario
	// IgnoreColumns are table.column (or *.column) left out of the row comparison.
	IgnoreColumns []string `json:"ignoreColumns"`
	Steps         []Step   `json:"steps"`
}

var globalIgnore = map[string]bool{}

type result struct {
	Status int
	Body   any
	CT     string
}

func encodeBody(s Step) ([]byte, string) {
	if len(s.Body) == 0 {
		return nil, ""
	}
	switch s.Encoding {
	case "raw":
		var str string
		json.Unmarshal(s.Body, &str)
		return []byte(str), ""
	case "form":
		var m map[string]string
		json.Unmarshal(s.Body, &m)
		v := url.Values{}
		for k, x := range m {
			v.Set(k, x)
		}
		return []byte(v.Encode()), "application/x-www-form-urlencoded"
	case "json", "none":
		return []byte(s.Body), "application/json"
	}
	var buf bytes.Buffer
	w := zlib.NewWriter(&buf)
	w.Write(s.Body)
	w.Close()
	return buf.Bytes(), ""
}

func decodeBody(b []byte) any {
	if zr, err := zlib.NewReader(bytes.NewReader(b)); err == nil {
		if out, err := io.ReadAll(zr); err == nil {
			b = out
		}
	}
	// The two servers listen on different ports, so the Go server's own
	// host:port in a response (ALL.Net uri/host, title server URLs) is
	// rewritten to the Python server's before comparing.
	if rehostFrom != "" {
		b = bytes.ReplaceAll(b, []byte(rehostFrom), []byte(rehostTo))
	}
	if v, err := jsonx.Decode(b); err == nil {
		return v
	}
	if o := parseForm(string(b)); o != nil {
		return o
	}
	return string(b)
}

// parseForm decodes an ALL.Net style "k=v&k2=v2" body, keeping key order.
func parseForm(s string) *jsonx.Obj {
	s = strings.TrimRight(s, "\r\n")
	if s == "" || strings.ContainsAny(s, " <{") {
		return nil
	}
	o := jsonx.O()
	for _, part := range strings.Split(s, "&") {
		k, v, ok := strings.Cut(part, "=")
		if !ok {
			return nil
		}
		uk, err1 := url.QueryUnescape(k)
		uv, err2 := url.QueryUnescape(v)
		if err1 != nil || err2 != nil {
			return nil
		}
		o.Set(uk, uv)
	}
	return o
}

// rehostFrom/rehostTo are set while a Go server response is decoded.
var rehostFrom, rehostTo string

func send(base string, s Step) (result, error) {
	body, ct := encodeBody(s)
	m := s.Method
	if m == "" {
		m = "POST"
	}
	req, err := http.NewRequest(m, base+s.Path, bytes.NewReader(body))
	if err != nil {
		return result{}, err
	}
	if ct != "" {
		req.Header.Set("Content-Type", ct)
	}
	for k, v := range s.Headers {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return result{}, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return result{Status: resp.StatusCode, Body: decodeBody(raw), CT: resp.Header.Get("Content-Type")}, nil
}

// normalize turns decoded JSON into comparable plain values: numbers become
// float64 so 1 == 1.0 is not reported (Python floats vs ints are checked
// separately by numKind).
func normalize(v any, ignore map[string]bool, unordered map[string]bool, key string) any {
	switch x := v.(type) {
	case *jsonx.Obj:
		m := map[string]any{}
		x.Range(func(k string, val any) bool {
			if ignore[k] || globalIgnore[k] {
				m[k] = "<ignored>"
				return true
			}
			m[k] = normalize(val, ignore, unordered, k)
			return true
		})
		return m
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = normalize(e, ignore, unordered, key)
		}
		if unordered[key] {
			sort.Slice(out, func(i, j int) bool { return jsonx.Dumps(out[i]) < jsonx.Dumps(out[j]) })
		}
		return out
	case json.Number:
		return "num:" + numText(string(x))
	}
	return v
}

// numText canonicalises a JSON number text; Python writes 1.0 where Go
// would too, so only exponent spelling differs.
func numText(s string) string {
	return strings.ToLower(s)
}

func diff(path string, a, b any, out *[]string) {
	if len(*out) > 40 {
		return
	}
	switch x := a.(type) {
	case map[string]any:
		y, ok := b.(map[string]any)
		if !ok {
			*out = append(*out, fmt.Sprintf("%s: py=%s go=%s", path, short(a), short(b)))
			return
		}
		keys := map[string]bool{}
		for k := range x {
			keys[k] = true
		}
		for k := range y {
			keys[k] = true
		}
		var ks []string
		for k := range keys {
			ks = append(ks, k)
		}
		sort.Strings(ks)
		for _, k := range ks {
			av, aok := x[k]
			bv, bok := y[k]
			switch {
			case !aok:
				*out = append(*out, fmt.Sprintf("%s.%s: missing in py, go=%s", path, k, short(bv)))
			case !bok:
				*out = append(*out, fmt.Sprintf("%s.%s: missing in go, py=%s", path, k, short(av)))
			default:
				diff(path+"."+k, av, bv, out)
			}
		}
	case []any:
		y, ok := b.([]any)
		if !ok || len(x) != len(y) {
			*out = append(*out, fmt.Sprintf("%s: py=%s go=%s", path, short(a), short(b)))
			return
		}
		for i := range x {
			diff(fmt.Sprintf("%s[%d]", path, i), x[i], y[i], out)
		}
	default:
		if !reflect.DeepEqual(a, b) {
			*out = append(*out, fmt.Sprintf("%s: py=%s go=%s", path, short(a), short(b)))
		}
	}
}

// orderDiff reports key-order differences of objects (Python dict order is
// part of the wire format some clients are sensitive to).
func orderDiff(path string, a, b any, out *[]string) {
	if len(*out) > 20 {
		return
	}
	switch x := a.(type) {
	case *jsonx.Obj:
		y, ok := b.(*jsonx.Obj)
		if !ok {
			return
		}
		if !reflect.DeepEqual(x.Keys(), y.Keys()) {
			*out = append(*out, fmt.Sprintf("%s: key order py=%v go=%v", path, x.Keys(), y.Keys()))
			return
		}
		for _, k := range x.Keys() {
			orderDiff(path+"."+k, x.Get(k), y.Get(k), out)
		}
	case []any:
		y, ok := b.([]any)
		if !ok || len(x) != len(y) {
			return
		}
		for i := range x {
			orderDiff(fmt.Sprintf("%s[%d]", path, i), x[i], y[i], out)
		}
	}
}

func short(v any) string {
	s := jsonx.Dumps(v)
	if len(s) > 160 {
		s = s[:160] + "..."
	}
	return s
}

func toSet(l []string) map[string]bool {
	m := map[string]bool{}
	for _, s := range l {
		m[s] = true
	}
	return m
}

func main() {
	pyURL := flag.String("py", "http://127.0.0.1:18090", "Python server base URL")
	goURL := flag.String("go", "http://127.0.0.1:18080", "Go server base URL")
	myDSN := flag.String("mysql", "", "MySQL DSN of the Python server's database")
	pgDSN := flag.String("pg", "", "Postgres DSN of the Go server's database")
	ign := flag.String("ignore", "", "comma separated response keys ignored everywhere")
	verbose := flag.Bool("v", false, "print every response")
	seedFile := flag.String("seed", "", "JSON file {table: [rows]} inserted into both databases before the scenarios")
	flag.Parse()
	for _, k := range strings.Split(*ign, ",") {
		if k != "" {
			globalIgnore[k] = true
		}
	}
	ctx := context.Background()
	var my *sql.DB
	var pg *pgx.Conn
	if *myDSN != "" && *pgDSN != "" {
		cfg, err := mysql.ParseDSN(*myDSN)
		if err != nil {
			fatal(err)
		}
		cfg.ParseTime = true
		cfg.Loc = time.UTC
		my, err = sql.Open("mysql", cfg.FormatDSN())
		if err != nil {
			fatal(err)
		}
		pg, err = pgx.Connect(ctx, *pgDSN)
		if err != nil {
			fatal(err)
		}
	}
	if *seedFile != "" {
		if my == nil {
			fatal(fmt.Errorf("-seed needs -mysql and -pg"))
		}
		if err := seed(ctx, my, pg, *seedFile); err != nil {
			fatal(err)
		}
	}
	var steps, failed, dbFailed int
	for _, f := range flag.Args() {
		raw, err := os.ReadFile(f)
		if err != nil {
			fatal(err)
		}
		var sc Scenario
		if err := json.Unmarshal(raw, &sc); err != nil {
			fatal(fmt.Errorf("%s: %w", f, err))
		}
		fmt.Printf("== scenario %s (%s): %d steps\n", sc.Name, f, len(sc.Steps))
		for i, s := range sc.Steps {
			steps++
			name := s.Name
			if name == "" {
				name = s.Path
			}
			a, errA := send(*pyURL, s)
			if *goURL == "" {
				// Single-server mode: check the scenario against one server.
				mark := "ok  "
				if errA != nil || a.Status >= 500 {
					mark = "FAIL"
					failed++
				}
				fmt.Printf("  %s %d %s (status %d) err=%v\n        %s\n", mark, i+1, name, a.Status, errA, short(a.Body))
				continue
			}
			rehostFrom, rehostTo = hostPort(*goURL), hostPort(*pyURL)
			b, errB := send(*goURL, s)
			rehostFrom, rehostTo = "", ""
			if errA != nil || errB != nil {
				failed++
				fmt.Printf("  FAIL %d %s: request error py=%v go=%v\n", i+1, name, errA, errB)
				continue
			}
			var d []string
			if a.Status != b.Status {
				d = append(d, fmt.Sprintf("status py=%d go=%d", a.Status, b.Status))
			}
			ig, un := toSet(s.Ignore), toSet(s.Unordered)
			diff("$", normalize(a.Body, ig, un, ""), normalize(b.Body, ig, un, ""), &d)
			if len(d) == 0 && len(un) == 0 {
				orderDiff("$", a.Body, b.Body, &d)
			}
			if len(d) > 0 {
				failed++
				fmt.Printf("  FAIL %d %s\n", i+1, name)
				for _, l := range d {
					fmt.Println("       ", l)
				}
				if *verbose {
					fmt.Printf("        py: %s\n        go: %s\n", short(a.Body), short(b.Body))
				}
			} else {
				fmt.Printf("  ok   %d %s (%d, %d bytes)\n", i+1, name, a.Status, len(jsonx.Dumps(a.Body)))
				if *verbose {
					fmt.Printf("        %s\n", short(a.Body))
				}
			}
		}
		if my != nil {
			for _, t := range sc.Tables {
				n, d := compareTable(ctx, my, pg, t, sc.IgnoreColumns)
				if len(d) > 0 {
					dbFailed++
					fmt.Printf("  DB FAIL %s (%d rows)\n", t, n)
					for _, l := range d {
						fmt.Println("       ", l)
					}
				} else {
					fmt.Printf("  DB ok   %s (%d rows)\n", t, n)
				}
			}
		}
	}
	fmt.Printf("\nTOTAL: %d steps, %d response mismatches, %d table mismatches\n", steps, failed, dbFailed)
	if failed > 0 || dbFailed > 0 {
		os.Exit(1)
	}
}

// hostPort is the host:port of a base URL.
func hostPort(base string) string {
	if u, err := url.Parse(base); err == nil {
		return u.Host
	}
	return ""
}

func fatal(err error) {
	fmt.Fprintln(os.Stderr, "error:", err)
	os.Exit(2)
}

// compareTable dumps a table from both databases, normalises values by the
// column kind and compares the sorted row sets.
func compareTable(ctx context.Context, my *sql.DB, pg *pgx.Conn, table string, ignoreCols []string) (int, []string) {
	t, ok := db.Lookup(table)
	if !ok {
		return 0, []string{"unknown table"}
	}
	skip := map[string]bool{}
	for _, ic := range ignoreCols {
		p := strings.SplitN(ic, ".", 2)
		if len(p) == 2 && (p[0] == table || p[0] == "*") {
			skip[p[1]] = true
		}
	}
	var cols []*db.Column
	for i := range t.Columns {
		if !skip[t.Columns[i].Name] {
			cols = append(cols, &t.Columns[i])
		}
	}
	myRows, err := dumpMySQL(ctx, my, table, cols)
	if err != nil {
		return 0, []string{"mysql: " + err.Error()}
	}
	pgRows, err := dumpPG(ctx, pg, table, cols)
	if err != nil {
		return 0, []string{"postgres: " + err.Error()}
	}
	var d []string
	if len(myRows) != len(pgRows) {
		d = append(d, fmt.Sprintf("row count py=%d go=%d", len(myRows), len(pgRows)))
	}
	for i := 0; i < len(myRows) || i < len(pgRows); i++ {
		if len(d) > 12 {
			break
		}
		var a, b string
		if i < len(myRows) {
			a = myRows[i]
		}
		if i < len(pgRows) {
			b = pgRows[i]
		}
		if a != b {
			d = append(d, "py: "+a, "go: "+b)
		}
	}
	return len(myRows), d
}

func canon(c *db.Column, v any) string {
	if v == nil {
		return "NULL"
	}
	if b, ok := v.([]byte); ok {
		v = string(b)
	}
	switch c.Kind {
	case db.KJSON:
		s := fmt.Sprint(v)
		if bb, ok := v.([]byte); ok {
			s = string(bb)
		}
		if j, ok := v.(map[string]any); ok {
			return jsonx.Dumps(j)
		}
		if dv, err := jsonx.Decode([]byte(s)); err == nil {
			return jsonx.Dumps(dv)
		}
		return s
	case db.KBool:
		switch x := v.(type) {
		case bool:
			if x {
				return "1"
			}
			return "0"
		}
		if jsonx.Truthy(v) && jsonx.ToStr(v) != "0" {
			return "1"
		}
		return "0"
	case db.KTime:
		if t, ok := v.(time.Time); ok {
			return t.Format("2006-01-02 15:04:05")
		}
	case db.KFloat:
		return fmt.Sprintf("%.6g", jsonx.ToFloat(v))
	}
	return jsonx.ToStr(v)
}

func dumpMySQL(ctx context.Context, my *sql.DB, table string, cols []*db.Column) ([]string, error) {
	q := make([]string, len(cols))
	for i, c := range cols {
		q[i] = "`" + c.Name + "`"
	}
	rows, err := my.QueryContext(ctx, "SELECT "+strings.Join(q, ", ")+" FROM `"+table+"`")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	vals := make([]any, len(cols))
	ptrs := make([]any, len(cols))
	for i := range vals {
		ptrs[i] = &vals[i]
	}
	for rows.Next() {
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		parts := make([]string, len(cols))
		for i, c := range cols {
			parts[i] = c.Name + "=" + canon(c, vals[i])
		}
		out = append(out, strings.Join(parts, " | "))
	}
	sort.Strings(out)
	return out, rows.Err()
}

func dumpPG(ctx context.Context, pg *pgx.Conn, table string, cols []*db.Column) ([]string, error) {
	q := make([]string, len(cols))
	for i, c := range cols {
		q[i] = db.Q(c.Name)
		if c.Kind == db.KJSON {
			q[i] += "::text"
		}
	}
	rows, err := pg.Query(ctx, "SELECT "+strings.Join(q, ", ")+" FROM "+db.Q(table))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		vals, err := rows.Values()
		if err != nil {
			return nil, err
		}
		parts := make([]string, len(cols))
		for i, c := range cols {
			parts[i] = c.Name + "=" + canon(c, vals[i])
		}
		out = append(out, strings.Join(parts, " | "))
	}
	sort.Strings(out)
	return out, rows.Err()
}

// seed inserts the same rows into both databases. The file is a JSON
// object of table name to a list of row objects, applied in file order.
func seed(ctx context.Context, my *sql.DB, pg *pgx.Conn, path string) error {
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	o, err := jsonx.DecodeObj(raw)
	if err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	var ferr error
	o.Range(func(table string, v any) bool {
		t, ok := db.Lookup(table)
		if !ok {
			ferr = fmt.Errorf("seed: unknown table %s", table)
			return false
		}
		for _, row := range jsonx.AsObjs(v) {
			var mc, pc, mp, pp []string
			var margs, pargs []any
			row.Range(func(k string, val any) bool {
				c, ok := t.Col(k)
				if !ok {
					ferr = fmt.Errorf("seed: unknown column %s.%s", table, k)
					return false
				}
				mc = append(mc, "`"+k+"`")
				pc = append(pc, db.Q(k))
				mp = append(mp, "?")
				pp = append(pp, fmt.Sprintf("$%d", len(pp)+1))
				cv, err := db.Coerce(c, val)
				if err != nil {
					ferr = err
					return false
				}
				pargs = append(pargs, cv)
				switch x := cv.(type) {
				case json.RawMessage:
					margs = append(margs, string(x))
				case bool:
					if x {
						margs = append(margs, 1)
					} else {
						margs = append(margs, 0)
					}
				default:
					margs = append(margs, x)
				}
				return true
			})
			if ferr != nil {
				return false
			}
			if _, err := my.ExecContext(ctx, fmt.Sprintf("INSERT INTO `%s` (%s) VALUES (%s)", table, strings.Join(mc, ", "), strings.Join(mp, ", ")), margs...); err != nil {
				ferr = fmt.Errorf("seed mysql %s: %w", table, err)
				return false
			}
			if _, err := pg.Exec(ctx, fmt.Sprintf("INSERT INTO %s (%s) VALUES (%s)", db.Q(table), strings.Join(pc, ", "), strings.Join(pp, ", ")), pargs...); err != nil {
				ferr = fmt.Errorf("seed postgres %s: %w", table, err)
				return false
			}
		}
		return true
	})
	if ferr != nil {
		return ferr
	}
	// Move the Postgres id sequences past the seeded ids, as MySQL's
	// AUTO_INCREMENT does by itself.
	var seqErr error
	o.Range(func(table string, _ any) bool {
		var seq *string
		if err := pg.QueryRow(ctx, "SELECT pg_get_serial_sequence($1, 'id')", db.Q(table)).Scan(&seq); err != nil || seq == nil {
			return true
		}
		if _, err := pg.Exec(ctx, "SELECT setval($1::regclass, COALESCE(max(id), 1), max(id) IS NOT NULL) FROM "+db.Q(table), *seq); err != nil {
			seqErr = err
			return false
		}
		return true
	})
	if seqErr != nil {
		return seqErr
	}
	fmt.Printf("seeded %d tables from %s\n", len(o.Keys()), path)
	return nil
}
