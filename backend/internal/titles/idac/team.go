package idac

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// Teams (3.x). The client only shows what the server decides, so the rules
// here are Diana's own: league points of a play go to the member, the team and
// its tokens, and only the leader manages the team.

const (
	roleMember = 0
	roleLeader = 1

	actionLeader   = 1
	actionJoined   = 2
	actionLeft     = 3
	actionFirstWin = 4 // points earned, see earnedAction

	joinOK, joinNotFound, joinFull, joinError = 0, 1, 2, 3 // ETeamJoinStatusId

	controlOK, controlError = 0, 2 // ETeamManageMemberControlResultId

	rewardTeamLogo = 36
)

var (
	errTeamFull = errors.New("team is full")
	errInTeam   = errors.New("already in a team")
)

// earnedAction is the activity for passing 1000, 5000, 10000, 20000 ...
// 100000 points, 0 when old to cur passes none.
func earnedAction(old, cur int64) int {
	action := 0
	for i, limit := range []int64{1000, 5000, 10000, 20000, 30000, 40000, 50000, 60000, 70000, 80000, 90000, 100000} {
		if old < limit && cur >= limit {
			action = actionFirstWin + i
		}
	}
	return action
}

// TeamOf returns the user's team with their membership (role, member_point,
// daily_bonus, weekly_bonus, bonus_date, "order"), nil without a team.
func (d *Data) TeamOf(ctx context.Context, uid int64) db.Row {
	return d.DB.One(ctx, `SELECT t.*, m.role, m.point AS member_point, m.daily_bonus, m.weekly_bonus, m.bonus_date,
		(SELECT count(*) + 1 FROM idac_team_member o WHERE o.team = t.id AND o.point > m.point) AS "order"
		FROM idac_team_member m JOIN idac_team t ON t.id = m.team WHERE m."user" = $1 AND m."version" = $2`, uid, d.ver)
}

// Members lists a team by points, with the profile, grade and avatar.
func (d *Data) Members(ctx context.Context, team int64) []db.Row {
	return d.DB.All(ctx, `SELECT m."user" AS id, m.role, m.point, p.username, p.last_play_date, r.grade,
		a.sex, a.face, a.eye, a.mouth, a.hair, a.glasses, a.face_accessory, a.body, a.body_accessory, a.behind, a.bg, a.effect, a.special
		FROM idac_team_member m
		LEFT JOIN idac_profile p ON p."user" = m."user" AND p."version" = m."version"
		LEFT JOIN idac_profile_rank r ON r."user" = m."user" AND r."version" = m."version"
		LEFT JOIN idac_profile_avatar a ON a."user" = m."user"
		WHERE m.team = $1 ORDER BY m.point DESC, m.id`, team)
}

func (d *Data) memberCount(ctx context.Context, team int64) int64 {
	return jsonx.ToInt(d.DB.Scalar(ctx, `SELECT count(*) FROM idac_team_member WHERE team = $1`, team))
}

const addActivity = `INSERT INTO idac_team_activity (team, username, action_id)
	VALUES ($1, (SELECT username FROM idac_profile WHERE "user" = $2 AND "version" = $3), $4)`

// withPassword runs fn with new eight digit passwords until one is free; the
// password alone finds a team, so it is unique.
func withPassword(fn func(password string) error) error {
	var err error
	for range 5 {
		var n *big.Int
		if n, err = rand.Int(rand.Reader, big.NewInt(100_000_000)); err != nil {
			return err
		}
		if err = fn(fmt.Sprintf("%08d", n)); !db.IsUniqueViolation(err) {
			return err
		}
	}
	return err
}

