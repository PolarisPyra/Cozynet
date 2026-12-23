package store

import (
	"context"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"

	"golang.org/x/crypto/bcrypt"
)

// CreateUser is UserData.create_user. id nil lets the database pick one;
// the other nil pointers are NULL. permission was 1 by default. On a
// duplicate key the row's username, email, password and permissions are
// overwritten (on_duplicate_key_update).
func (u *UserData) CreateUser(ctx context.Context, id *int64, username, email, password *string, permission int64) (int64, bool) {
	if id == nil {
		row := u.DB.One(ctx, `INSERT INTO aime_user (username, email, password, permissions) VALUES ($1, $2, $3, $4)
			ON CONFLICT (username) DO UPDATE SET username = $1, email = $2, password = $3, permissions = $4, last_login_date = now() RETURNING id`,
			optS(username), optS(email), optS(password), permission)
		if row == nil {
			return 0, false
		}
		return row.Int("id"), true
	}
	row := u.DB.One(ctx, `INSERT INTO aime_user (id, username, email, password, permissions) VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (id) DO UPDATE SET username = $2, email = $3, password = $4, permissions = $5, last_login_date = now() RETURNING id`,
		*id, optS(username), optS(email), optS(password), permission)
	if row == nil {
		return 0, false
	}
	u.bumpSeq(ctx, "aime_user")
	return row.Int("id"), true
}

// GetUser is UserData.get_user.
func (u *UserData) GetUser(ctx context.Context, userID int64) db.Row {
	return u.DB.One(ctx, `SELECT * FROM aime_user WHERE id = $1`, userID)
}

// CheckPassword is UserData.check_password (bcrypt).
func (u *UserData) CheckPassword(ctx context.Context, userID int64, passwd []byte) bool {
	usr := u.GetUser(ctx, userID)
	if usr == nil {
		return false
	}
	hash, ok := usr.Get("password").(string)
	if !ok {
		return false
	}
	if len(passwd) == 0 {
		return false
	}
	return bcrypt.CompareHashAndPassword([]byte(hash), passwd) == nil
}

// DeleteUser is UserData.delete_user.
func (u *UserData) DeleteUser(ctx context.Context, userID int64) {
	if !u.DB.Run(ctx, `DELETE FROM aime_user WHERE id = $1`, userID) {
		u.Log.Errorf("Failed to delete user with id %d", userID)
	}
}

// GetUnregisteredUsers is UserData.get_unregistered_users: users without a
// web UI password.
func (u *UserData) GetUnregisteredUsers(ctx context.Context) []db.Row {
	return u.DB.All(ctx, `SELECT * FROM aime_user WHERE password IS NULL`)
}

// FindUserByEmail is UserData.find_user_by_email.
func (u *UserData) FindUserByEmail(ctx context.Context, email string) db.Row {
	return u.DB.One(ctx, `SELECT * FROM aime_user WHERE email = $1`, email)
}

// FindUserByUsername is UserData.find_user_by_username (LIKE %name%).
func (u *UserData) FindUserByUsername(ctx context.Context, username string) []db.Row {
	return u.DB.All(ctx, `SELECT * FROM aime_user WHERE username LIKE $1 ESCAPE '\'`, "%"+escapeLike(username)+"%")
}

// ChangePassword is UserData.change_password (new_passwd is the hash).
func (u *UserData) ChangePassword(ctx context.Context, userID int64, newPasswd string) bool {
	return u.DB.Update(ctx, "aime_user", jsonx.O("password", newPasswd), "id = ?", userID)
}

// ChangeUsername is UserData.change_username.
func (u *UserData) ChangeUsername(ctx context.Context, userID int64, newName string) bool {
	return u.DB.Update(ctx, "aime_user", jsonx.O("username", newName), "id = ?", userID)
}

// GetUserByUsername is UserData.get_user_by_username.
func (u *UserData) GetUserByUsername(ctx context.Context, username string) db.Row {
	return u.DB.One(ctx, `SELECT * FROM aime_user WHERE username = $1`, username)
}

// ChangePermission is UserData.change_permission.
func (u *UserData) ChangePermission(ctx context.Context, userID, newPerms int64) bool {
	return u.DB.Update(ctx, "aime_user", jsonx.O("permissions", newPerms), "id = ?", userID)
}

// ChangeEmail is UserData.change_email.
func (u *UserData) ChangeEmail(ctx context.Context, userID int64, newEmail string) bool {
	return u.DB.Update(ctx, "aime_user", jsonx.O("email", newEmail), "id = ?", userID)
}

