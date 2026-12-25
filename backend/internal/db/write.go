package db

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

type jsonxNumber = json.Number
type jsonRaw = json.RawMessage

// wallUTC keeps the wall clock of t and drops the zone, matching how a
// naive Python datetime was stored.
func wallUTC(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), t.Second(), t.Nanosecond(), time.UTC)
}

// Q quotes an identifier ("userId", "user", ...).
func Q(name string) string { return `"` + strings.ReplaceAll(name, `"`, `""`) + `"` }

// Coerce converts v into the Go type Postgres expects for the column, the
// way MySQL coerced loosely typed input. Unknown or unconvertible values
// are returned with an error.
func Coerce(c *Column, v any) (any, error) {
	if v == nil {
		return nil, nil
	}
	switch c.Kind {
	case KInt, KBigInt:
		switch x := v.(type) {
		case float64:
			return int64(math.Round(x)), nil
		case float32:
			return int64(math.Round(float64(x))), nil
		case json.Number:
			if n, err := strconv.ParseInt(string(x), 10, 64); err == nil {
				return n, nil
			}
			if f, err := strconv.ParseFloat(string(x), 64); err == nil {
				return int64(math.Round(f)), nil
			}
		case string:
			s := strings.TrimSpace(x)
			if n, err := strconv.ParseInt(s, 10, 64); err == nil {
				return n, nil
			}
			if f, err := strconv.ParseFloat(s, 64); err == nil {
				return int64(math.Round(f)), nil
			}
			switch strings.ToLower(s) {
			case "true":
				return int64(1), nil
			case "false":
				return int64(0), nil
			}
			return nil, fmt.Errorf("column %s: %q is not an integer", c.Name, x)
		}
		if n, ok := jsonx.IntOK(v); ok {
			return n, nil
		}
	case KBool:
		switch x := v.(type) {
		case bool:
			return x, nil
		case string:
			switch strings.ToLower(strings.TrimSpace(x)) {
			case "true", "1":
				return true, nil
			case "false", "0", "":
				return false, nil
			}
			return nil, fmt.Errorf("column %s: %q is not a boolean", c.Name, x)
		}
		if n, ok := jsonx.IntOK(v); ok {
			return n != 0, nil
		}
	case KFloat:
		switch x := v.(type) {
		case string:
			f, err := strconv.ParseFloat(strings.TrimSpace(x), 64)
			if err != nil {
				return nil, fmt.Errorf("column %s: %q is not a number", c.Name, x)
			}
			return f, nil
		}
		return jsonx.ToFloat(v), nil
	case KString:
		switch x := v.(type) {
		case string:
			return x, nil
		case bool:
			if x {
				return "1", nil
			}
			return "0", nil
		case time.Time:
			return jsonx.PyTimeStr(x), nil
		}
		return jsonx.ToStr(v), nil
	case KTime:
		switch x := v.(type) {
		case time.Time:
			return wallUTC(x), nil
		case string:
			if t, ok := jsonx.ParseTime(x); ok {
				return wallUTC(t), nil
			}
			return nil, fmt.Errorf("column %s: %q is not a datetime", c.Name, x)
		}
	case KJSON:
		return json.RawMessage(jsonx.MustMarshal(v)), nil
	}
	return v, nil
}

type prepared struct {
	cols []string
	vals []any
}

// get is the value of a column, nil when it is not among them.
func (p prepared) get(col string) any {
	for i, c := range p.cols {
		if c == col {
			return p.vals[i]
		}
	}
	return nil
}

// prepare filters vals to the table's columns and coerces them. Unknown
// keys are logged and skipped: the Python code would have failed the whole
// statement, which silently lost the save.
func (d *DB) prepare(t *Table, vals *jsonx.Obj) (prepared, error) {
	var p prepared
	var unknown []string
	var firstErr error
	vals.Range(func(k string, v any) bool {
		c, ok := t.Col(k)
		if !ok {
			unknown = append(unknown, k)
			return true
		}
		cv, err := Coerce(c, v)
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			return true
		}
		p.cols = append(p.cols, k)
		p.vals = append(p.vals, cv)
		return true
	})
	if len(unknown) > 0 && d.Log != nil {
		d.Log.Warnf("%s: ignoring unknown fields %s", t.Name, strings.Join(unknown, ", "))
	}
	return p, firstErr
}

