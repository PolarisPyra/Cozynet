package store

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// AllVersions is the wildcard version value in diana_version_permissions and
// diana_arcade_version_rules, matching every internal version of a game.
const AllVersions = -1

// CapabilityVersionsPreview grants n-0 (latest/preview) web and cabinet access
// unless explicitly denied via diana_user_capability_overrides or an explicit
// deny rule in diana_version_permissions / diana_arcade_version_rules.
const CapabilityVersionsPreview = "versions.preview"

// GameVersionPolicy mirrors a row of diana_game_version_policy.
type GameVersionPolicy struct {
	Game                     string
	PublicMaxInternalVersion int
	PublicMaxROMVersion      int
	EnforceWebGate           bool
	EnforceCabinetGate       bool
}

const (
	policyCacheTTL = 10 * time.Second
	accessCacheTTL = 10 * time.Second
)

type cachedPolicy struct {
	policy  GameVersionPolicy
	expires time.Time
}

type cachedBool struct {
	value   bool
	expires time.Time
}

// GameKeyFromCode maps a Sega/Konami 3-4 character game code (e.g. SDHD, SDDT,
// SDEZ, SDGT, M39) to Diana's canonical permission game key.
func GameKeyFromCode(gameCode string) string {
	switch strings.ToUpper(strings.TrimSpace(gameCode)) {
	case "SDBT", "SDHD", "SDGS", "SDHJ":
		return "chunithm"
	case "SDDT":
		return "ongeki"
	case "SBXL", "SBZF", "SDBM", "SDCQ", "SDDK", "SDDZ", "SDEY", "SDEZ", "SDGA", "SDGB":
		return "maimaidx"
	case "SDGT":
		return "idac"
	case "M39":
		return "popn"
	default:
		return ""
	}
}

// PermissionData manages structured per-game / per-version access grants,
// explicit allow/deny rules, machine/arcade restrictions, user restrictions,
// role-based capabilities, and diana_game_version_policy.
type PermissionData struct {
	*BaseData
	Versions *VersionData

	policyMu    sync.RWMutex
	policyCache map[string]cachedPolicy

	accessMu    sync.RWMutex
	accessCache map[string]cachedBool
}

// SetPolicyForTest seeds the in-memory policy cache for DB-less unit tests.
func (p *PermissionData) SetPolicyForTest(pol GameVersionPolicy) {
	if p == nil || pol.Game == "" {
		return
	}
	p.policyMu.Lock()
	if p.policyCache == nil {
		p.policyCache = make(map[string]cachedPolicy)
	}
	p.policyCache[pol.Game] = cachedPolicy{
		policy:  pol,
		expires: time.Now().Add(time.Hour),
	}
	p.policyMu.Unlock()
}

// failClosedPolicy is returned when neither diana_game_version_policy nor
// diana_game_versions is reachable, preventing unverified builds from bypassing
// cabinet/web gates.
func failClosedPolicy(game string) GameVersionPolicy {
	return GameVersionPolicy{
		Game:                     game,
		PublicMaxInternalVersion: -1,
		PublicMaxROMVersion:      -1,
		EnforceWebGate:           true,
		EnforceCabinetGate:       true,
	}
}

func (p *PermissionData) hasDB() bool {
	return p != nil && p.BaseData != nil && p.DB != nil && p.DB.Pool != nil
}

