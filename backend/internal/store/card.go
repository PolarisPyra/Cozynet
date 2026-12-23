package store

import (
	"context"
	"fmt"
	"math/big"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// GetCardByAccessCode is CardData.get_card_by_access_code.
func (c *CardData) GetCardByAccessCode(ctx context.Context, accessCode string) db.Row {
	return c.DB.One(ctx, `SELECT * FROM aime_card WHERE access_code = $1`, accessCode)
}

// GetCardById is CardData.get_card_by_id.
func (c *CardData) GetCardById(ctx context.Context, cardID int64) db.Row {
	return c.DB.One(ctx, `SELECT * FROM aime_card WHERE id = $1`, cardID)
}

// UpdateAccessCode is CardData.update_access_code.
func (c *CardData) UpdateAccessCode(ctx context.Context, oldAc, newAc string) {
	if !c.DB.Update(ctx, "aime_card", jsonx.O("access_code", newAc), "access_code = ?", oldAc) {
		c.Log.Errorf("Failed to change card access code from %s to %s", oldAc, newAc)
	}
}

// GetUserIdFromCard is CardData.get_user_id_from_card: (user id, true), or
// (0, false) for None.
func (c *CardData) GetUserIdFromCard(ctx context.Context, accessCode string) (int64, bool) {
	card := c.GetCardByAccessCode(ctx, accessCode)
	if card == nil {
		return 0, false
	}
	return card.Int("user"), true
}

// GetCardBanned is CardData.get_card_banned (nil = no card).
func (c *CardData) GetCardBanned(ctx context.Context, accessCode string) *bool {
	card := c.GetCardByAccessCode(ctx, accessCode)
	if card == nil {
		return nil
	}
	v := card.Bool("is_banned")
	return &v
}

// GetCardLocked is CardData.get_card_locked (nil = no card).
func (c *CardData) GetCardLocked(ctx context.Context, accessCode string) *bool {
	card := c.GetCardByAccessCode(ctx, accessCode)
	if card == nil {
		return nil
	}
	v := card.Bool("is_locked")
	return &v
}

// DeleteCard is CardData.delete_card.
func (c *CardData) DeleteCard(ctx context.Context, cardID int64) {
	if !c.DB.Run(ctx, `DELETE FROM aime_card WHERE id = $1`, cardID) {
		c.Log.Errorf("Failed to delete card with id %d", cardID)
	}
}

// CreateCard is CardData.create_card.
func (c *CardData) CreateCard(ctx context.Context, userID int64, accessCode string) (int64, bool) {
	return c.DB.Insert(ctx, "aime_card", jsonx.O("user", userID, "access_code", accessCode))
}

// UpdateCardLastLogin is CardData.update_card_last_login.
func (c *CardData) UpdateCardLastLogin(ctx context.Context, accessCode string) {
	if !c.DB.Run(ctx, `UPDATE aime_card SET last_login_date = now() WHERE access_code = $1`, accessCode) {
		c.Log.Warnf("Failed to update last login time for %s", accessCode)
	}
}

// GetCardByIdm is CardData.get_card_by_idm.
func (c *CardData) GetCardByIdm(ctx context.Context, idm string) db.Row {
	return c.DB.One(ctx, `SELECT * FROM aime_card WHERE idm = $1`, idm)
}

// GetCardByChipId is CardData.get_card_by_chip_id.
func (c *CardData) GetCardByChipId(ctx context.Context, chipID int64) db.Row {
	return c.DB.One(ctx, `SELECT * FROM aime_card WHERE chip_id = $1`, chipID)
}

// SetChipIdByAccessCode sets chip_id only if it is currently NULL.
func (c *CardData) SetChipIdByAccessCode(ctx context.Context, accessCode string, chipID int64) {
	if !c.DB.Run(ctx, `UPDATE aime_card SET chip_id = $1 WHERE access_code = $2 AND chip_id IS NULL`, chipID, accessCode) {
		c.Log.Errorf("Failed to update chip ID to %d for %s", chipID, accessCode)
	}
}

// SetIdmByAccessCode sets idm only if it is currently NULL or empty.
func (c *CardData) SetIdmByAccessCode(ctx context.Context, accessCode, idm string) {
	if !c.DB.Run(ctx, `UPDATE aime_card SET idm = $1 WHERE access_code = $2 AND (idm IS NULL OR idm = '')`, idm, accessCode) {
		c.Log.Errorf("Failed to update IDm to %s for %s", idm, accessCode)
	}
}

// SetAccessCodeByAccessCode is CardData.set_access_code_by_access_code.
func (c *CardData) SetAccessCodeByAccessCode(ctx context.Context, oldAc, newAc string) {
	if !c.DB.Update(ctx, "aime_card", jsonx.O("access_code", newAc), "access_code = ?", oldAc) {
		c.Log.Errorf("Failed to change card access code from %s to %s", oldAc, newAc)
	}
}

// SetMemoByAccessCode is CardData.set_memo_by_access_code.
func (c *CardData) SetMemoByAccessCode(ctx context.Context, accessCode, memo string) {
	if !c.DB.Update(ctx, "aime_card", jsonx.O("memo", memo), "access_code = ?", accessCode) {
		c.Log.Errorf("Failed to add memo to card %s", accessCode)
	}
}

// ToAccessCode is CardData.to_access_code: a FeliCa IDm/LUID in hex as a
// zero-padded 20 digit decimal access code. Invalid hex is an error (Python
// raised ValueError).
func ToAccessCode(luid string) (string, error) {
	n, ok := pyInt(luid, 16)
	if !ok {
		return "", fmt.Errorf("invalid literal for int() with base 16: %q", luid)
	}
	return fmt.Sprintf("%020d", n), nil
}

// ToIdm is CardData.to_idm: a decimal access code as 16 upper-case hex digits.
func ToIdm(accessCode string) (string, error) {
	n, ok := pyInt(accessCode, 10)
	if !ok {
		return "", fmt.Errorf("invalid literal for int() with base 10: %q", accessCode)
	}
	return fmt.Sprintf("%016X", n), nil
}

// ToAccessCode is the method form of the package function.
func (c *CardData) ToAccessCode(luid string) (string, error) { return ToAccessCode(luid) }

// ToIdm is the method form of the package function.
func (c *CardData) ToIdm(accessCode string) (string, error) { return ToIdm(accessCode) }

// pyInt parses like Python int(s, base): surrounding whitespace, a sign,
// underscores between digits and a 0x prefix for base 16 are accepted.
func pyInt(s string, base int) (*big.Int, bool) {
	s = strings.TrimSpace(s)
	neg := false
	if strings.HasPrefix(s, "-") || strings.HasPrefix(s, "+") {
		neg = s[0] == '-'
		s = s[1:]
	}
	if base == 16 && (strings.HasPrefix(s, "0x") || strings.HasPrefix(s, "0X")) {
		s = s[2:]
	}
	if s == "" || strings.HasPrefix(s, "_") || strings.HasSuffix(s, "_") || strings.Contains(s, "__") {
		return nil, false
	}
	n, ok := new(big.Int).SetString(strings.ReplaceAll(s, "_", ""), base)
	if !ok {
		return nil, false
	}
	if neg {
		n.Neg(n)
	}
	return n, true
}