// The column list SQLAlchemy produced for campaign_progress JOIN campaign
// (duplicate names get an _1 suffix).
const progressCols = `campaign_progress.id, campaign_progress.user_id, campaign_progress.campaign_id, campaign_progress.is_participating, campaign_progress.progress,
	campaign.id AS id_1, campaign.name, campaign.announce_date, campaign.start_date, campaign.end_date, campaign.distrib_start_date, campaign.distrib_end_date,
	campaign.info0, campaign.info1, campaign.info2, campaign.info3`

const progressJoin = `SELECT ` + progressCols + ` FROM campaign_progress JOIN campaign ON campaign_progress.campaign_id = campaign.id`

const progressGameJoin = `SELECT ` + progressCols + `, campaign_game.campaign_id AS campaign_id_1, campaign_game.game_id
	FROM campaign_progress JOIN campaign ON campaign_progress.campaign_id = campaign.id
	JOIN campaign_game ON campaign_progress.campaign_id = campaign_game.campaign_id`

// GetUserCampaignProgressByCampaign is UserData.get_user_campaign_progress_by_campaign.
func (u *UserData) GetUserCampaignProgressByCampaign(ctx context.Context, userID, campaignID int64) db.Row {
	return u.DB.One(ctx, progressJoin+` WHERE campaign_progress.user_id = $1 AND campaign_progress.campaign_id = $2`, userID, campaignID)
}

// GetUserAllCampaignProgress is UserData.get_user_all_campaign_progress.
func (u *UserData) GetUserAllCampaignProgress(ctx context.Context, userID int64) []db.Row {
	return u.DB.All(ctx, progressJoin+` WHERE campaign_progress.user_id = $1`, userID)
}

// GetUserActiveCampaignProgress is UserData.get_user_active_campaign_progress.
func (u *UserData) GetUserActiveCampaignProgress(ctx context.Context, userID int64) []db.Row {
	return u.DB.All(ctx, progressJoin+` WHERE campaign_progress.user_id = $1 AND (campaign.start_date >= $2 OR campaign.start_date IS NULL) AND (campaign.distrib_end_date < $2 OR campaign.distrib_end_date IS NULL)`, userID, time.Now())
}

// GetUserAllCampaignProgressByGame is UserData.get_user_all_campaign_progress_by_game.
func (u *UserData) GetUserAllCampaignProgressByGame(ctx context.Context, userID int64, gameID string) []db.Row {
	return u.DB.All(ctx, progressGameJoin+` WHERE campaign_progress.user_id = $1 AND campaign_game.game_id = $2`, userID, gameID)
}

// GetUserActiveCampaignProgressByGame is UserData.get_user_active_campaign_progress_by_game.
func (u *UserData) GetUserActiveCampaignProgressByGame(ctx context.Context, userID int64, gameID string) []db.Row {
	return u.DB.All(ctx, progressGameJoin+` WHERE campaign_progress.user_id = $1 AND campaign_game.game_id = $2 AND (campaign.start_date >= $3 OR campaign.start_date IS NULL) AND (campaign.distrib_end_date < $3 OR campaign.distrib_end_date IS NULL)`, userID, gameID, time.Now())
}

// SetUserCampaignIsParticipating is UserData.set_user_campaign_is_participating.
func (u *UserData) SetUserCampaignIsParticipating(ctx context.Context, userID, campaignID int64, isParticipating bool) (int64, bool) {
	id, ok := u.DB.Upsert(ctx, "campaign_progress",
		jsonx.O("user_id", userID, "campaign_id", campaignID, "is_participating", isParticipating),
		jsonx.O("is_participating", isParticipating))
	if !ok {
		u.Log.Errorf("Failed to update campaign participation status for user %d on campaign %d!", userID, campaignID)
		return 0, false
	}
	return id, true
}

// SetUserCampaignProgress is UserData.set_user_campaign_progress.
func (u *UserData) SetUserCampaignProgress(ctx context.Context, userID, campaignID, progress int64) (int64, bool) {
	id, ok := u.DB.Upsert(ctx, "campaign_progress",
		jsonx.O("user_id", userID, "campaign_id", campaignID, "is_participating", 1, "progress", progress),
		jsonx.O("progress", progress))
	if !ok {
		u.Log.Errorf("Failed to update campaign progress for user %d on campaign %d to %d!", userID, campaignID, progress)
		return 0, false
	}
	return id, true
}