// GetGameVersionPolicy loads the configured version policy for game from
// diana_game_version_policy (cached for 10s). If no explicit policy row exists,
// it derives the retail n-1 cap directly from diana_game_versions. If neither
// table is reachable, it fails closed rather than relying on hardcoded numbers.
func (p *PermissionData) GetGameVersionPolicy(ctx context.Context, game string) GameVersionPolicy {
	if p == nil || game == "" {
		return failClosedPolicy(game)
	}

	now := time.Now()
	p.policyMu.RLock()
	if entry, ok := p.policyCache[game]; ok && now.Before(entry.expires) {
		p.policyMu.RUnlock()
		return entry.policy
	}
	p.policyMu.RUnlock()

	if !p.hasDB() {
		return failClosedPolicy(game)
	}

	row := p.DB.One(ctx, `
		SELECT
			game,
			public_max_internal_version,
			public_max_rom_version,
			enforce_web_gate,
			enforce_cabinet_gate
		FROM diana_game_version_policy
		WHERE game = $1
		LIMIT 1
	`, game)

	pol := failClosedPolicy(game)
	if row != nil {
		pol = GameVersionPolicy{
			Game:                     game,
			PublicMaxInternalVersion: int(row.Int("public_max_internal_version")),
			PublicMaxROMVersion:      int(row.Int("public_max_rom_version")),
			EnforceWebGate:           row.Bool("enforce_web_gate"),
			EnforceCabinetGate:       row.Bool("enforce_cabinet_gate"),
		}
	} else if p.Versions != nil {
		if n1, ok := p.Versions.GetRetailTier(ctx, game, "n-1"); ok {
			pol = GameVersionPolicy{
				Game:                     game,
				PublicMaxInternalVersion: n1.InternalVersion,
				PublicMaxROMVersion:      n1.JPMaxROM,
				EnforceWebGate:           true,
				EnforceCabinetGate:       true,
			}
		}
	}

	p.policyMu.Lock()
	if p.policyCache == nil {
		p.policyCache = make(map[string]cachedPolicy)
	}
	p.policyCache[game] = cachedPolicy{policy: pol, expires: now.Add(policyCacheTTL)}
	p.policyMu.Unlock()
	return pol
}

// PublicCabinetAllowed reports whether (game, gameCode, internalVersion, romVersion)
// is allowed by the public version policy alone (without machine/arcade grants).
// Both internalVersion and ROM version are enforced: unknown versions (< 0) fail
// closed, regional/legacy ROM sequences gate on internalVersion, and primary JP
// codes enforce both internalVersion <= PublicMaxInternalVersion and
// romVersion <= PublicMaxROMVersion.
func (p *PermissionData) PublicCabinetAllowed(
	ctx context.Context,
	game string,
	gameCode string,
	internalVersion int,
	romVersion int,
) (allowed bool, maxAllowed int64) {
	policy := p.GetGameVersionPolicy(ctx, game)
	if !policy.EnforceCabinetGate {
		return true, 0
	}
	maxAllowed = int64(policy.PublicMaxROMVersion)
	if internalVersion < 0 || policy.PublicMaxInternalVersion < 0 {
		return false, maxAllowed
	}
	if internalVersion > policy.PublicMaxInternalVersion {
		return false, maxAllowed
	}
	var versions *VersionData
	if p != nil {
		versions = p.Versions
	}
	if IsPrimaryROMCode(ctx, versions, game, gameCode, policy.PublicMaxInternalVersion) {
		if policy.PublicMaxROMVersion < 0 || romVersion > policy.PublicMaxROMVersion {
			return false, maxAllowed
		}
	}
	return true, maxAllowed
}

// IsUserCabinetRestricted reports whether userID has an active restriction in
// diana_user_restrictions blocking cabinet login globally or for game.
func (p *PermissionData) IsUserCabinetRestricted(ctx context.Context, userID int64, game string) bool {
	if !p.hasDB() || userID <= 0 {
		return false
	}
	row := p.DB.One(ctx, `
		SELECT 1
		FROM diana_user_restrictions
		WHERE "user" = $1
		  AND revoked_at IS NULL
		  AND (expires_at IS NULL OR expires_at > NOW())
		  AND (
			scope IN ('global', 'cabinet')
			OR ($2 <> '' AND scope = 'game' AND game = $2)
		  )
		LIMIT 1
	`, userID, game)
	return row != nil
}

