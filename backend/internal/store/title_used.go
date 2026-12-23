package store

import (
	"context"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// escapeLike escapes \, % and _ for use in a LIKE ... ESCAPE '\' pattern.
func escapeLike(s string) string { return likeEscaper.Replace(s) }

// GetMachine is ArcadeData.get_machine: by serial (11 chars: exact 11-char
// prefix match, 15 chars: exact; dashes removed) or by id when serial is "".
func (a *ArcadeData) GetMachine(ctx context.Context, serial string, id int64) db.Row {
	if serial != "" {
		serial = strings.ReplaceAll(serial, "-", "")
		switch len(serial) {
		case 11:
			return a.DB.One(ctx, `SELECT * FROM machine WHERE left(serial, 11) = $1 LIMIT 1`, serial)
		case 15:
			return a.DB.One(ctx, `SELECT * FROM machine WHERE serial = $1 LIMIT 1`, serial)
		}
		a.Log.Errorf("core.data.schema.arcade: Malformed serial %s", serial)
		return nil
	}
	if id != 0 {
		return a.DB.One(ctx, `SELECT * FROM machine WHERE id = $1`, id)
	}
	a.Log.Errorf("core.data.schema.arcade: Need either serial or ID to look up!")
	return nil
}

// LogEvent is BaseData.log_event. Optional ints use 0 for None; optional
// strings use "" for None. details nil is {}.
func (b *BaseData) LogEvent(ctx context.Context, system, typ string, severity int, message string, details *jsonx.Obj, user, arcade, machine int64, ip, game, version string) (int64, bool) {
	if details == nil {
		details = jsonx.New()
	}
	opt := func(n int64) any {
		if n == 0 {
			return nil
		}
		return n
	}
	optS := func(s string) any {
		if s == "" {
			return nil
		}
		return s
	}
	id, ok := b.DB.Insert(ctx, "event_log", jsonx.O(
		"system", system, "type", typ, "severity", severity,
		"user", opt(user), "arcade", opt(arcade), "machine", opt(machine),
		"ip", optS(ip), "game", optS(game), "version", optS(version),
		// Python stored json.dumps(details) in the JSON column, so the column
		// holds a JSON string; kept for compatibility with imported rows.
		"message", message, "details", jsonx.PyDumps(details, true),
	))
	if !ok {
		b.Log.Errorf("core.data.schema.base: Failed to insert event into event log! system = %s, type = %s, severity = %d, message = %s", system, typ, severity, message)
		return 0, false
	}
	return id, true
}

// GetUserCards is CardData.get_user_cards.
func (c *CardData) GetUserCards(ctx context.Context, aimeID int64) []db.Row {
	return c.DB.All(ctx, `SELECT * FROM aime_card WHERE "user" = $1`, aimeID)
}
