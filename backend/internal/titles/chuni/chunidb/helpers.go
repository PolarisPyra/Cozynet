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

// upsertCoalesceOpt inserts vals or updates the columns in update from it. A
// stored "opt" is kept: on_duplicate_key_update(..., opt=func.coalesce(t.c.opt,
// opt_id)) of the static importers.
func upsertCoalesceOpt(ctx context.Context, d *db.DB, table string, target []string, vals *jsonx.Obj, update []string) (int64, bool) {
	sets := make([]db.Set, 0, len(update)+1)
	for _, c := range update {
		sets = append(sets, db.Set{Col: c, Val: vals.Get(c)})
	}
	sets = append(sets, db.Set{Col: "opt", Val: vals.Get("opt"), How: db.KeepStored})
	id, err := d.UpsertSets(ctx, table, target, vals, sets)
	if err != nil {
		d.Log.Errorf("%s upsert failed: %v", table, err)
		return 0, false
	}
	return id, true
}

// optAny turns an optional pointer into a value or nil (None).
func optAny[T any](p *T) any {
	if p == nil {
		return nil
	}
	return *p
}