// HasUserCapability reports whether userID holds capability via active
// diana_user_roles / diana_user_capability_overrides (explicit deny always wins).
func (p *PermissionData) HasUserCapability(ctx context.Context, userID int64, capability string) bool {
	if !p.hasDB() || userID <= 0 || capability == "" {
		return false
	}
	row := p.DB.One(ctx, `
		SELECT
			EXISTS (
				SELECT 1 FROM diana_user_capability_overrides o
				WHERE o."user" = $1
				  AND o.capability = $2
				  AND o.effect = 'deny'
				  AND (o.expires_at IS NULL OR o.expires_at > NOW())
			) AS denied,
			(
				EXISTS (
					SELECT 1 FROM diana_user_capability_overrides o
					WHERE o."user" = $1
					  AND o.capability = $2
					  AND o.effect = 'allow'
					  AND (o.expires_at IS NULL OR o.expires_at > NOW())
				)
				OR EXISTS (
					SELECT 1 FROM diana_user_roles ur
					INNER JOIN diana_role_capabilities rc ON rc.role_id = ur.role_id
					WHERE ur."user" = $1
					  AND rc.capability = $2
					  AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
				)
			) AS allowed
	`, userID, capability)
	if row == nil {
		return false
	}
	return !row.Bool("denied") && row.Bool("allowed")
}

// HasArcadePreviewAccess reports whether any owner of arcadeID holds the
// versions.preview capability (via preview/admin/owner role or allow override,
// without an active deny override).
func (p *PermissionData) HasArcadePreviewAccess(ctx context.Context, arcadeID int64) bool {
	if !p.hasDB() || arcadeID <= 0 {
		return false
	}
	row := p.DB.One(ctx, `
		SELECT 1
		FROM arcade_owner ao
		WHERE ao.arcade = $1
		  AND NOT EXISTS (
			SELECT 1 FROM diana_user_capability_overrides o
			WHERE o."user" = ao."user"
			  AND o.capability = $2
			  AND o.effect = 'deny'
			  AND (o.expires_at IS NULL OR o.expires_at > NOW())
		  )
		  AND (
			EXISTS (
				SELECT 1 FROM diana_user_capability_overrides o
				WHERE o."user" = ao."user"
				  AND o.capability = $2
				  AND o.effect = 'allow'
				  AND (o.expires_at IS NULL OR o.expires_at > NOW())
			)
			OR EXISTS (
				SELECT 1 FROM diana_user_roles ur
				INNER JOIN diana_role_capabilities rc ON rc.role_id = ur.role_id
				WHERE ur."user" = ao."user"
				  AND rc.capability = $2
				  AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
			)
		  )
		LIMIT 1
	`, arcadeID, CapabilityVersionsPreview)
	return row != nil
}

// HasArcadeGameAccess reports in a single cached query whether any owner of
// arcadeID is allowed to run (game, internalVersion, romVersion) above the
// public n-1 cap:
//   - An active explicit 'deny' row in diana_version_permissions for that owner
//     (with game_access = true) blocks that owner even if they hold preview.
//   - Otherwise, either an active explicit 'allow' row in diana_version_permissions
//     (with game_access = true) or the versions.preview capability grants access.
func (p *PermissionData) HasArcadeGameAccess(ctx context.Context, arcadeID int64, game string, internalVersion, romVersion int) bool {
	if !p.hasDB() || arcadeID <= 0 || game == "" {
		return false
	}

	cacheKey := fmt.Sprintf("ag:%d:%s:%d:%d", arcadeID, game, internalVersion, romVersion)
	now := time.Now()
	p.accessMu.RLock()
	if entry, ok := p.accessCache[cacheKey]; ok && now.Before(entry.expires) {
		p.accessMu.RUnlock()
		return entry.value
	}
	p.accessMu.RUnlock()

	row := p.DB.One(ctx, `
		SELECT 1
		FROM arcade_owner ao
		WHERE ao.arcade = $1
		  AND NOT EXISTS (
			SELECT 1
			FROM diana_version_permissions vp
			WHERE vp."user" = ao."user"
			  AND vp.game = $2
			  AND vp.effect = 'deny'
			  AND vp.game_access = TRUE
			  AND (vp.expires_at IS NULL OR vp.expires_at > NOW())
			  AND (vp.version = -1 OR ($3 >= 0 AND vp.version = $3))
			  AND (vp.max_rom_version IS NULL OR vp.max_rom_version <= $4)
		  )
		  AND (
			EXISTS (
				SELECT 1
				FROM diana_version_permissions vp
				WHERE vp."user" = ao."user"
				  AND vp.game = $2
				  AND vp.effect = 'allow'
				  AND vp.game_access = TRUE
				  AND (vp.expires_at IS NULL OR vp.expires_at > NOW())
				  AND (vp.version = -1 OR ($3 >= 0 AND vp.version = $3))
				  AND (vp.max_rom_version IS NULL OR vp.max_rom_version >= $4)
			)
			OR (
				NOT EXISTS (
					SELECT 1 FROM diana_user_capability_overrides o
					WHERE o."user" = ao."user"
					  AND o.capability = $5
					  AND o.effect = 'deny'
					  AND (o.expires_at IS NULL OR o.expires_at > NOW())
				)
				AND (
					EXISTS (
						SELECT 1 FROM diana_user_capability_overrides o
						WHERE o."user" = ao."user"
						  AND o.capability = $5
						  AND o.effect = 'allow'
						  AND (o.expires_at IS NULL OR o.expires_at > NOW())
					)
					OR EXISTS (
						SELECT 1 FROM diana_user_roles ur
						INNER JOIN diana_role_capabilities rc ON rc.role_id = ur.role_id
						WHERE ur."user" = ao."user"
						  AND rc.capability = $5
						  AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
					)
				)
			)
		  )
		LIMIT 1
	`, arcadeID, game, internalVersion, romVersion, CapabilityVersionsPreview)

	allowed := row != nil
	p.accessMu.Lock()
	if p.accessCache == nil {
		p.accessCache = make(map[string]cachedBool)
	}
	if len(p.accessCache) > 2048 {
		p.accessCache = make(map[string]cachedBool)
	}
	p.accessCache[cacheKey] = cachedBool{value: allowed, expires: now.Add(accessCacheTTL)}
	p.accessMu.Unlock()
	return allowed
}

