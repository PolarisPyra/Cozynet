package ongeki

import (
	"context"
	"strconv"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// Data is OngekiData (database.py): the core tables plus the O.N.G.E.K.I.
// sub-stores (schema/*.py).
//
// Conventions (docs/porting.md): every method takes ctx first and then the
// Python parameters in order; Optional[Row] returns db.Row (nil = None),
// Optional[List[Row]] returns []db.Row (nil = None / SQL error), lastrowid
// returns (id, ok) where ok=false is None. Like the Python code, the put_*
// methods that take a dict mutate it in place.
type Data struct {
	*store.Data
	Profile *ProfileData
	Score   *ScoreData
	Item    *ItemData
	Static  *StaticData
	Log     *LogData
	Cozynet *CozynetData
}

// NewData wires the O.N.G.E.K.I. sub-stores onto the core data handle.
func NewData(base *store.Data) *Data {
	b := base.Base
	return &Data{
		Data:    base,
		Profile: &ProfileData{BaseData: b},
		Score:   &ScoreData{BaseData: b},
		Item:    &ItemData{BaseData: b},
		Static:  &StaticData{BaseData: b},
		Log:     &LogData{BaseData: b},
		Cozynet: &CozynetData{BaseData: b},
	}
}

// ProfileData is OngekiProfileData (schema/profile.py).
type ProfileData struct{ *store.BaseData }

// ScoreData is OngekiScoreData (schema/score.py).
type ScoreData struct{ *store.BaseData }

// ItemData is OngekiItemData (schema/item.py).
type ItemData struct{ *store.BaseData }

// StaticData is OngekiStaticData (schema/static.py).
type StaticData struct{ *store.BaseData }

// LogData is OngekiLogData (schema/log.py).
type LogData struct{ *store.BaseData }

// CozynetData is CozynetOngekiData (schema/cozynet.py).
type CozynetData struct{ *store.BaseData }

// Ptr returns a pointer to v, for the optional (None-able) parameters.
func Ptr[T any](v T) *T { return &v }

// sqlq is a small builder for the select(...).where(...) chains.
type sqlq struct {
	sb   strings.Builder
	args []any
}

func newQ(sql string, args ...any) *sqlq {
	q := &sqlq{args: args}
	q.sb.WriteString(sql)
	return q
}

// arg appends a value and returns its placeholder.
func (q *sqlq) arg(v any) string {
	q.args = append(q.args, v)
	return "$" + strconv.Itoa(len(q.args))
}

func (q *sqlq) add(s string) *sqlq {
	q.sb.WriteString(s)
	return q
}

// limitOffset is .limit(limit).offset(offset) for the optional values.
func (q *sqlq) limitOffset(limit, offset *int64) *sqlq {
	if limit != nil {
		q.add(" LIMIT " + q.arg(*limit))
	}
	if offset != nil {
		q.add(" OFFSET " + q.arg(*offset))
	}
	return q
}

func (q *sqlq) all(ctx context.Context, d *db.DB) []db.Row {
	return d.All(ctx, q.sb.String(), q.args...)
}
func (q *sqlq) one(ctx context.Context, d *db.DB) db.Row { return d.One(ctx, q.sb.String(), q.args...) }

// withKV returns a new object {k1: v1, ..., **data} (Python dict literal
// with a ** spread): the leading keys first, then data's keys, later keys
// overwriting earlier values in place.
func withKV(data *jsonx.Obj, kv ...any) *jsonx.Obj {
	o := jsonx.O(kv...)
	if data != nil {
		data.Range(func(k string, v any) bool {
			o.Set(k, v)
			return true
		})
	}
	return o
}

// coerceArgs coerces values for raw SQL against a table's columns, the
// way db.Insert does for its values.
func coerceArgs(table string, cols []string, vals []any) ([]any, error) {
	t := db.T(table)
	out := make([]any, len(vals))
	for i, c := range cols {
		col, ok := t.Col(c)
		if !ok {
			out[i] = vals[i]
			continue
		}
		v, err := db.Coerce(col, vals[i])
		if err != nil {
			return nil, err
		}
		out[i] = v
	}
	return out, nil
}
