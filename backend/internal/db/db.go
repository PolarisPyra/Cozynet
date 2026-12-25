// Package db is the Postgres layer of the port. It mirrors how the Python
// code used SQLAlchemy: raw-ish queries that return rows as ordered maps, and
// insert/upsert helpers that take the dicts games send.
//
// Error handling mirrors core/data/schema/base.py: the "Python-style"
// helpers (One, All, Run, Insert, Upsert, ...) log the error and return a
// nil/false result, so ported store code can keep the "if result is None"
// shape of the original.
package db

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Row is one result row: column name to value, in column order.
// Value types: int64, float64, string, bool, time.Time (wall clock, local),
// decoded JSON (*jsonx.Obj, []any, ...) or nil.
type Row = *jsonx.Obj

// DB wraps a pgx pool.
type DB struct {
	Pool *pgxpool.Pool
	Log  *logging.Logger
}

// Options are the connection settings.
type Options struct {
	Host, User, Password, Name string
	Port                       int
	SSLMode                    string
	MaxConns                   int32
}

// DSN builds a libpq style connection string.
func (o Options) DSN() string {
	ssl := o.SSLMode
	if ssl == "" {
		ssl = "prefer"
	}
	q := func(s string) string {
		return "'" + strings.ReplaceAll(strings.ReplaceAll(s, "\\", "\\\\"), "'", "\\'") + "'"
	}
	return fmt.Sprintf("host=%s port=%d user=%s password=%s dbname=%s sslmode=%s", q(o.Host), o.Port, q(o.User), q(o.Password), q(o.Name), ssl)
}

// Open connects and checks the connection.
func Open(ctx context.Context, o Options, log *logging.Logger) (*DB, error) {
	return open(ctx, o.DSN(), o.MaxConns, log)
}

// OpenDSN connects with a libpq connection string or URL.
func OpenDSN(ctx context.Context, dsn string, log *logging.Logger) (*DB, error) {
	return open(ctx, dsn, 0, log)
}

func open(ctx context.Context, dsn string, maxConns int32, log *logging.Logger) (*DB, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, err
	}
	if maxConns > 0 {
		cfg.MaxConns = maxConns
	} else {
		cfg.MaxConns = 8
	}
	cfg.MaxConnIdleTime = 5 * time.Minute
	if tz := localZoneName(); tz != "" {
		cfg.ConnConfig.RuntimeParams["timezone"] = tz
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return &DB{Pool: pool, Log: log}, nil
}

// Close closes the pool.
func (d *DB) Close() { d.Pool.Close() }

// localZoneName returns the IANA name of the system zone so that now() in
// Postgres and time.Now() in Go agree on wall-clock time, like the Python
// server's naive datetimes did with MySQL.
func localZoneName() string {
	if tz := os.Getenv("TZ"); tz != "" {
		return strings.TrimPrefix(tz, ":")
	}
	if p, err := os.Readlink("/etc/localtime"); err == nil {
		if i := strings.Index(p, "zoneinfo/"); i >= 0 {
			return p[i+len("zoneinfo/"):]
		}
	}
	return ""
}

// Querier is satisfied by *pgxpool.Pool and pgx.Tx.
type Querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

type txKey struct{}

// querier returns the active transaction attached to ctx by InTx, or the pool.
func (d *DB) querier(ctx context.Context) Querier {
	if tx, ok := ctx.Value(txKey{}).(pgx.Tx); ok && tx != nil {
		return tx
	}
	return d.Pool
}

// Query runs a SELECT and returns all rows.
func (d *DB) Query(ctx context.Context, sql string, args ...any) ([]Row, error) {
	return query(ctx, d.querier(ctx), sql, args...)
}

// QueryOne returns the first row or nil.
func (d *DB) QueryOne(ctx context.Context, sql string, args ...any) (Row, error) {
	rows, err := query(ctx, d.querier(ctx), sql, args...)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return rows[0], nil
}