type ruleDecision int

const (
	ruleNoMatch ruleDecision = iota
	ruleAllow
	ruleDeny
)

// checkMachineAndArcadeRules evaluates Layer 2 relational overrides:
//  1. diana_machine_restrictions (machine disable or machine ROM cap)
//  2. diana_arcade_version_rules (explicit deny > cap > allow)
func (p *PermissionData) checkMachineAndArcadeRules(
	ctx context.Context,
	machineID int64,
	arcadeID int64,
	game string,
	internalVersion int,
	romVersion int,
) (ruleDecision, int64) {
	if !p.hasDB() {
		return ruleNoMatch, 0
	}

	if machineID > 0 {
		mr := p.DB.One(ctx, `
			SELECT is_disabled, game, max_rom_version
			FROM diana_machine_restrictions
			WHERE machine = $1
			  AND (expires_at IS NULL OR expires_at > NOW())
			LIMIT 1
		`, machineID)
		if mr != nil {
			if mr.Bool("is_disabled") {
				return ruleDeny, 0
			}
			mrGame := mr.Str("game")
			if (mrGame == "" || mrGame == game) && !mr.IsNil("max_rom_version") {
				capRom := mr.Int("max_rom_version")
				if int64(romVersion) > capRom {
					return ruleDeny, capRom
				}
			}
		}
	}

	if arcadeID > 0 && game != "" {
		rows := p.DB.All(ctx, `
			SELECT effect, version, max_rom_version
			FROM diana_arcade_version_rules
			WHERE arcade = $1
			  AND game = $2
			  AND (expires_at IS NULL OR expires_at > NOW())
			  AND (version = -1 OR ($3 >= 0 AND version = $3))
		`, arcadeID, game, internalVersion)
		if len(rows) > 0 {
			// Explicit deny always wins first.
			for _, r := range rows {
				if r.Str("effect") == "deny" {
					if r.IsNil("max_rom_version") || int64(romVersion) >= r.Int("max_rom_version") {
						return ruleDeny, 0
					}
				}
			}
			// Explicit cap checks next.
			for _, r := range rows {
				if r.Str("effect") == "cap" && !r.IsNil("max_rom_version") {
					capRom := r.Int("max_rom_version")
					if int64(romVersion) <= capRom {
						return ruleAllow, capRom
					}
					return ruleDeny, capRom
				}
			}
			// Explicit allow grants access up to optional max_rom_version.
			for _, r := range rows {
				if r.Str("effect") == "allow" {
					if r.IsNil("max_rom_version") || int64(romVersion) <= r.Int("max_rom_version") {
						return ruleAllow, r.Int("max_rom_version")
					}
				}
			}
		}
	}

	return ruleNoMatch, 0
}

