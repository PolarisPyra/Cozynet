package store

import (
	"context"
	"crypto/rand"
	"fmt"
	"math/big"
	"os"

	"golang.org/x/crypto/bcrypt"
)

// CreateOwner is core/data/database.py Data.create_owner: a "sysowner" user
// with permission 255, a random 20 character password and a card with the
// given access code (Python default "00000000000000000000"). email nil is NULL.
func (d *Data) CreateOwner(ctx context.Context, email *string, code string) {
	const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
	pw := make([]byte, 20)
	for i := range pw {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
		if err != nil {
			d.Log.Errorf("Failed to create owner with email %s", pyOptS(email))
			return
		}
		pw[i] = alphabet[n.Int64()]
	}
	hash, err := bcrypt.GenerateFromPassword(pw, bcrypt.DefaultCost)
	if err != nil {
		d.Log.Errorf("Failed to create owner with email %s", pyOptS(email))
		return
	}
	username, hs := "sysowner", string(hash)
	userID, ok := d.User.CreateUser(ctx, nil, &username, email, &hs, 255)
	if !ok {
		d.Log.Errorf("Failed to create owner with email %s", pyOptS(email))
		return
	}
	d.DB.Run(ctx, `INSERT INTO diana_user_roles ("user", role_id, granted_by, reason)
		SELECT $1, id, $1, 'initial sysowner bootstrap' FROM diana_roles WHERE name = 'owner'
		ON CONFLICT ("user", role_id) DO NOTHING`, userID)
	if _, ok := d.Card.CreateCard(ctx, userID, code); !ok {
		d.Log.Errorf("Failed to create card for owner with id %d", userID)
		return
	}
	d.Log.Warnf("Successfully created owner with email %s and access code %s. Make sure to change the initial password and assign a real card ASAP!", pyOptS(email), code)
	fmt.Fprintf(os.Stderr, "Initial sysowner password (shown once, not persisted to log): %s\n", string(pw))
}
