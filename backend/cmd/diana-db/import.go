package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// importOptions are the import-mysql flags.
type importOptions struct {
	Truncate bool // empty the target tables first instead of refusing
}

// importMySQL copies every table the Postgres schema knows from a MySQL or
// MariaDB ARTEMiS database. Everything runs in one Postgres transaction, so
// a failure leaves the target untouched. Tables are loaded in migration
// (foreign key) order and the id sequences are moved past the copied ids.
func importMySQL(ctx context.Context, d *db.DB, dsn string, opts importOptions, log *logging.Logger) error {
	mcfg, err := mysql.ParseDSN(dsn)
	if err != nil {
		return fmt.Errorf("bad MySQL DSN: %w", err)
	}
	mcfg.ParseTime = true
	mcfg.Loc = time.UTC // naive DATETIMEs: keep the wall clock
	if mcfg.Params == nil {
		mcfg.Params = map[string]string{}
	}
	if _, ok := mcfg.Params["charset"]; !ok {
		mcfg.Params["charset"] = "utf8mb4"
	}
	src, err := sql.Open("mysql", mcfg.FormatDSN())
	if err != nil {
		return err
	}
	defer src.Close()
	if err := src.PingContext(ctx); err != nil {
		return fmt.Errorf("connect to MySQL: %w", err)
	}

	srcTables := map[string]bool{}
	rows, err := src.QueryContext(ctx, "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()")
	if err != nil {
		return err
	}
	for rows.Next() {
		var n string
		if err := rows.Scan(&n); err != nil {
			rows.Close()
			return err
		}
		srcTables[n] = true
	}
	rows.Close()

	order, err := db.TableOrder()
	if err != nil {
		return err
	}
	var todo []string
	for _, t := range order {
		if _, ok := db.Lookup(t); !ok {
			continue
		}
		if srcTables[t] {
			todo = append(todo, t)
		} else {
			log.Warnf("%s: not in the source database, left empty", t)
		}
	}
	known := map[string]bool{}
	for _, t := range order {
		known[t] = true
	}
	for t := range srcTables {
		if !known[t] && t != "alembic_version" {
			log.Debugf("%s: not part of the Go port, skipped", t)
		}
	}

	tx, err := d.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if opts.Truncate {
		q := make([]string, len(todo))
		for i, t := range todo {
			q[i] = db.Q(t)
		}
		if len(q) > 0 {
			if _, err := tx.Exec(ctx, "TRUNCATE "+strings.Join(q, ", ")+" RESTART IDENTITY CASCADE"); err != nil {
				return fmt.Errorf("truncate: %w", err)
			}
		}
	} else {
		var full []string
		for _, t := range todo {
			var has bool
			if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM "+db.Q(t)+")").Scan(&has); err != nil {
				return err
			}
			if has {
				full = append(full, t)
			}
		}
		if len(full) > 0 {
			return fmt.Errorf("target tables are not empty (%s); rerun with --truncate to replace their contents", strings.Join(full, ", "))
		}
	}

	var total int64
	for _, t := range todo {
		n, err := copyTable(ctx, src, tx, db.T(t), log)
		if err != nil {
			return fmt.Errorf("%s: %w", t, err)
		}
		total += n
		if n > 0 {
			log.Infof("%s: %d rows", t, n)
		} else {
			log.Debugf("%s: 0 rows", t)
		}
	}
	for _, t := range todo {
		if !db.T(t).HasID() {
			continue
		}
		var seq *string
		if err := tx.QueryRow(ctx, "SELECT pg_get_serial_sequence($1, 'id')", db.Q(t)).Scan(&seq); err != nil {
			return fmt.Errorf("%s: find id sequence: %w", t, err)
		}
		if seq == nil {
			continue // id is not generated (e.g. a text key)
		}
		sq := fmt.Sprintf("SELECT setval($1::regclass, COALESCE(max(id), 1), max(id) IS NOT NULL) FROM %s", db.Q(t))
		if _, err := tx.Exec(ctx, sq, *seq); err != nil {
			return fmt.Errorf("%s: reset id sequence: %w", t, err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	log.Infof("Imported %d rows into %d tables", total, len(todo))
	return nil
}

func copyTable(ctx context.Context, src *sql.DB, tx pgx.Tx, t *db.Table, log *logging.Logger) (int64, error) {
	probe, err := src.QueryContext(ctx, "SELECT * FROM `"+t.Name+"` LIMIT 0")
	if err != nil {
		return 0, err
	}
	srcCols, err := probe.Columns()
	probe.Close()
	if err != nil {
		return 0, err
	}
	var cols []*db.Column
	var names, sel []string
	for _, c := range srcCols {
		pc, ok := t.Col(c)
		if !ok {
			log.Warnf("%s.%s: column not in the Postgres schema, dropped", t.Name, c)
			continue
		}
		cols = append(cols, pc)
		names = append(names, c)
		sel = append(sel, "`"+c+"`")
	}
	if len(cols) == 0 {
		return 0, nil
	}
	rows, err := src.QueryContext(ctx, "SELECT "+strings.Join(sel, ", ")+" FROM `"+t.Name+"`")
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	raw := make([]any, len(cols))
	ptrs := make([]any, len(cols))
	for i := range raw {
		ptrs[i] = &raw[i]
	}
	var rowErr error
	n, err := tx.CopyFrom(ctx, pgx.Identifier{t.Name}, names, pgx.CopyFromFunc(func() ([]any, error) {
		if !rows.Next() {
			return nil, rows.Err()
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		out := make([]any, len(cols))
		for i, c := range cols {
			v, err := convertValue(c, raw[i])
			if err != nil {
				rowErr = fmt.Errorf("column %s: %w", c.Name, err)
				return nil, rowErr
			}
			out[i] = v
		}
		return out, nil
	}))
	if rowErr != nil {
		return n, rowErr
	}
	return n, err
}

// convertValue turns a MySQL driver value into what the Postgres column
// takes.
func convertValue(c *db.Column, v any) (any, error) {
	if b, ok := v.([]byte); ok {
		s := string(b)
		if c.Kind == db.KJSON {
			if strings.TrimSpace(s) == "" || !json.Valid(b) {
				if c.Nullable {
					return nil, nil
				}
				return nil, fmt.Errorf("invalid JSON %q", truncate(s, 60))
			}
			return json.RawMessage(append([]byte(nil), b...)), nil
		}
		v = s
	}
	switch x := v.(type) {
	case nil:
		return nil, nil
	case string:
		if !utf8.ValidString(x) {
			x = strings.ToValidUTF8(x, "\uFFFD")
		}
		if strings.ContainsRune(x, 0) {
			x = strings.ReplaceAll(x, "\x00", "")
		}
		if c.Kind == db.KTime && strings.HasPrefix(x, "0000-00-00") {
			if c.Nullable {
				return nil, nil
			}
			return time.Date(1, 1, 1, 0, 0, 0, 0, time.UTC), nil
		}
		v = x
	case time.Time:
		if x.IsZero() && c.Nullable {
			return nil, nil
		}
	}
	if c.Kind == db.KJSON {
		return json.RawMessage(jsonx.MustMarshal(v)), nil
	}
	return db.Coerce(c, v)
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}
