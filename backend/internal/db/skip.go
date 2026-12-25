package db

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// Skip remembers the rows of the tables an import writes, so that it can leave
// out the writes that would change nothing. With --ssh every write is a round
// trip to the server, and most of an import has been imported before.
type Skip struct {
	mu     sync.Mutex
	tables map[string]map[string]knownRow

	created, changed, same int
}

// knownRow has the columns whose stored value is known.
type knownRow map[string]any

type skipKey struct{}

// SkipUnchanged returns a context with which upserts skip rows that are already
// as they should be. It is for imports: nothing else may write the same tables
// in the meantime.
func SkipUnchanged(ctx context.Context) (context.Context, *Skip) {
	s := &Skip{tables: map[string]map[string]knownRow{}}
	return context.WithValue(ctx, skipKey{}, s), s
}

func skipFrom(ctx context.Context) *Skip {
	s, _ := ctx.Value(skipKey{}).(*Skip)
	return s
}

// Counts returns how many upserts added a row, changed one and were skipped.
func (s *Skip) Counts() (created, changed, same int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.created, s.changed, s.same
}

type skipSnapshot struct {
	created, changed, same int
}

func (s *Skip) snapshot() skipSnapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	return skipSnapshot{s.created, s.changed, s.same}
}

func (s *Skip) rollback(snap skipSnapshot) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.tables = map[string]map[string]knownRow{}
	s.created, s.changed, s.same = snap.created, snap.changed, snap.same
}

// Count adds rows the caller itself wrote or skipped.
func Count(ctx context.Context, created, changed, same int) {
	if s := skipFrom(ctx); s != nil {
		s.mu.Lock()
		s.created += created
		s.changed += changed
		s.same += same
		s.mu.Unlock()
	}
}

// find returns the rows p would be in and its key there. The rows are read from
// the database the first time: those of the version if the table has versions.
// They are nil when p has no complete key.
func (s *Skip) find(ctx context.Context, d *DB, t *Table, target []string, p prepared) (map[string]knownRow, string, error) {
	key, scope := "", t.Name
	sql, args := "SELECT * FROM "+Q(t.Name), []any(nil)
	for _, c := range target {
		v := p.get(c)
		if v == nil {
			return nil, "", nil
		}
		key += keyPart(v)
		if c == "version" {
			scope += keyPart(v)
			sql += " WHERE " + Q(c) + " = $1"
			args = []any{v}
		}
	}
	rows, ok := s.tables[scope]
	if !ok {
		stored, err := d.Query(ctx, sql, args...)
		if err != nil {
			return nil, "", err
		}
		rows = make(map[string]knownRow, len(stored))
		for _, r := range stored {
			known, k := knownRow{}, ""
			r.Range(func(c string, v any) bool {
				known[c] = v
				return true
			})
			for _, c := range target {
				k += keyPart(known[c])
			}
			rows[k] = known
		}
		s.tables[scope] = rows
	}
	return rows, key, nil
}

func keyPart(v any) string {
	if t, ok := v.(time.Time); ok {
		v = wallUTC(t)
	}
	return fmt.Sprintf("%T:%v\x00", v, v)
}

// unchanged reports whether the row is there and sets would leave it as it is.
func (s *Skip) unchanged(ctx context.Context, d *DB, t *Table, target []string, p prepared, sets []Set) (int64, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	rows, key, err := s.find(ctx, d, t, target, p)
	if err != nil {
		return 0, false, err
	}
	row, ok := rows[key]
	if !ok {
		return 0, false, nil
	}
	for _, set := range sets {
		stored, ok := row[set.Col]
		if !ok || !sameValue(stored, set.after(stored)) {
			return 0, false, nil
		}
	}
	s.same++
	id, _ := row["id"].(int64)
	return id, true, nil
}

// wrote takes over what an upsert has just written.
func (s *Skip) wrote(ctx context.Context, d *DB, t *Table, target []string, p prepared, sets []Set, touched []string, id int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	rows, key, err := s.find(ctx, d, t, target, p)
	if err != nil || rows == nil {
		s.created++
		return
	}
	row, ok := rows[key]
	if !ok {
		s.created++
		row = knownRow{"id": id}
		for i, c := range p.cols {
			row[c] = p.vals[i]
		}
		rows[key] = row
		return
	}
	s.changed++
	for _, set := range sets {
		row[set.Col] = set.after(row[set.Col])
	}
	for _, c := range touched {
		delete(row, c)
	}
}

// sameValue compares a stored value with a coerced one.
func sameValue(a, b any) bool {
	if b, ok := b.(json.RawMessage); ok {
		return bytes.Equal(jsonx.MustMarshal(a), b)
	}
	switch a := a.(type) {
	case nil:
		return b == nil
	case int64, float64, string, bool:
		return a == b
	case time.Time:
		b, ok := b.(time.Time)
		return ok && wallUTC(a).Equal(wallUTC(b).Round(time.Microsecond))
	}
	return false
}
