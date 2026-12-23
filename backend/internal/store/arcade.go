package store

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// CreateMachine is ArcadeData.create_machine (serial defaulted to "",
// is_cab to false; nil pointers are NULL).
func (a *ArcadeData) CreateMachine(ctx context.Context, arcadeID int64, serial string, board, game *string, isCab bool, pcbid *string) (int64, bool) {
	if arcadeID == 0 {
		a.Log.Errorf("core.data.schema.arcade: Need arcade id!")
		return 0, false
	}
	return a.DB.Insert(ctx, "machine", jsonx.O(
		"arcade", arcadeID, "serial", serial, "pcbid", optS(pcbid),
		"board", optS(board), "game", optS(game), "is_cab", isCab,
	))
}

func (a *ArcadeData) setMachine(ctx context.Context, machineID int64, col string, v any) bool {
	return a.DB.Update(ctx, "machine", jsonx.O(col, v), "id = ?", machineID)
}

// SetMachineArcade is ArcadeData.set_machine_arcade.
func (a *ArcadeData) SetMachineArcade(ctx context.Context, machineID, newArcade int64) bool {
	if !a.setMachine(ctx, machineID, "arcade", newArcade) {
		a.Log.Errorf("Failed to update machine %d arcade to %d", machineID, newArcade)
		return false
	}
	return true
}

// SetMachineSerial is ArcadeData.set_machine_serial. The Python code wrote a
// "keychip" column that the machine table does not have, so the statement
// never ran and the method then crashed on result.lastrowid. This logs the
// same error and reports failure without touching the row.
func (a *ArcadeData) SetMachineSerial(ctx context.Context, machineID int64, serial string) (int64, bool) {
	a.Log.Errorf("Failed to update serial for machine %d -> %s", machineID, serial)
	return 0, false
}

// SetMachinePcbid is ArcadeData.set_machine_pcbid.
func (a *ArcadeData) SetMachinePcbid(ctx context.Context, machineID int64, pcbid string) bool {
	if !a.setMachine(ctx, machineID, "pcbid", pcbid) {
		a.Log.Errorf("Failed to update PCBID for machine %d -> %s", machineID, pcbid)
		return false
	}
	return true
}

// SetMachineBoardid is ArcadeData.set_machine_boardid.
func (a *ArcadeData) SetMachineBoardid(ctx context.Context, machineID int64, boardid string) {
	if !a.setMachine(ctx, machineID, "board", boardid) {
		a.Log.Errorf("Failed to update board id for machine %d -> %s", machineID, boardid)
	}
}

// SetMachineGame is ArcadeData.set_machine_game (nil = NULL).
func (a *ArcadeData) SetMachineGame(ctx context.Context, machineID int64, newGame *string) bool {
	if !a.setMachine(ctx, machineID, "game", optS(newGame)) {
		a.Log.Errorf("Failed to update machine %d game to %s", machineID, pyOptS(newGame))
		return false
	}
	return true
}

// SetMachineCountry is ArcadeData.set_machine_country (nil = NULL).
func (a *ArcadeData) SetMachineCountry(ctx context.Context, machineID int64, newCountry *string) bool {
	if !a.setMachine(ctx, machineID, "country", optS(newCountry)) {
		a.Log.Errorf("Failed to update machine %d country to %s", machineID, pyOptS(newCountry))
		return false
	}
	return true
}

// SetMachineTimezone is ArcadeData.set_machine_timezone (nil = NULL).
func (a *ArcadeData) SetMachineTimezone(ctx context.Context, machineID int64, newTimezone *string) bool {
	if !a.setMachine(ctx, machineID, "timezone", optS(newTimezone)) {
		a.Log.Errorf("Failed to update machine %d timezone to %s", machineID, pyOptS(newTimezone))
		return false
	}
	return true
}

// SetMachineRealCabinet is ArcadeData.set_machine_real_cabinet.
func (a *ArcadeData) SetMachineRealCabinet(ctx context.Context, machineID int64, isReal bool) bool {
	if !a.setMachine(ctx, machineID, "is_cab", isReal) {
		a.Log.Errorf("Failed to update machine %d is_cab to %s", machineID, jsonx.ToStr(isReal))
		return false
	}
	return true
}