// HasCabinetVersionAccess decides whether a cabinet machine may connect for
// (game, gameCode, internalVersion, romVersion) using the deterministic 4-layer engine:
//  1. diana_machine_restrictions (disabled machine or machine ROM cap)
//  2. diana_arcade_version_rules (explicit arcade deny / cap / allow)
//  3. Legacy machine.data[legacyDataKey] override (if still present)
//  4. diana_game_version_policy public n-1 cap (internalVersion + region-aware ROM cap)
//     + owner diana_version_permissions (explicit deny > explicit allow > versions.preview)
func (p *PermissionData) HasCabinetVersionAccess(
	ctx context.Context,
	machine db.Row,
	game string,
	gameCode string,
	internalVersion int,
	romVersion int,
	legacyDataKey string,
) (allowed bool, maxAllowed int64, valid bool) {
	var machineID, arcadeID int64
	var machineData *jsonx.Obj
	if machine != nil {
		machineID = machine.Int("id")
		arcadeID = machine.Int("arcade")
		machineData = jsonx.AsObj(machine.Get("data"))
	}

	// Layer 1 & 2: Machine and arcade rules (always evaluated, even below n-1 cap,
	// so a disabled machine or explicit deny rule always takes effect).
	if decision, capVal := p.checkMachineAndArcadeRules(ctx, machineID, arcadeID, game, internalVersion, romVersion); decision != ruleNoMatch {
		return decision == ruleAllow, capVal, true
	}

	policy := p.GetGameVersionPolicy(ctx, game)
	if !policy.EnforceCabinetGate {
		return true, 0, true
	}

	maxAllowed = int64(policy.PublicMaxROMVersion)

	// Layer 3: Legacy machine.data fallback if still present on the machine.
	if legacyDataKey != "" && machineData != nil {
		if v, ok := machineData.Lookup(legacyDataKey); ok {
			if v == nil {
				return true, 0, true
			}
			fCap, iCap, ok := parseNumericCap(v)
			if !ok {
				return false, 0, false
			}
			maxAllowed = iCap
			if float64(romVersion) <= fCap {
				return true, maxAllowed, true
			}
			if arcadeID > 0 && p.HasArcadeGameAccess(ctx, arcadeID, game, internalVersion, romVersion) {
				return true, maxAllowed, true
			}
			return false, maxAllowed, true
		}
	}

	// Layer 4: Public policy check (enforces internalVersion + primary ROM cap).
	if ok, capVal := p.PublicCabinetAllowed(ctx, game, gameCode, internalVersion, romVersion); ok {
		return true, capVal, true
	}
	if arcadeID > 0 && p.HasArcadeGameAccess(ctx, arcadeID, game, internalVersion, romVersion) {
		return true, maxAllowed, true
	}
	return false, maxAllowed, true
}

func parseNumericCap(v any) (float64, int64, bool) {
	switch n := v.(type) {
	case int:
		return float64(n), int64(n), true
	case int32:
		return float64(n), int64(n), true
	case int64:
		return float64(n), n, true
	case uint:
		return float64(n), int64(n), true
	case uint32:
		return float64(n), int64(n), true
	case uint64:
		if n > math.MaxInt64 {
			return 0, 0, false
		}
		return float64(n), int64(n), true
	case float64:
		if math.IsNaN(n) || math.IsInf(n, 0) {
			return 0, 0, false
		}
		return n, int64(n), true
	case json.Number:
		if i, err := n.Int64(); err == nil {
			return float64(i), i, true
		}
		if f, err := n.Float64(); err == nil && !math.IsNaN(f) && !math.IsInf(f, 0) {
			return f, int64(f), true
		}
		return 0, 0, false
	default:
		return 0, 0, false
	}
}