// CreateTeam makes a team led by the user.
func (d *Data) CreateTeam(ctx context.Context, uid int64, name string, invite, country, store int64) error {
	return withPassword(func(password string) error {
		return d.DB.Tx(ctx, func(tx pgx.Tx) error {
			var id int64
			err := tx.QueryRow(ctx, `INSERT INTO idac_team ("version", name, password, auto_invite_flag, country, store)
				VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, d.ver, name, password, invite, country, store).Scan(&id)
			if err != nil {
				return err
			}
			return d.addMember(ctx, tx, uid, id, roleLeader, actionLeader)
		})
	})
}

// JoinTeam adds the user unless the team is full.
func (d *Data) JoinTeam(ctx context.Context, uid, team, limit int64) error {
	return d.DB.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockTeam(ctx, tx, team, d.ver); err != nil {
			return err
		}
		var count int64
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM idac_team_member WHERE team = $1`, team).Scan(&count); err != nil {
			return err
		}
		if count >= limit {
			return errTeamFull
		}
		return d.addMember(ctx, tx, uid, team, roleMember, actionJoined)
	})
}

// lockTeam keeps joins, departures and leader changes of a team in order.
func lockTeam(ctx context.Context, tx pgx.Tx, team int64, ver int) error {
	var id int64
	return tx.QueryRow(ctx, `SELECT id FROM idac_team WHERE id = $1 AND "version" = $2 FOR UPDATE`, team, ver).Scan(&id)
}

func (d *Data) addMember(ctx context.Context, tx pgx.Tx, uid, team int64, role, action int) error {
	tag, err := tx.Exec(ctx, `INSERT INTO idac_team_member ("user", "version", team, role) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
		uid, d.ver, team, role)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errInTeam
	}
	if _, err = tx.Exec(ctx, `INSERT INTO idac_profile_tips ("user", "version", last_team_join_dt) VALUES ($1, $2, $3)
		ON CONFLICT ("user", "version") DO UPDATE SET last_team_join_dt = EXCLUDED.last_team_join_dt`, uid, d.ver, now()); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, addActivity, team, uid, d.ver, action)
	return err
}

// LeaveTeam removes a member. The member with the most points follows a
// leader, and an empty team is deleted.
func (d *Data) LeaveTeam(ctx context.Context, uid, team int64) error {
	return d.DB.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockTeam(ctx, tx, team, d.ver); err != nil {
			return err
		}
		var role int64
		if err := tx.QueryRow(ctx, `DELETE FROM idac_team_member WHERE team = $1 AND "user" = $2 RETURNING role`, team, uid).Scan(&role); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, addActivity, team, uid, d.ver, actionLeft); err != nil {
			return err
		}
		if role == roleLeader {
			var next int64
			err := tx.QueryRow(ctx, `UPDATE idac_team_member SET role = $2 WHERE id =
				(SELECT id FROM idac_team_member WHERE team = $1 ORDER BY point DESC, id LIMIT 1) RETURNING "user"`, team, roleLeader).Scan(&next)
			switch {
			case errors.Is(err, pgx.ErrNoRows):
				_, err = tx.Exec(ctx, `DELETE FROM idac_team WHERE id = $1`, team)
				return err
			case err != nil:
				return err
			}
			_, err = tx.Exec(ctx, addActivity, team, next, d.ver, actionLeader)
			return err
		}
		return nil
	})
}

// ChangeLeader hands the team to another member.
func (d *Data) ChangeLeader(ctx context.Context, uid, next, team int64) error {
	return d.DB.Tx(ctx, func(tx pgx.Tx) error {
		if err := lockTeam(ctx, tx, team, d.ver); err != nil {
			return err
		}
		for _, m := range []struct{ uid, from, to int64 }{{uid, roleLeader, roleMember}, {next, roleMember, roleLeader}} {
			tag, err := tx.Exec(ctx, `UPDATE idac_team_member SET role = $4 WHERE team = $1 AND "user" = $2 AND role = $3`, team, m.uid, m.from, m.to)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return pgx.ErrNoRows
			}
		}
		_, err := tx.Exec(ctx, addActivity, team, next, d.ver, actionLeader)
		return err
	})
}

func memberAvatar(m db.Row) *jsonx.Obj { return m } // shape picks the avatar fields

// teamInfo is team_info for a row of TeamOf, or of idac_team when the reader
// is not a member.
func (s *Season2) teamInfo(ctx context.Context, t db.Row) *jsonx.Obj {
	daily, weekly := bonuses(t)
	return jsonx.O(
		"team_id", t.Int("id"),
		"team_name", str(t, "name"),
		"role", t.Int("role"),
		"league_rank_id", t.Int("league_rank_id"),
		"team_sticker_id", t.Int("sticker_id"),
		"daily_bonus", daily,
		"weekly_bonus", weekly,
		"order", t.Int("order"),
		"country", t.Int("country"),
		"store_name", s.storeName(ctx, t.Int("store")),
		"team_info_list", jsonx.List(s.data.DB.All(ctx, `SELECT username, action_id FROM idac_team_activity WHERE team = $1 ORDER BY id DESC LIMIT 10`, t.Int("id"))),
		"token", t.Int("token"),
	)
}

func (s *Season2) teamRank(ctx context.Context, t db.Row) int64 {
	return 1 + jsonx.ToInt(s.data.DB.Scalar(ctx, `SELECT count(*) FROM idac_team WHERE "version" = $1 AND league_rank_id = $2 AND team_point > $3`,
		s.ver, t.Int("league_rank_id"), t.Int("team_point")))
}

// leagueInfo is league_info: the team's place in its league and its three
// best members. Leagues have no seasons, promotion or rewards yet.
func (s *Season2) leagueInfo(ctx context.Context, t db.Row) *jsonx.Obj {
	top := s.members(ctx, t.Int("id"))
	return jsonx.O(
		"league_rank_id", t.Int("league_rank_id"),
		"rank", s.teamRank(ctx, t),
		"team_point", t.Int("team_point"),
		"point", t.Int("member_point"),
		"top_list", top[:min(3, len(top))],
	)
}

func (s *Season2) members(ctx context.Context, team int64) []any {
	out := []any{}
	for i, m := range s.data.Members(ctx, team) {
		out = append(out, jsonx.O(
			"id", m.Int("id"),
			"username", str(m, "username"),
			"avatar", memberAvatar(m),
			"grade", m.Int("grade"),
			"role", m.Int("role"),
			"point", m.Int("point"),
			"order", i+1,
			"last_play_dt", m.Get("last_play_date"),
		))
	}
	return out
}

// saveTeamResult gives the league points of a play to the member and team.
func (s *Season2) saveTeamResult(ctx context.Context, uid int64, data *jsonx.Obj) {
	t := s.data.TeamOf(ctx, uid)
	if t == nil {
		return
	}
	team := t.Int("id")
	points := min(max(data.Int("league_point"), 0), 100_000)
	cur := jsonx.ToInt(s.data.DB.Scalar(ctx, `UPDATE idac_team_member SET point = point + $3, team_mileage = team_mileage + $4,
		daily_bonus = $5, weekly_bonus = $6, bonus_date = $7 WHERE "user" = $1 AND "version" = $2 RETURNING point`,
		uid, s.ver, points, max(data.Int("team_mileage"), 0), data.Int("team_daily_bonus"), data.Int("team_weekly_bonus"), time.Now()))
	if points == 0 {
		return
	}
	s.data.DB.Run(ctx, `UPDATE idac_team SET team_point = team_point + $2, token = token + $2 WHERE id = $1`, team, points)
	if action := earnedAction(cur-points, cur); action != 0 {
		s.data.DB.Run(ctx, addActivity, team, uid, s.ver, action)
	}
}

// addTeamResult adds the league part to the reply of a mode result.
func (s *Season2) addTeamResult(ctx context.Context, uid int64, resp *jsonx.Obj) {
	if t := s.data.TeamOf(ctx, uid); t != nil {
		daily, weekly := bonuses(t)
		resp.Set("league_info", s.leagueInfo(ctx, t)).
			Set("promote_effect_param", jsonx.O("rank", s.teamRank(ctx, t))).
			Set("team_daily_bonus", daily).
			Set("team_weekly_bonus", weekly)
	}
}

// ownTeam returns the team the user leads, or nil.
func (s *Season6) ownTeam(ctx context.Context, uid int64) db.Row {
	if t := s.data.TeamOf(ctx, uid); t != nil && t.Int("role") == roleLeader {
		return t
	}
	return nil
}

func (s *Season6) teamCars(ctx context.Context, team int64) []any {
	out := []any{}
	for _, c := range s.data.DB.All(ctx, `SELECT DISTINCT ON (m.point, m.id) c.*, m.point AS member_point FROM idac_team_member m
		JOIN idac_user_car c ON c."user" = m."user" AND c."version" = m."version"
		WHERE m.team = $1 ORDER BY m.point DESC, m.id, (c.pickup_seq = 0), c.pickup_seq, c.id`, team) {
		parts := []any{}
		for _, p := range c.Objs("parts_list") {
			parts = append(parts, p.Int("parts"))
		}
		out = append(out, carFields(c).Set("id", c.Int("user")).Set("partsList", parts).
			Set("partsCount", c.Int("equip_parts_count")).Set("point", c.Int("member_point")))
	}
	return out
}

func control(ok bool) *jsonx.Obj {
	if ok {
		return jsonx.O("status_code", "0", "control_result", controlOK)
	}
	return jsonx.O("status_code", "0", "control_result", controlError)
}

// HandleTeamCreateteamRequest makes a team; someone in a team keeps theirs.
func (s *Season6) HandleTeamCreateteamRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid, resp := userID(headers), okReply()
	if name := trimName(str(data, "team_name"), 64); name != "" {
		p := s.data.Profile(ctx, uid)
		if err := s.data.CreateTeam(ctx, uid, name, data.Int("auto_invite_flag"), p.Int("country"), p.Int("store")); err != nil {
			s.log.Warnf("User %d cannot create a team: %v", uid, err)
		}
	}
	if t := s.data.TeamOf(ctx, uid); t != nil {
		resp.Set("team_info", s.teamInfo(ctx, t)).
			Set("league_info", s.leagueInfo(ctx, t)).
			Set("auto_invite_flag", t.Int("auto_invite_flag"))
	}
	return resp
}

// HandleTeamPrejointeamRequest finds a team by its password.
func (s *Season6) HandleTeamPrejointeamRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	t := s.data.DB.One(ctx, `SELECT * FROM idac_team WHERE "version" = $1 AND password = $2`, s.ver, strings.TrimSpace(str(data, "password")))
	switch {
	case t == nil:
		return jsonx.O("status_code", "0", "join_status", joinNotFound)
	case s.data.TeamOf(ctx, userID(headers)) != nil:
		return jsonx.O("status_code", "0", "join_status", joinError)
	case s.data.memberCount(ctx, t.Int("id")) >= s.cfg.TeamMaxMembers():
		return jsonx.O("status_code", "0", "join_status", joinFull)
	}
	return jsonx.O("status_code", "0", "join_status", joinOK, "team_info", s.teamInfo(ctx, t))
}

// HandleTeamJointeamRequest joins the team with the given id.
func (s *Season6) HandleTeamJointeamRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid, team := userID(headers), data.Int("id")
	switch err := s.data.JoinTeam(ctx, uid, team, s.cfg.TeamMaxMembers()); {
	case errors.Is(err, pgx.ErrNoRows):
		return jsonx.O("status_code", "0", "join_status", joinNotFound)
	case errors.Is(err, errTeamFull):
		return jsonx.O("status_code", "0", "join_status", joinFull)
	case err != nil:
		s.log.Warnf("User %d cannot join team %d: %v", uid, team, err)
		return jsonx.O("status_code", "0", "join_status", joinError)
	}
	t := s.data.TeamOf(ctx, uid)
	return jsonx.O("status_code", "0", "join_status", joinOK, "team_info", s.teamInfo(ctx, t),
		"league_info", s.leagueInfo(ctx, t), "team_member_cars", s.teamCars(ctx, team))
}

// HandleTeamLeftteamRequest leaves the team.
func (s *Season6) HandleTeamLeftteamRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	uid, status := userID(headers), 1
	if t := s.data.TeamOf(ctx, uid); t != nil {
		if err := s.data.LeaveTeam(ctx, uid, t.Int("id")); err != nil {
			s.log.Warnf("User %d cannot leave team %d: %v", uid, t.Int("id"), err)
		} else {
			status = 0
		}
	}
	return jsonx.O("status_code", "0", "left_status", status)
}

// HandleTeamGetteamhomedataRequest sends a car of each member.
func (s *Season6) HandleTeamGetteamhomedataRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "team_member_cars", s.teamCars(ctx, s.data.TeamOf(ctx, userID(headers)).Int("id")))
}

// HandleTeamGetteaminfodataRequest lists the members of the user's team.
// Past leagues are not stored.
func (s *Season6) HandleTeamGetteaminfodataRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "member_data", s.members(ctx, s.data.TeamOf(ctx, userID(headers)).Int("id")))
}

// HandleTeamGetteammanagedataRequest sends the management page to the leader.
func (s *Season6) HandleTeamGetteammanagedataRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	t := s.ownTeam(ctx, userID(headers))
	return jsonx.O("status_code", "0", "member_data", s.members(ctx, t.Int("id")),
		"password", str(t, "password"), "auto_invite_flag", t.Int("auto_invite_flag"))
}

// HandleTeamChangeleaderRequest makes another member the leader.
func (s *Season6) HandleTeamChangeleaderRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid, next := userID(headers), data.Int("id")
	t := s.ownTeam(ctx, uid)
	return control(t != nil && next != uid && s.data.ChangeLeader(ctx, uid, next, t.Int("id")) == nil)
}

// HandleTeamKickmemberRequest removes a member.
func (s *Season6) HandleTeamKickmemberRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid, member := userID(headers), data.Int("id")
	t := s.ownTeam(ctx, uid)
	return control(t != nil && member != uid && s.data.LeaveTeam(ctx, member, t.Int("id")) == nil).Set("team_point", t.Int("team_point"))
}

// HandleTeamChangepasswordRequest gives the team a new password.
func (s *Season6) HandleTeamChangepasswordRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	t := s.ownTeam(ctx, userID(headers))
	password := str(t, "password")
	ok := t != nil && withPassword(func(p string) error {
		_, err := s.data.DB.UpdateE(ctx, "idac_team", jsonx.O("password", p), "id = ?", t.Int("id"))
		if err == nil {
			password = p
		}
		return err
	}) == nil
	return control(ok).Set("password", password)
}

// HandleTeamUpdateteamoptionRequest opens or closes the team to everyone.
func (s *Season6) HandleTeamUpdateteamoptionRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	t, flag := s.ownTeam(ctx, userID(headers)), data.Int("auto_invite_flag")
	ok := t != nil && s.data.DB.Update(ctx, "idac_team", jsonx.O("auto_invite_flag", flag), "id = ?", t.Int("id"))
	if !ok {
		flag = t.Int("auto_invite_flag")
	}
	return control(ok).Set("auto_invite_flag", flag)
}

// HandleTeamUpdatestickerdataRequest changes the team's sticker.
func (s *Season6) HandleTeamUpdatestickerdataRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	t, id := s.ownTeam(ctx, userID(headers)), data.Int("sticker_id")
	if t != nil && s.data.DB.Update(ctx, "idac_team", jsonx.O("sticker_id", id), "id = ?", t.Int("id")) {
		return control(true).Set("sticker_id", id)
	}
	// ETeamLogoControlResultId only knows 1 for an error.
	return jsonx.O("status_code", "0", "control_result", 1, "sticker_id", t.Int("sticker_id"))
}

// HandleTeamGetstickerstockRequest lists the stickers the team bought.
func (s *Season6) HandleTeamGetstickerstockRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	ids := []string{}
	for _, r := range s.data.DB.All(ctx, `SELECT item_id FROM idac_team_item WHERE team = $1 AND item_category_id = $2 ORDER BY item_id`,
		s.data.TeamOf(ctx, userID(headers)).Int("id"), rewardTeamLogo) {
		ids = append(ids, strconv.FormatInt(r.Int("item_id"), 10))
	}
	return jsonx.O("status_code", "0", "sticker_stock", strings.Join(ids, ","))
}

// HandleTeamCustomizeteamitemRequest buys items with team tokens and equips a
// sticker.
func (s *Season6) HandleTeamCustomizeteamitemRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	t, cost := s.ownTeam(ctx, uid), data.Int("cost_token")
	ok := t != nil && cost >= 0
	if ok {
		team := t.Int("id")
		err := s.data.DB.Tx(ctx, func(tx pgx.Tx) error {
			tag, err := tx.Exec(ctx, `UPDATE idac_team SET token = token - $2 WHERE id = $1 AND token >= $2`, team, cost)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return errors.New("not enough tokens")
			}
			for _, i := range data.Objs("buy_item_list") {
				if _, err := tx.Exec(ctx, `INSERT INTO idac_team_item (team, item_category_id, item_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
					team, i.Int("item_category_id"), i.Int("item_id")); err != nil {
					return err
				}
			}
			for _, i := range data.Objs("equip_item_list") {
				if i.Int("item_category_id") != rewardTeamLogo {
					continue
				}
				if _, err := tx.Exec(ctx, `UPDATE idac_team SET sticker_id = $2 WHERE id = $1`, team, i.Int("item_id")); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			s.log.Warnf("Team %d cannot buy items: %v", team, err)
			ok = false
		}
	}
	return control(ok).Set("token", s.data.TeamOf(ctx, uid).Int("token"))
}

// HandleTeamGetrecommendteamRequest suggests open teams with free places.
func (s *Season6) HandleTeamGetrecommendteamRequest(ctx context.Context, _, _ *jsonx.Obj) any {
	teams := []any{}
	for _, t := range s.data.DB.All(ctx, `SELECT * FROM idac_team t WHERE "version" = $1 AND auto_invite_flag = 1
		AND (SELECT count(*) FROM idac_team_member m WHERE m.team = t.id) < $2 ORDER BY random() LIMIT 5`, s.ver, s.cfg.TeamMaxMembers()) {
		teams = append(teams, jsonx.O(
			"team_id", t.Int("id"),
			"search_id", t.Int("id"),
			"password", str(t, "password"),
			"team_name", str(t, "name"),
			"team_sticker_id", t.Int("sticker_id"),
			"country", t.Int("country"),
			"store_name", s.storeName(ctx, t.Int("store")),
			"league_rank_id", t.Int("league_rank_id"),
			"team_point", t.Int("team_point"),
			"rank", s.teamRank(ctx, t),
			"member", s.members(ctx, t.Int("id")),
		))
	}
	status := joinOK
	if len(teams) == 0 {
		status = joinNotFound
	}
	return jsonx.O("status_code", "0", "join_status", status, "recommend_team_list", teams)
}