// SetMachineOtaChannel is ArcadeData.set_machine_ota_channel (nil = NULL).
func (a *ArcadeData) SetMachineOtaChannel(ctx context.Context, machineID int64, channelName *string) bool {
	if !a.setMachine(ctx, machineID, "ota_channel", optS(channelName)) {
		a.Log.Errorf("Failed to update machine %d ota channel to %s", machineID, pyOptS(channelName))
		return false
	}
	return true
}

// SetMachineMemo is ArcadeData.set_machine_memo (nil = NULL).
func (a *ArcadeData) SetMachineMemo(ctx context.Context, machineID int64, newMemo *string) bool {
	if !a.setMachine(ctx, machineID, "memo", optS(newMemo)) {
		a.Log.Errorf("Failed to update machine %d memo", machineID)
		return false
	}
	return true
}

// GetArcade is ArcadeData.get_arcade.
func (a *ArcadeData) GetArcade(ctx context.Context, id int64) db.Row {
	return a.DB.One(ctx, `SELECT * FROM arcade WHERE id = $1`, id)
}

// GetArcadeMachines is ArcadeData.get_arcade_machines.
func (a *ArcadeData) GetArcadeMachines(ctx context.Context, id int64) []db.Row {
	return a.DB.All(ctx, `SELECT * FROM machine WHERE arcade = $1`, id)
}

// CreateArcade is ArcadeData.create_arcade. Python defaults: nickname = name,
// country "JPN", country_id 1, state "", city "", region_id 1.
func (a *ArcadeData) CreateArcade(ctx context.Context, name, nickname *string, country string, countryID int64, state, city string, regionID int64) (int64, bool) {
	if nickname == nil {
		nickname = name
	}
	return a.DB.Insert(ctx, "arcade", jsonx.O(
		"name", optS(name), "nickname", optS(nickname), "country", country,
		"country_id", countryID, "state", state, "city", city, "region_id", regionID,
	))
}

// GetArcadesManagedByUser is ArcadeData.get_arcades_managed_by_user.
func (a *ArcadeData) GetArcadesManagedByUser(ctx context.Context, userID int64) []db.Row {
	return a.DB.All(ctx, `SELECT arcade.* FROM arcade JOIN arcade_owner ON arcade_owner.arcade = arcade.id WHERE arcade_owner."user" = $1`, userID)
}

// GetManagerPermissions is ArcadeData.get_manager_permissions ((0, false) = None).
func (a *ArcadeData) GetManagerPermissions(ctx context.Context, userID, arcadeID int64) (int64, bool) {
	row := a.DB.One(ctx, `SELECT permissions FROM arcade_owner WHERE "user" = $1 AND arcade = $2`, userID, arcadeID)
	if row == nil {
		return 0, false
	}
	return row.Int("permissions"), true
}

// GetArcadeOwners is ArcadeData.get_arcade_owners.
func (a *ArcadeData) GetArcadeOwners(ctx context.Context, arcadeID int64) []db.Row {
	return a.DB.All(ctx, `SELECT * FROM arcade_owner WHERE arcade = $1`, arcadeID)
}

// AddArcadeOwner is ArcadeData.add_arcade_owner (permissions defaulted to 1).
func (a *ArcadeData) AddArcadeOwner(ctx context.Context, arcadeID, userID, permissions int64) (int64, bool) {
	return a.DB.Insert(ctx, "arcade_owner", jsonx.O("arcade", arcadeID, "user", userID, "permissions", permissions))
}

// SetArcadeOwnerPermissions is ArcadeData.set_arcade_owner_permissions.
func (a *ArcadeData) SetArcadeOwnerPermissions(ctx context.Context, arcadeID, userID, newPermissions int64) bool {
	if !a.DB.Update(ctx, "arcade_owner", jsonx.O("permissions", newPermissions), `arcade = ? AND "user" = ?`, arcadeID, userID) {
		a.Log.Errorf("Failed to update arcade owner permissions to %d for user %d arcade %d", newPermissions, userID, arcadeID)
		return false
	}
	return true
}

// GetArcadeByName is ArcadeData.get_arcade_by_name (LIKE %name% on name or nickname).
func (a *ArcadeData) GetArcadeByName(ctx context.Context, name string) []db.Row {
	pat := "%" + escapeLike(name) + "%"
	return a.DB.All(ctx, `SELECT * FROM arcade WHERE name LIKE $1 ESCAPE '\' OR nickname LIKE $1 ESCAPE '\'`, pat)
}

