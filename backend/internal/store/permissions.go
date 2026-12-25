package store

import (
	"context"
	"encoding/json"
	"math"
	"sync"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// AllVersions is the wildcard version value in diana_version_permissions,
// matching every internal version of a game.
const AllVersions = -1

// CapabilityVersionsPreview grants n-0 (latest/preview) web and cabinet access
// unless explicitly denied for a user via diana_user_capability_overrides.
const CapabilityVersionsPreview = "versions.preview"

// GameVersionPolicy mirrors a row of diana_game_version_policy.
type GameVersionPolicy struct {
	Game                     string
	PublicMaxInternalVersion int
	PublicMaxROMVersion      int
	EnforceWebGate           bool
	EnforceCabinetGate       bool
}

var defaultGameVersionPolicies = map[string]GameVersionPolicy{
	"chunithm": {Game: "chunithm", PublicMaxInternalVersion: 21, PublicMaxROMVersion: 259, EnforceWebGate: true, EnforceCabinetGate: true},
	"ongeki":   {Game: "ongeki", PublicMaxInternalVersion: 8, PublicMaxROMVersion: 159, EnforceWebGate: true, EnforceCabinetGate: true},
	"maimaidx": {Game: "maimaidx", PublicMaxInternalVersion: 24, PublicMaxROMVersion: 159, EnforceWebGate: true, EnforceCabinetGate: true},
	"idac":     {Game: "idac", PublicMaxInternalVersion: 1, PublicMaxROMVersion: 340, EnforceWebGate: true, EnforceCabinetGate: true},
	"popn":     {Game: "popn", PublicMaxInternalVersion: 0, PublicMaxROMVersion: 99999, EnforceWebGate: false, EnforceCabinetGate: false},
}

const policyCacheTTL = 10 * time.Second

type cachedPolicy struct {
	policy  GameVersionPolicy
	expires time.Time
}

// PermissionData manages structured per-game / per-version access grants
// stored in diana_version_permissions, role-based capabilities, and
// diana_game_version_policy.
type PermissionData struct {
	*BaseData
	policyMu    sync.RWMutex
	policyCache map[string]cachedPolicy
}

// DefaultGameVersionPolicy returns the compiled-in n-1 fallback policy for game.
func DefaultGameVersionPolicy(game string, fallbackMaxROM int) GameVersionPolicy {
	if p, ok := defaultGameVersionPolicies[game]; ok {
		return p
	}
	return GameVersionPolicy{
		Game:                     game,
		PublicMaxInternalVersion: 0,
		PublicMaxROMVersion:      fallbackMaxROM,
		EnforceWebGate:           true,
		EnforceCabinetGate:       true,
	}
}

// GetGameVersionPolicy loads the configured version policy for game from
// diana_game_version_policy (cached for 10s), falling back to compiled defaults.
func (p *PermissionData) GetGameVersionPolicy(ctx context.Context, game string, fallbackMaxROM int) GameVersionPolicy {
	def := DefaultGameVersionPolicy(game, fallbackMaxROM)
	if p == nil || p.DB == nil || p.DB.Pool == nil || game == "" {
		if fallbackMaxROM > 0 {
			def.PublicMaxROMVersion = fallbackMaxROM
		}
		return def
	}

	now := time.Now()
	p.policyMu.RLock()
	if entry, ok := p.policyCache[game]; ok && now.Before(entry.expires) {
		p.policyMu.RUnlock()
		return entry.policy
	}
	p.policyMu.RUnlock()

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

	pol := def
	if row != nil {
		pol = GameVersionPolicy{
			Game:                     game,
			PublicMaxInternalVersion: int(row.Int("public_max_internal_version")),
			PublicMaxROMVersion:      int(row.Int("public_max_rom_version")),
			EnforceWebGate:           row.Bool("enforce_web_gate"),
			EnforceCabinetGate:       row.Bool("enforce_cabinet_gate"),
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

// HasUserCapability reports whether userID holds capability via active
// diana_user_roles / diana_user_capability_overrides (explicit deny always wins).
func (p *PermissionData) HasUserCapability(ctx context.Context, userID int64, capability string) bool {
	if p == nil || p.DB == nil || p.DB.Pool == nil || userID <= 0 || capability == "" {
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
	if p == nil || p.DB == nil || p.DB.Pool == nil || arcadeID <= 0 {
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

// HasArcadeGameAccess reports whether any owner of arcadeID holds either the
// versions.preview capability (n-0 role access) or an active
// diana_version_permissions grant with game_access enabled that covers
// (game, internalVersion, romVersion).
//
// Pass internalVersion < 0 when the ROM version does not map to a known
// internal version; in that case only wildcard (version = -1) grants match.
func (p *PermissionData) HasArcadeGameAccess(ctx context.Context, arcadeID int64, game string, internalVersion, romVersion int) bool {
	if p == nil || p.DB == nil || p.DB.Pool == nil || arcadeID <= 0 || game == "" {
		return false
	}
	if p.HasArcadePreviewAccess(ctx, arcadeID) {
		return true
	}
	row := p.DB.One(ctx, `
		SELECT 1
		FROM diana_version_permissions vp
		INNER JOIN arcade_owner ao ON ao."user" = vp."user"
		WHERE ao.arcade = $1
		  AND vp.game = $2
		  AND vp.game_access = TRUE
		  AND (vp.expires_at IS NULL OR vp.expires_at > NOW())
		  AND (vp.version = -1 OR ($3 >= 0 AND vp.version = $3))
		  AND (vp.max_rom_version IS NULL OR vp.max_rom_version >= $4)
		LIMIT 1
	`, arcadeID, game, internalVersion, romVersion)
	return row != nil
}

// HasCabinetVersionAccess decides whether a cabinet machine may connect for
// (game, internalVersion, romVersion) under diana_game_version_policy (falling
// back to publicMaxROM when no DB is attached).
//
// Legacy machine.data[legacyDataKey] overrides are still respected:
//   - key present with JSON null => unrestricted (allowed = true, valid = true)
//   - key present with non-numeric value => invalid (allowed = false, valid = false)
//   - key present with numeric cap => allowed if romVersion <= cap
//
// When the ROM version exceeds the public/legacy cap, any owner of
// machine.arcade with versions.preview capability or an active
// diana_version_permissions grant (game_access = true) allows the connection.
func (p *PermissionData) HasCabinetVersionAccess(
	ctx context.Context,
	machine db.Row,
	game string,
	internalVersion int,
	romVersion int,
	publicMaxROM int,
	legacyDataKey string,
) (allowed bool, maxAllowed int64, valid bool) {
	policy := p.GetGameVersionPolicy(ctx, game, publicMaxROM)
	if !policy.EnforceCabinetGate {
		return true, 0, true
	}

	effectivePublicCap := policy.PublicMaxROMVersion
	var machineData *jsonx.Obj
	if machine != nil {
		machineData = jsonx.AsObj(machine.Get("data"))
	}

	maxAllowed = int64(effectivePublicCap)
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
			if machine != nil && p.HasArcadeGameAccess(ctx, machine.Int("arcade"), game, internalVersion, romVersion) {
				return true, maxAllowed, true
			}
			return false, maxAllowed, true
		}
	}

	if romVersion <= effectivePublicCap {
		return true, maxAllowed, true
	}
	if machine != nil && p.HasArcadeGameAccess(ctx, machine.Int("arcade"), game, internalVersion, romVersion) {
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
