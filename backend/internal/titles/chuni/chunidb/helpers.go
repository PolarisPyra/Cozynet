package chunidb

import (
	"context"
	"strconv"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// Ptr returns a pointer to v. Use it for the optional (None-able) parameters:
// nil is None, Ptr(x) is x.
func Ptr[T any](v T) *T { return &v }

// FixBools is BaseData.fix_bools: string values "true"/"false" (any case)
// become booleans, except userName and teamName. It changes data in place and
// returns it.
func FixBools(data *jsonx.Obj) *jsonx.Obj {
	data.Range(func(k string, v any) bool {
		if k == "userName" || k == "teamName" {
			return true
		}
		if s, ok := v.(string); ok {
			switch strings.ToLower(s) {
			case "true":
				data.Set(k, true)
			case "false":
				data.Set(k, false)
			}
		}
		return true
	})
	return data
}

// query is a small SQL builder for the select(...).where(...) chains.
type query struct {
	sql  strings.Builder
	args []any
}

func newQuery(sql string, args ...any) *query {
	q := &query{args: args}
	q.sql.WriteString(sql)
	return q
}

// arg appends a value and returns its placeholder.
func (q *query) arg(v any) string {
	q.args = append(q.args, v)
	return "$" + strconv.Itoa(len(q.args))
}

func (q *query) add(s string) *query {
	q.sql.WriteString(s)
	return q
}

// in returns an IN (...) condition for col; an empty list is always false
// (SQLAlchemy in_([])).
func (q *query) in(col string, vals []int64) string {
	if len(vals) == 0 {
		return "false"
	}
	ph := make([]string, len(vals))
	for i, v := range vals {
		ph[i] = q.arg(v)
	}
	return col + " IN (" + strings.Join(ph, ", ") + ")"
}

// limitOffset appends LIMIT/OFFSET for the optional limit and offset.
func (q *query) limitOffset(limit, offset *int64) *query {
	if limit != nil {
		q.add(" LIMIT " + q.arg(*limit))
	}
	if offset != nil {
		q.add(" OFFSET " + q.arg(*offset))
	}
	return q
}

func (q *query) String() string { return q.sql.String() }

func all(ctx context.Context, d *db.DB, q *query) []db.Row {
	return d.All(ctx, q.String(), q.args...)
}

func one(ctx context.Context, d *db.DB, q *query) db.Row {
	return d.One(ctx, q.String(), q.args...)
}

// upsertCoalesceOpt runs INSERT ... ON CONFLICT (target) DO UPDATE SET
// <update cols> = EXCLUDED/explicit values, "opt" = COALESCE(table."opt", $opt)
// which is the on_duplicate_key_update(..., opt=func.coalesce(t.c.opt, opt_id))
// pattern of the static importers. vals holds every inserted column (with
// "opt"); update lists the columns updated from vals on conflict.
func upsertCoalesceOpt(ctx context.Context, d *db.DB, table string, target []string, vals *jsonx.Obj, update []string) (int64, bool) {
	t := db.T(table)
	var cols, ph []string
	var args []any
	idx := map[string]string{}
	var firstErr error
	vals.Range(func(k string, v any) bool {
		c, ok := t.Col(k)
		if !ok {
			return true
		}
		cv, err := db.Coerce(c, v)
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			return true
		}
		args = append(args, cv)
		p := "$" + strconv.Itoa(len(args))
		cols = append(cols, db.Q(k))
		ph = append(ph, p)
		idx[k] = p
		return true
	})
	if firstErr != nil {
		d.Log.Errorf("%s upsert failed: %v", table, firstErr)
		return 0, false
	}
	sets := make([]string, 0, len(update)+1)
	for _, c := range update {
		sets = append(sets, db.Q(c)+" = "+idx[c])
	}
	if p, ok := idx["opt"]; ok {
		sets = append(sets, db.Q("opt")+" = COALESCE("+db.Q(table)+"."+db.Q("opt")+", "+p+")")
	}
	tq := make([]string, len(target))
	for i, c := range target {
		tq[i] = db.Q(c)
	}
	sql := "INSERT INTO " + db.Q(table) + " (" + strings.Join(cols, ", ") + ") VALUES (" + strings.Join(ph, ", ") +
		") ON CONFLICT (" + strings.Join(tq, ", ") + ") DO UPDATE SET " + strings.Join(sets, ", ")
	if t.HasID() {
		sql += " RETURNING " + db.Q("id")
		row := d.One(ctx, sql, args...)
		if row == nil {
			return 0, false
		}
		return jsonx.ToInt(row.Get("id")), true
	}
	if !d.Run(ctx, sql, args...) {
		return 0, false
	}
	return 0, true
}

// optAny turns an optional pointer into a value or nil (None).
func optAny[T any](p *T) any {
	if p == nil {
		return nil
	}
	return *p
}