// GetArcadesByIp is ArcadeData.get_arcades_by_ip.
func (a *ArcadeData) GetArcadesByIp(ctx context.Context, ip string) []db.Row {
	return a.DB.All(ctx, `SELECT * FROM arcade WHERE ip = $1`, ip)
}

// SetArcadeNameNickname is ArcadeData.set_arcade_name_nickname (nil = NULL).
func (a *ArcadeData) SetArcadeNameNickname(ctx context.Context, arcadeID int64, newName, newNickname *string) bool {
	if !a.DB.Update(ctx, "arcade", jsonx.O("name", optS(newName), "nickname", optS(newNickname)), "id = ?", arcadeID) {
		a.Log.Errorf("Failed to update arcade %d name to %s/%s", arcadeID, pyOptS(newName), pyOptS(newNickname))
		return false
	}
	return true
}

// SetArcadeRegionInfo is ArcadeData.set_arcade_region_info (nil = NULL).
func (a *ArcadeData) SetArcadeRegionInfo(ctx context.Context, arcadeID int64, newCountry, newState, newCity *string, newRegionID, newCountryID *int64) bool {
	if !a.DB.Update(ctx, "arcade", jsonx.O(
		"country", optS(newCountry), "state", optS(newState), "city", optS(newCity),
		"region_id", optI(newRegionID), "country_id", optI(newCountryID),
	), "id = ?", arcadeID) {
		a.Log.Errorf("Failed to update arcade %d regional info to %s/%s/%s/%s/%s", arcadeID,
			pyOptS(newCountry), pyOptS(newState), pyOptS(newCity), jsonx.ToStr(optI(newRegionID)), jsonx.ToStr(optI(newCountryID)))
		return false
	}
	return true
}

// SetArcadeTimezone is ArcadeData.set_arcade_timezone (nil = NULL).
func (a *ArcadeData) SetArcadeTimezone(ctx context.Context, arcadeID int64, newTimezone *string) bool {
	if !a.DB.Update(ctx, "arcade", jsonx.O("timezone", optS(newTimezone)), "id = ?", arcadeID) {
		a.Log.Errorf("Failed to update arcade %d timezone to %s", arcadeID, pyOptS(newTimezone))
		return false
	}
	return true
}

// SetArcadeVpnIp is ArcadeData.set_arcade_vpn_ip (nil = NULL).
func (a *ArcadeData) SetArcadeVpnIp(ctx context.Context, arcadeID int64, newIP *string) bool {
	if !a.DB.Update(ctx, "arcade", jsonx.O("ip", optS(newIP)), "id = ?", arcadeID) {
		a.Log.Errorf("Failed to update arcade %d VPN address to %s", arcadeID, pyOptS(newIP))
		return false
	}
	return true
}

// GetNumGeneratedKeychips is ArcadeData.get_num_generated_keychips. The
// Python query was count('serial LIKE ...') over a bound string literal,
// which counts every machine row; that is kept.
func (a *ArcadeData) GetNumGeneratedKeychips(ctx context.Context) (int64, bool) {
	v := a.DB.Scalar(ctx, `SELECT count(*) AS count_1 FROM machine`)
	if v == nil {
		a.Log.Errorf("Failed to count machine serials that start with A69A!")
		return 0, false
	}
	return jsonx.ToInt(v), true
}

// BillingAddCharge is ArcadeData.billing_add_charge.
func (a *ArcadeData) BillingAddCharge(ctx context.Context, machineID int64, gameID string, gameVer float64, playcount, playlimit, productCode, productCount, funcType, playerNum int64) (int64, bool) {
	id, ok := a.DB.Insert(ctx, "machine_billing_charge", jsonx.O(
		"machine", machineID, "game_id", gameID, "game_ver", gameVer,
		"play_count", playcount, "play_limit", playlimit, "product_code", productCode,
		"product_count", productCount, "func_type", funcType, "player_number", playerNum,
	))
	if !ok {
		a.Log.Errorf("Failed to add billing charge for machine %d!", machineID)
		return 0, false
	}
	return id, true
}

// BillingGetLastCharge is ArcadeData.billing_get_last_charge.
func (a *ArcadeData) BillingGetLastCharge(ctx context.Context, machineID int64, gameID string) db.Row {
	return a.DB.One(ctx, `SELECT * FROM machine_billing_charge WHERE machine = $1 AND game_id = $2 ORDER BY id DESC LIMIT 3`, machineID, gameID)
}