// conflictTarget picks the unique key an upsert should resolve on: the
// first unique constraint whose columns are all being written, then the
// primary key. MySQL's ON DUPLICATE KEY fired on any unique key; Postgres
// needs one named.
func conflictTarget(t *Table, cols []string) []string {
	have := map[string]bool{}
	for _, c := range cols {
		have[c] = true
	}
	all := func(set []string) bool {
		if len(set) == 0 {
			return false
		}
		for _, c := range set {
			if !have[c] {
				return false
			}
		}
		return true
	}
	for _, u := range t.Uniques {
		if all(u) {
			return u
		}
	}
	if all(t.PK) {
		return t.PK
	}
	return nil
}

func quoteList(cols []string) string {
	q := make([]string, len(cols))
	for i, c := range cols {
		q[i] = Q(c)
	}
	return strings.Join(q, ", ")
}

func placeholders(start, n int) string {
	p := make([]string, n)
	for i := range p {
		p[i] = "$" + strconv.Itoa(start+i)
	}
	return strings.Join(p, ", ")
}

func returning(t *Table) string {
	if t.HasID() {
		return " RETURNING " + Q("id")
	}
	return ""
}

// InsertE inserts one row and returns its id (0 for tables without one).
func (d *DB) InsertE(ctx context.Context, table string, vals *jsonx.Obj) (int64, error) {
	return d.write(ctx, table, vals, nil, modeInsert)
}

// UpsertE inserts or, on a unique-key conflict, updates with update (vals
// when update is nil). Returns the row id.
func (d *DB) UpsertE(ctx context.Context, table string, vals, update *jsonx.Obj) (int64, error) {
	return d.write(ctx, table, vals, update, modeUpsert)
}

// InsertIgnoreE inserts and does nothing on conflict.
func (d *DB) InsertIgnoreE(ctx context.Context, table string, vals *jsonx.Obj) (int64, error) {
	return d.write(ctx, table, vals, nil, modeIgnore)
}

// Insert is the Python-style insert: (lastrowid, true) or (0, false) after logging.
func (d *DB) Insert(ctx context.Context, table string, vals *jsonx.Obj) (int64, bool) {
	id, err := d.InsertE(ctx, table, vals)
	return d.pyResult(table, "insert", id, err)
}

// Upsert is insert(...).values(vals).on_duplicate_key_update(update or vals).
func (d *DB) Upsert(ctx context.Context, table string, vals, update *jsonx.Obj) (int64, bool) {
	id, err := d.UpsertE(ctx, table, vals, update)
	return d.pyResult(table, "upsert", id, err)
}

// InsertIgnore is insert(...).on_duplicate_key_do_nothing() / prefix_with("IGNORE").
func (d *DB) InsertIgnore(ctx context.Context, table string, vals *jsonx.Obj) (int64, bool) {
	id, err := d.InsertIgnoreE(ctx, table, vals)
	return d.pyResult(table, "insert ignore", id, err)
}

func (d *DB) pyResult(table, op string, id int64, err error) (int64, bool) {
	if err != nil {
		if d.Log != nil {
			d.Log.Errorf("%s %s failed: %v", table, op, err)
		}
		return 0, false
	}
	return id, true
}

type writeMode int

const (
	modeInsert writeMode = iota
	modeUpsert
	modeIgnore
)

