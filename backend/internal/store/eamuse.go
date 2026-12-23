package store

import (
	"context"
	"crypto/rand"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// The e-amusement tables of core/data/schema (eamuse_card, refid, paseli_*)
// and the bemani machine lookups.

const hexUpper = "0123456789ABCDEF"

func randHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	for i := range b {
		b[i] = hexUpper[b[i]&15]
	}
	return string(b)
}

// GetEamuseCardByAccessCode is CardData.get_eamuse_card_by_access_code.
func (c *CardData) GetEamuseCardByAccessCode(ctx context.Context, accessCode string) db.Row {
	return c.DB.One(ctx, `SELECT * FROM eamuse_card WHERE access_code = $1`, accessCode)
}

// GetEamuseCardByIdm is CardData.get_eamuse_card_by_idm.
func (c *CardData) GetEamuseCardByIdm(ctx context.Context, idm string) db.Row {
	return c.DB.One(ctx, `SELECT * FROM eamuse_card WHERE idm = $1`, idm)
}

// GetEamuseCardById is CardData.get_eamuse_card_by_id.
func (c *CardData) GetEamuseCardById(ctx context.Context, id int64) db.Row {
	return c.DB.One(ctx, `SELECT * FROM eamuse_card WHERE id = $1`, id)
}

// CreateEamuseCard is CardData.create_eamuse_card.
func (c *CardData) CreateEamuseCard(ctx context.Context, userID int64, accessCode string) (int64, bool) {
	id, ok := c.DB.Insert(ctx, "eamuse_card", jsonx.O("user", userID, "access_code", accessCode))
	if !ok {
		c.Log.Errorf("Failed to create eamuse card %s for user %d", accessCode, userID)
	}
	return id, ok
}

// SetEamuseIdmByCardId is CardData.set_eamuse_idm_by_card_id.
func (c *CardData) SetEamuseIdmByCardId(ctx context.Context, cardID int64, idm string) {
	if !c.DB.Update(ctx, "eamuse_card", jsonx.O("idm", idm), "id = ?", cardID) {
		c.Log.Errorf("Failed to set idm %s on eamuse card %d", idm, cardID)
	}
}

// SetEamuseCardPin is UserData.set_eamuse_card_pin.
func (u *UserData) SetEamuseCardPin(ctx context.Context, cardID int64, pin string) {
	if !u.DB.Update(ctx, "eamuse_card", jsonx.O("pin", pin), "id = ?", cardID) {
		u.Log.Errorf("Failed to set pin on eamuse card %d", cardID)
	}
}

// GetRefidByUser is UserData.get_refid_by_user; cardID nil means any card.
func (u *UserData) GetRefidByUser(ctx context.Context, userID int64, game string, version int, cardID *int64) (string, bool) {
	var r db.Row
	if cardID != nil {
		r = u.DB.One(ctx, `SELECT id FROM refid WHERE "user" = $1 AND game = $2 AND version = $3 AND eamuse_card = $4`, userID, game, version, *cardID)
	} else {
		r = u.DB.One(ctx, `SELECT id FROM refid WHERE "user" = $1 AND game = $2 AND version = $3`, userID, game, version)
	}
	if r == nil {
		return "", false
	}
	return r.Str("id"), true
}

// GetRefidInfoByRefid is UserData.get_refid_info_by_refid.
func (u *UserData) GetRefidInfoByRefid(ctx context.Context, refid string) db.Row {
	return u.DB.One(ctx, `SELECT * FROM refid WHERE id = $1`, refid)
}

// UpdateRefidVersion is UserData.update_refid_version.
func (u *UserData) UpdateRefidVersion(ctx context.Context, refid string, version int) {
	if !u.DB.Update(ctx, "refid", jsonx.O("version", version), "id = ?", refid) {
		u.Log.Errorf("Failed to update refid %s to version %d", refid, version)
	}
}

// GetUserIdByRefid is UserData.get_user_id_by_refid.
func (u *UserData) GetUserIdByRefid(ctx context.Context, refid string) (int64, bool) {
	r := u.GetRefidInfoByRefid(ctx, refid)
	if r == nil {
		return 0, false
	}
	return r.Int("user"), true
}

// CreateRefid is UserData.create_refid: a random 16 hex digit id.
func (u *UserData) CreateRefid(ctx context.Context, userID int64, game string, version int, cardID *int64) (string, bool) {
	for range 5 {
		id := randHex(16)
		vals := jsonx.O("id", id, "user", userID, "game", game, "version", version)
		if cardID != nil {
			vals.Set("eamuse_card", *cardID)
		}
		_, err := u.DB.InsertE(ctx, "refid", vals)
		if err == nil {
			return id, true
		}
		if !db.IsUniqueViolation(err) {
			u.Log.Errorf("Failed to create refid for user %d game %s v%d: %v", userID, game, version, err)
			return "", false
		}
	}
	return "", false
}