// BillingSetCredit is ArcadeData.billing_set_credit.
func (a *ArcadeData) BillingSetCredit(ctx context.Context, machineID int64, gameID string, chuteType, serviceType, opMode, coinRate0, coinRate1,
	bonusAdder, coinToCreditRate, coinCountSlot0, coinCountSlot1, coinCountSlot2, coinCountSlot3,
	coinCountSlot4, coinCountSlot5, coinCountSlot6, coinCountSlot7 int64) (int64, bool) {
	upd := jsonx.O(
		"chute_type", chuteType, "service_type", serviceType, "operation_type", opMode,
		"coin_rate0", coinRate0, "coin_rate1", coinRate1, "coin_bonus", bonusAdder, "credit_rate", coinToCreditRate,
		"coin_count_slot0", coinCountSlot0, "coin_count_slot1", coinCountSlot1, "coin_count_slot2", coinCountSlot2,
		"coin_count_slot3", coinCountSlot3, "coin_count_slot4", coinCountSlot4, "coin_count_slot5", coinCountSlot5,
		"coin_count_slot6", coinCountSlot6, "coin_count_slot7", coinCountSlot7,
	)
	vals := jsonx.O("machine", machineID, "game_id", gameID).Update(upd)
	upd.Set("upd_datetime", time.Now())
	id, ok := a.DB.Upsert(ctx, "machine_billing_credit", vals, upd)
	if !ok {
		a.Log.Errorf("Failed to set billing credit settings for machine %d!", machineID)
		return 0, false
	}
	return id, true
}

// BillingGetCredit is ArcadeData.billing_get_credit.
func (a *ArcadeData) BillingGetCredit(ctx context.Context, machineID int64, gameID string) db.Row {
	return a.DB.One(ctx, `SELECT * FROM machine_billing_credit WHERE machine = $1 AND game_id = $2`, machineID, gameID)
}

// BillingAddPlaycount is ArcadeData.billing_add_playcount (playct defaulted to 1).
func (a *ArcadeData) BillingAddPlaycount(ctx context.Context, machineID int64, gameID string, playct int64) {
	now := time.Now()
	if !a.DB.Run(ctx, `INSERT INTO machine_billing_playcount (machine, game_id, year, month, playct) VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (machine, game_id, year, month) DO UPDATE SET playct = machine_billing_playcount.playct + $5, upd_datetime = $6`,
		machineID, gameID, int64(now.Year()), int64(now.Month()), playct, now) {
		a.Log.Errorf("Failed to add playcount for machine %d running %s", machineID, gameID)
	}
}

// BillingGetPlaycount3mo is ArcadeData.billing_get_playcount_3mo.
func (a *ArcadeData) BillingGetPlaycount3mo(ctx context.Context, machineID int64, gameID string) []db.Row {
	return a.DB.All(ctx, `SELECT * FROM machine_billing_playcount WHERE machine = $1 AND game_id = $2 ORDER BY year DESC, month DESC LIMIT 3`, machineID, gameID)
}

// BillingGetLastPlaycount is ArcadeData.billing_get_last_playcount.
func (a *ArcadeData) BillingGetLastPlaycount(ctx context.Context, machineID int64, gameID string) db.Row {
	return a.DB.One(ctx, `SELECT * FROM machine_billing_playcount WHERE machine = $1 AND game_id = $2 ORDER BY year DESC, month DESC LIMIT 1`, machineID, gameID)
}

// CreateOtaUpdate is ArcadeData.create_ota_update (nil = NULL).
func (a *ArcadeData) CreateOtaUpdate(ctx context.Context, gameID, ver, channel string, app, opt *string) (int64, bool) {
	id, ok := a.DB.Insert(ctx, "machine_update", jsonx.O(
		"game", gameID, "version", ver, "channel", channel, "app_ini", optS(app), "opt_ini", optS(opt),
	))
	if !ok {
		a.Log.Errorf("Failed to create %s v%s update on channel %s", gameID, ver, channel)
		return 0, false
	}
	return id, true
}

// GetOtaUpdate is ArcadeData.get_ota_update.
func (a *ArcadeData) GetOtaUpdate(ctx context.Context, gameID, ver, channel string) db.Row {
	return a.DB.One(ctx, `SELECT * FROM machine_update WHERE game = $1 AND version = $2 AND channel = $3`, gameID, ver, channel)
}

