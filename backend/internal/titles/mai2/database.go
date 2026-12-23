package mai2

import (
	"context"
	"strconv"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// Data is Mai2Data: the core tables plus the mai2 sub-stores.
type Data struct {
	*store.Data
	Profile *ProfileData
	Item    *ItemData
	Static  *StaticData
	Score   *ScoreData
}

// NewData wires the mai2 stores onto the core data object.
func NewData(base *store.Data) *Data {
	log := base.Log
	if log == nil {
		log = base.DB.Log
	}
	b := baseData{DB: base.DB, Log: log}
	return &Data{
		Data:    base,
		Profile: &ProfileData{b},
		Item:    &ItemData{b},
		Static:  &StaticData{b},
		Score:   &ScoreData{b},
	}
}

// baseData is core.data.schema.BaseData for the mai2 stores.
type baseData struct {
	DB  *db.DB
	Log *logging.Logger
}

func (b baseData) warnf(format string, args ...any) {
	if b.Log != nil {
		b.Log.Warnf(format, args...)
	}
}

func (b baseData) errorf(format string, args ...any) {
	if b.Log != nil {
		b.Log.Errorf(format, args...)
	}
}

// sqlArgs collects positional arguments for raw SQL.
type sqlArgs struct{ a []any }

// add appends v and returns its placeholder.
func (s *sqlArgs) add(v any) string {
	s.a = append(s.a, v)
	return "$" + strconv.Itoa(len(s.a))
}

// page appends ORDER BY / LIMIT / OFFSET the way the Python helpers did:
// the ORDER BY only when a limit or offset is given.
func (s *sqlArgs) page(sql, orderBy string, limit, offset *int64) string {
	if (limit != nil || offset != nil) && orderBy != "" {
		sql += " ORDER BY " + orderBy
	}
	if limit != nil {
		sql += " LIMIT " + s.add(*limit)
	}
	if offset != nil {
		sql += " OFFSET " + s.add(*offset)
	}
	return sql
}

// i64 returns a pointer for the Optional[int] parameters.
func i64(v int64) *int64 { return &v }

// upsert is insert(table).values(vals).on_duplicate_key_update(update or vals),
// returning lastrowid or None.
func (b baseData) upsert(ctx context.Context, table string, vals, update *jsonx.Obj) (int64, bool) {
	return b.DB.Upsert(ctx, table, vals, update)
}

// insert is insert(table).values(vals).
func (b baseData) insert(ctx context.Context, table string, vals *jsonx.Obj) (int64, bool) {
	return b.DB.Insert(ctx, table, vals)
}