// CreatePaseliSession is UserData.create_paseli_session.
func (u *UserData) CreatePaseliSession(ctx context.Context, userID, machineID int64, game string) (string, bool) {
	id := randHex(16)
	if _, ok := u.DB.Insert(ctx, "paseli_session", jsonx.O("id", id, "user", userID, "machine", machineID, "game", game)); !ok {
		return "", false
	}
	return id, true
}

// ClosePaseliSession is UserData.close_paseli_session.
func (u *UserData) ClosePaseliSession(ctx context.Context, id string) {
	u.DB.Run(ctx, `UPDATE paseli_session SET closed = now() WHERE id = $1`, id)
}

// GetOpenPaseliSessionsByUser is UserData.get_open_paseli_sessions_by_user.
func (u *UserData) GetOpenPaseliSessionsByUser(ctx context.Context, userID int64) []db.Row {
	return u.DB.All(ctx, `SELECT * FROM paseli_session WHERE "user" = $1 AND closed IS NULL`, userID)
}

// GetPaseliSessionById is UserData.get_paseli_session_by_id.
func (u *UserData) GetPaseliSessionById(ctx context.Context, id string) db.Row {
	return u.DB.One(ctx, `SELECT * FROM paseli_session WHERE id = $1`, id)
}

// PutPaseliTransaction is UserData.put_paseli_transaction.
func (u *UserData) PutPaseliTransaction(ctx context.Context, seshID string, txNum, amount int64, detail, readable string) {
	u.DB.Run(ctx, `INSERT INTO paseli_transaction (sesh_id, tx_num, ammount, detail, detail_readable) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (sesh_id, tx_num) DO NOTHING`,
		seshID, txNum, amount, detail, readable)
}

// GetPaseliBalanceByUserArcade is UserData.get_paseli_balance_by_user_arcade
// (arcade nil = the global wallet).
func (u *UserData) GetPaseliBalanceByUserArcade(ctx context.Context, userID int64, arcade *int64) db.Row {
	return u.DB.One(ctx, `SELECT * FROM paseli_balance WHERE "user" = $1 AND arcade IS NOT DISTINCT FROM $2`, userID, optI(arcade))
}

// CreatePaseliBalance is UserData.create_paseli_balance.
func (u *UserData) CreatePaseliBalance(ctx context.Context, userID int64, arcade *int64, start int64) {
	if u.GetPaseliBalanceByUserArcade(ctx, userID, arcade) != nil {
		return
	}
	u.DB.Run(ctx, `INSERT INTO paseli_balance ("user", arcade, balance) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, userID, optI(arcade), start)
}

// SpendPaseliBalanceById atomically deducts amount when balance >= amount and
// returns the new balance and true, or (0, false) if funds are insufficient.
func (u *UserData) SpendPaseliBalanceById(ctx context.Context, id, amount int64) (int64, bool) {
	if amount <= 0 {
		return 0, false
	}
	row := u.DB.One(ctx, `UPDATE paseli_balance SET balance = balance - $2, ammount_spend = COALESCE(ammount_spend, 0) + $2 WHERE id = $1 AND balance >= $2 RETURNING balance`, id, amount)
	if row == nil {
		return 0, false
	}
	return row.Int("balance"), true
}

// GetBemaniMachine is ArcadeData.get_bemani_machine: by pcbid, then by the
// serial embedded in a generated pcbid.
func (a *ArcadeData) GetBemaniMachine(ctx context.Context, pcbid string) db.Row {
	if pcbid == "" {
		return nil
	}
	if r := a.DB.One(ctx, `SELECT * FROM machine WHERE pcbid = $1`, pcbid); r != nil {
		return r
	}
	cab, ok := a.FromPcbid(pcbid)
	if !ok {
		return nil
	}
	return a.DB.One(ctx, `SELECT * FROM machine WHERE serial = $1`, cab)
}

// GetMachineOwner is ArcadeData.get_machine_owner: the arcade's owner when
// it has exactly one.
func (a *ArcadeData) GetMachineOwner(ctx context.Context, pcbid string) (int64, bool) {
	m := a.GetBemaniMachine(ctx, pcbid)
	if m == nil {
		return 0, false
	}
	owners := a.GetArcadeOwners(ctx, m.Int("arcade"))
	if len(owners) != 1 {
		return 0, false
	}
	return owners[0].Int("user"), true
}