// FormatSerial is ArcadeData.format_serial.
func FormatSerial(platformCode string, platformRev int64, serialLetter string, serialNum, append int64, dash bool) string {
	d := ""
	if dash {
		d = "-"
	}
	return fmt.Sprintf("%s%s%02d%s%04d%04d", platformCode, d, platformRev, serialLetter, serialNum, append)
}

// FormatSerial is the method form of the package function.
func (a *ArcadeData) FormatSerial(platformCode string, platformRev int64, serialLetter string, serialNum, append int64, dash bool) string {
	return FormatSerial(platformCode, platformRev, serialLetter, serialNum, append, dash)
}

var keychipFormatRe = regexp.MustCompile(`^A[0-9]{2}[A-Z][-]?[0-9]{2}[A-HJ-NP-Z][0-9]{4}([0-9]{4})?$`)

// ValidateKeychipFormat is ArcadeData.validate_keychip_format.
func ValidateKeychipFormat(serial string) bool { return keychipFormatRe.MatchString(serial) }

// ValidateKeychipFormat is the method form of the package function.
func (a *ArcadeData) ValidateKeychipFormat(serial string) bool { return ValidateKeychipFormat(serial) }

// GetKeychipSuffix is ArcadeData.get_keychip_suffix. The Python asserts
// become errors.
func GetKeychipSuffix(year, month int64) (string, error) {
	if year <= 1957 {
		return "", errors.New("assert year > 1957")
	}
	if month < 1 || month > 12 {
		return "", errors.New("assert 1 <= month <= 12")
	}
	year -= 1957
	if month < 4 {
		year--
	}
	if year < 1 || year > 99 {
		return "", errors.New("assert year >= 1 and year <= 99")
	}
	month = ((month - 1) + 9) % 12
	return fmt.Sprintf("%02d%01d%01d", year, month/6, month%6+1), nil
}

// GetKeychipSuffix is the method form of the package function.
func (a *ArcadeData) GetKeychipSuffix(year, month int64) (string, error) {
	return GetKeychipSuffix(year, month)
}

// ParseKeychipSuffix is ArcadeData.parse_keychip_suffix: (year, month).
func ParseKeychipSuffix(suffix string) (int64, int64, error) {
	if len(suffix) < 4 {
		return 0, 0, fmt.Errorf("malformed keychip suffix %q", suffix)
	}
	year, err := strconv.ParseInt(suffix[0:2], 10, 64)
	if err != nil {
		return 0, 0, err
	}
	half, err := strconv.ParseInt(suffix[2:3], 10, 64)
	if err != nil {
		return 0, 0, err
	}
	if half != 0 && half != 1 {
		return 0, 0, errors.New("assert half in (0, 1)")
	}
	period, err := strconv.ParseInt(suffix[3:4], 10, 64)
	if err != nil {
		return 0, 0, err
	}
	if period < 1 || period > 6 {
		return 0, 0, errors.New("assert period in (1, 2, 3, 4, 5, 6)")
	}
	month := half*6 + (period - 1)
	month = ((month + 3) % 12) + 1
	if month < 4 {
		year++
	}
	year += 1957
	return year, month, nil
}

// ParseKeychipSuffix is the method form of the package function.
func (a *ArcadeData) ParseKeychipSuffix(suffix string) (int64, int64, error) {
	return ParseKeychipSuffix(suffix)
}

// GenPcbid is ArcadeData.gen_pcbid: "012000" + the id in upper-case hex,
// right-aligned in 14 spaces.
func GenPcbid(cabID int64) string { return fmt.Sprintf("012000%14X", cabID) }

// GenPcbid is the method form of the package function.
func (a *ArcadeData) GenPcbid(cabID int64) string { return GenPcbid(cabID) }

// FromPcbid is ArcadeData.from_pcbid: the last 16 characters, or ("", false)
// when the id neither starts with 0120 nor is 20 characters long.
func (a *ArcadeData) FromPcbid(pcbid string) (string, bool) {
	if len(pcbid) < 4 || pcbid[:4] != "0120" {
		if len(pcbid) != 20 {
			a.Log.Errorf("Malformed PCB ID %s", pcbid)
			return "", false
		}
	}
	if len(pcbid) <= 16 {
		return pcbid, true
	}
	return pcbid[len(pcbid)-16:], true
}

// pyOptS is str() of an Optional[str].
func pyOptS(s *string) string {
	if s == nil {
		return "None"
	}
	return *s
}