func (d *DB) write(ctx context.Context, table string, vals, update *jsonx.Obj, mode writeMode) (int64, error) {
	t := T(table)
	p, err := d.prepare(t, vals)
	if err != nil {
		return 0, err
	}
	if len(p.cols) == 0 {
		return 0, fmt.Errorf("%s: nothing to insert", table)
	}
	var sb strings.Builder
	fmt.Fprintf(&sb, "INSERT INTO %s (%s) VALUES (%s)", Q(t.Name), quoteList(p.cols), placeholders(1, len(p.cols)))
	if mode != modeInsert {
		target := conflictTarget(t, p.cols)
		if target == nil {
			// No unique key is fully present: MySQL could not have hit a
			// duplicate either, so this is a plain insert.
			mode = modeInsert
		} else if mode == modeIgnore {
			fmt.Fprintf(&sb, " ON CONFLICT (%s) DO NOTHING", quoteList(target))
		} else {
			up := p
			if update != nil {
				up, err = d.prepare(t, update)
				if err != nil {
					return 0, err
				}
			}
			sets := make([]Set, len(up.cols))
			for i, c := range up.cols {
				sets[i] = Set{Col: c, Val: up.vals[i]}
			}
			return d.upsert(ctx, t, target, p, sets)
		}
	}
	return d.writeRow(ctx, t, sb.String(), p.vals)
}

// How says what an upsert does with a column of a row that is already there.
type How int

const (
	Replace     How = iota // take the new value
	KeepStored             // take the new value only if NULL is stored
	KeepWhenNil            // take the new value unless it is NULL
)

// Set is a column an upsert changes in a row that is already there.
type Set struct {
	Col string
	Val any
	How How
}

// after is the column's value after the upsert.
func (s Set) after(stored any) any {
	if s.How == KeepStored && stored != nil || s.How == KeepWhenNil && s.Val == nil {
		return stored
	}
	return s.Val
}

// UpsertSets inserts vals or, if target (a unique key) is already there, changes
// that row as sets say. Returns the row id.
func (d *DB) UpsertSets(ctx context.Context, table string, target []string, vals *jsonx.Obj, sets []Set) (int64, error) {
	t := T(table)
	p, err := d.prepare(t, vals)
	if err != nil {
		return 0, err
	}
	known := make([]Set, 0, len(sets))
	for _, s := range sets {
		c, ok := t.Col(s.Col)
		if !ok {
			continue
		}
		if s.Val, err = Coerce(c, s.Val); err != nil {
			return 0, err
		}
		known = append(known, s)
	}
	return d.upsert(ctx, t, target, p, known)
}

func (d *DB) upsert(ctx context.Context, t *Table, target []string, p prepared, sets []Set) (int64, error) {
	skip := skipFrom(ctx)
	if skip != nil {
		if id, same, err := skip.unchanged(ctx, d, t, target, p, sets); same || err != nil {
			return id, err
		}
	}
	args := append([]any{}, p.vals...)
	var list, touched []string
	seen := map[string]bool{}
	for _, s := range sets {
		args = append(args, s.Val)
		seen[s.Col] = true
		expr, stored := "$"+strconv.Itoa(len(args)), Q(t.Name)+"."+Q(s.Col)
		switch s.How {
		case KeepStored:
			expr = "COALESCE(" + stored + ", " + expr + ")"
		case KeepWhenNil:
			expr = "COALESCE(" + expr + ", " + stored + ")"
		}
		list = append(list, Q(s.Col)+" = "+expr)
	}
	for _, c := range t.Columns {
		if c.OnUpdateNow && !seen[c.Name] {
			list = append(list, Q(c.Name)+" = now()")
			touched = append(touched, c.Name)
		}
	}
	action := "DO NOTHING"
	if len(list) > 0 {
		action = "DO UPDATE SET " + strings.Join(list, ", ")
	}
	id, err := d.writeRow(ctx, t, fmt.Sprintf("INSERT INTO %s (%s) VALUES (%s) ON CONFLICT (%s) %s",
		Q(t.Name), quoteList(p.cols), placeholders(1, len(p.cols)), quoteList(target), action), args)
	if err == nil && skip != nil {
		skip.wrote(ctx, d, t, target, p, sets, touched, id)
	}
	return id, err
}