// Exec runs a statement and returns the affected row count.
func (d *DB) Exec(ctx context.Context, sql string, args ...any) (int64, error) {
	tag, err := d.querier(ctx).Exec(ctx, sql, normArgs(args)...)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

// All is the Python-style query: rows, an empty non-nil slice when there are
// none, or nil (after logging) on error.
func (d *DB) All(ctx context.Context, sql string, args ...any) []Row {
	rows, err := d.Query(ctx, sql, args...)
	if err != nil {
		d.logErr(sql, err)
		return nil
	}
	return rows
}

// One is the Python-style fetchone: the first row, or nil when there is none
// or on error (logged).
func (d *DB) One(ctx context.Context, sql string, args ...any) Row {
	r, err := d.QueryOne(ctx, sql, args...)
	if err != nil {
		d.logErr(sql, err)
		return nil
	}
	return r
}

// Run is the Python-style execute for UPDATE/DELETE: true on success.
func (d *DB) Run(ctx context.Context, sql string, args ...any) bool {
	_, err := d.Exec(ctx, sql, args...)
	if err != nil {
		d.logErr(sql, err)
		return false
	}
	return true
}

// RunCount is Run that also returns the affected row count (Python: result.rowcount).
func (d *DB) RunCount(ctx context.Context, sql string, args ...any) (int64, bool) {
	n, err := d.Exec(ctx, sql, args...)
	if err != nil {
		d.logErr(sql, err)
		return 0, false
	}
	return n, true
}

// Scalar returns the first column of the first row, or nil.
func (d *DB) Scalar(ctx context.Context, sql string, args ...any) any {
	r := d.One(ctx, sql, args...)
	if r == nil || r.Len() == 0 {
		return nil
	}
	return r.Get(r.Keys()[0])
}

func (d *DB) logErr(sql string, err error) {
	if d.Log != nil {
		d.Log.Errorf("SQL error %v | %s", err, oneLine(sql))
	}
}

func oneLine(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

func query(ctx context.Context, q Querier, sql string, args ...any) ([]Row, error) {
	rows, err := q.Query(ctx, sql, normArgs(args)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	fds := rows.FieldDescriptions()
	out := []Row{}
	for rows.Next() {
		vals, err := rows.Values()
		if err != nil {
			return nil, err
		}
		raw := rows.RawValues()
		r := jsonx.New()
		for i, fd := range fds {
			r.Set(fd.Name, normValue(fd.DataTypeOID, vals[i], raw[i]))
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

const (
	oidJSON  = 114
	oidJSONB = 3802
)

// normValue converts driver values into the types documented on Row.
func normValue(oid uint32, v any, raw []byte) any {
	if v == nil {
		return nil
	}
	switch oid {
	case oidJSON, oidJSONB:
		b := raw
		if oid == oidJSONB && len(b) > 0 && b[0] == 1 {
			b = b[1:]
		}
		if dv, err := jsonx.Decode(b); err == nil {
			return dv
		}
		return v
	}
	switch x := v.(type) {
	case int16:
		return int64(x)
	case int32:
		return int64(x)
	case int64:
		return x
	case float32:
		return float64(x)
	case time.Time:
		// timestamp without time zone comes back as UTC carrying the wall
		// clock; reinterpret it as local wall clock (Python naive datetime).
		return time.Date(x.Year(), x.Month(), x.Day(), x.Hour(), x.Minute(), x.Second(), x.Nanosecond(), time.Local)
	}
	return v
}

// normArgs converts loosely-typed arguments for query parameters.
func normArgs(args []any) []any {
	out := make([]any, len(args))
	for i, a := range args {
		switch x := a.(type) {
		case jsonxNumber:
			out[i] = string(x)
		case int:
			out[i] = int64(x)
		case *jsonx.Obj, []any:
			out[i] = jsonRaw(jsonx.MustMarshal(x))
		case time.Time:
			out[i] = wallUTC(x)
		default:
			out[i] = a
		}
	}
	return out
}

// IsUniqueViolation reports whether err is a duplicate-key error.
func IsUniqueViolation(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && pe.Code == "23505"
}

// Tx runs fn inside a transaction.
func (d *DB) Tx(ctx context.Context, fn func(tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, d.Pool, fn)
}

// InTx runs fn inside a transaction attached to the context so every DB method
// called with that context shares the transaction. Nested calls use a
// savepoint. If the transaction rolls back, any SkipUnchanged cache on ctx is
// invalidated so uncommitted writes are not remembered.
func (d *DB) InTx(ctx context.Context, fn func(ctx context.Context) error) error {
	if d == nil || d.Pool == nil {
		return fn(ctx)
	}
	var skip *Skip
	var snap skipSnapshot
	if skip = skipFrom(ctx); skip != nil {
		snap = skip.snapshot()
	}
	run := func(tx pgx.Tx) error {
		return fn(context.WithValue(ctx, txKey{}, tx))
	}
	var err error
	if parent, ok := ctx.Value(txKey{}).(pgx.Tx); ok && parent != nil {
		err = pgx.BeginFunc(ctx, parent, run)
	} else {
		err = pgx.BeginFunc(ctx, d.Pool, run)
	}
	if err != nil && skip != nil {
		skip.rollback(snap)
	}
	return err
}