// writeRow runs an INSERT and returns the row id (0 without one).
func (d *DB) writeRow(ctx context.Context, t *Table, sql string, args []any) (int64, error) {
	q := d.querier(ctx)
	if !t.HasID() {
		_, err := q.Exec(ctx, sql, normArgs(args)...)
		return 0, err
	}
	rows, err := query(ctx, q, sql+returning(t), args...)
	if err != nil || len(rows) == 0 {
		return 0, err
	}
	return jsonx.ToInt(rows[0].Get("id")), nil
}

// UpdateE runs UPDATE table SET <set> WHERE <where>; where uses $1.. for
// whereArgs, which are numbered after the SET values automatically: write
// the WHERE clause with "?" placeholders.
func (d *DB) UpdateE(ctx context.Context, table string, set *jsonx.Obj, where string, whereArgs ...any) (int64, error) {
	t := T(table)
	p, err := d.prepare(t, set)
	if err != nil {
		return 0, err
	}
	var sets []string
	seen := map[string]bool{}
	for i, c := range p.cols {
		sets = append(sets, fmt.Sprintf("%s = $%d", Q(c), i+1))
		seen[c] = true
	}
	for _, c := range t.Columns {
		if c.OnUpdateNow && !seen[c.Name] {
			sets = append(sets, fmt.Sprintf("%s = now()", Q(c.Name)))
		}
	}
	if len(sets) == 0 {
		return 0, nil
	}
	sql := fmt.Sprintf("UPDATE %s SET %s", Q(t.Name), strings.Join(sets, ", "))
	if where != "" {
		sql += " WHERE " + Rebind(where, len(p.cols)+1)
	}
	args := append(append([]any{}, p.vals...), whereArgs...)
	return d.Exec(ctx, sql, args...)
}

// Update is the Python-style update: true on success.
func (d *DB) Update(ctx context.Context, table string, set *jsonx.Obj, where string, whereArgs ...any) bool {
	_, err := d.UpdateE(ctx, table, set, where, whereArgs...)
	if err != nil {
		if d.Log != nil {
			d.Log.Errorf("%s update failed: %v", table, err)
		}
		return false
	}
	return true
}

// Rebind turns "?" placeholders into $start, $start+1, ... It skips text
// inside single quotes.
func Rebind(sql string, start int) string {
	var b strings.Builder
	n := start
	inQuote := false
	for i := 0; i < len(sql); i++ {
		c := sql[i]
		if c == '\'' {
			inQuote = !inQuote
		}
		if c == '?' && !inQuote {
			b.WriteString("$" + strconv.Itoa(n))
			n++
			continue
		}
		b.WriteByte(c)
	}
	return b.String()
}

// In builds "$n, $n+1, ..." for an IN list starting at placeholder start,
// returning the placeholder text and the args as []any.
func In[T any](start int, vals []T) (string, []any) {
	args := make([]any, len(vals))
	for i, v := range vals {
		args[i] = v
	}
	return placeholders(start, len(vals)), args
}

// SetPaths sets the column col to paths[key column] in all rows that have
// something else there.
func (d *DB) SetPaths(ctx context.Context, table, key, col string, paths map[int64]string) error {
	ids, names := PathArgs(paths)
	_, err := d.Exec(ctx, fmt.Sprintf(`UPDATE %[1]s AS t SET %[3]s = p.path
FROM unnest($1::bigint[], $2::text[]) AS p(id, path)
WHERE t.%[2]s = p.id AND t.%[3]s IS DISTINCT FROM p.path`, Q(table), Q(key), Q(col)), ids, names)
	return err
}

// PathArgs are the arguments for unnest($1::bigint[], $2::text[]).
func PathArgs(paths map[int64]string) ([]int64, []string) {
	ids, names := make([]int64, 0, len(paths)), make([]string, 0, len(paths))
	for id, name := range paths {
		ids = append(ids, id)
		names = append(names, name)
	}
	return ids, names
}
