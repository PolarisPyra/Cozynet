package store

import (
	"context"
	"strings"
	"sync"
	"time"
)

// GameVersion mirrors a row in diana_game_versions.
type GameVersion struct {
	Game            string
	InternalVersion int
	Name            string
	RetailTier      string
	PrimaryGameCode string
	JPMinROM        int
	JPMaxROM        int
	IsSupported     bool
}

// ROMRange mirrors a row in diana_game_rom_ranges.
type ROMRange struct {
	GameCode        string
	MinROM          int
	MaxROM          int
	Game            string
	InternalVersion int
	Region          string
	Label           string
}

const versionCatalogCacheTTL = 30 * time.Second

type versionCatalogSnapshot struct {
	expires         time.Time
	versionsByGame  map[string][]GameVersion
	rangesByCode    map[string][]ROMRange
	primaryCodeByGV map[string]map[int]string
}

// VersionData provides cached, database-backed game version and multi-region
// ROM range lookups from diana_game_versions and diana_game_rom_ranges.
type VersionData struct {
	*BaseData
	mu   sync.RWMutex
	snap *versionCatalogSnapshot
}

// InvalidateCache clears the in-memory version catalog snapshot.
func (v *VersionData) InvalidateCache() {
	if v == nil {
		return
	}
	v.mu.Lock()
	v.snap = nil
	v.mu.Unlock()
}

func (v *VersionData) load(ctx context.Context) *versionCatalogSnapshot {
	if v == nil || v.BaseData == nil || v.DB == nil || v.DB.Pool == nil {
		return nil
	}
	now := time.Now()
	v.mu.RLock()
	if v.snap != nil && now.Before(v.snap.expires) {
		s := v.snap
		v.mu.RUnlock()
		return s
	}
	v.mu.RUnlock()

	verRows := v.DB.All(ctx, `
		SELECT
			game,
			internal_version,
			name,
			retail_tier,
			primary_game_code,
			jp_min_rom,
			jp_max_rom,
			is_supported
		FROM diana_game_versions
		ORDER BY game ASC, internal_version DESC
	`)
	rangeRows := v.DB.All(ctx, `
		SELECT
			game_code,
			min_rom,
			max_rom,
			game,
			internal_version,
			region,
			COALESCE(label, '') AS label
		FROM diana_game_rom_ranges
		ORDER BY game_code ASC, min_rom ASC
	`)
	if verRows == nil && rangeRows == nil {
		return nil
	}

	snap := &versionCatalogSnapshot{
		expires:         now.Add(versionCatalogCacheTTL),
		versionsByGame:  make(map[string][]GameVersion),
		rangesByCode:    make(map[string][]ROMRange),
		primaryCodeByGV: make(map[string]map[int]string),
	}

	for _, r := range verRows {
		gv := GameVersion{
			Game:            r.Str("game"),
			InternalVersion: int(r.Int("internal_version")),
			Name:            r.Str("name"),
			RetailTier:      r.Str("retail_tier"),
			PrimaryGameCode: strings.ToUpper(strings.TrimSpace(r.Str("primary_game_code"))),
			JPMinROM:        int(r.Int("jp_min_rom")),
			JPMaxROM:        int(r.Int("jp_max_rom")),
			IsSupported:     r.Bool("is_supported"),
		}
		snap.versionsByGame[gv.Game] = append(snap.versionsByGame[gv.Game], gv)
		if snap.primaryCodeByGV[gv.Game] == nil {
			snap.primaryCodeByGV[gv.Game] = make(map[int]string)
		}
		snap.primaryCodeByGV[gv.Game][gv.InternalVersion] = gv.PrimaryGameCode
	}

	for _, r := range rangeRows {
		rr := ROMRange{
			GameCode:        strings.ToUpper(strings.TrimSpace(r.Str("game_code"))),
			MinROM:          int(r.Int("min_rom")),
			MaxROM:          int(r.Int("max_rom")),
			Game:            r.Str("game"),
			InternalVersion: int(r.Int("internal_version")),
			Region:          strings.ToUpper(strings.TrimSpace(r.Str("region"))),
			Label:           r.Str("label"),
		}
		snap.rangesByCode[rr.GameCode] = append(snap.rangesByCode[rr.GameCode], rr)
	}

	v.mu.Lock()
	v.snap = snap
	v.mu.Unlock()
	return snap
}

// ResolveROM maps (gameCode, romVersion) to its canonical (game, internalVersion,
// region) using diana_game_rom_ranges. Returns ok=false if the DB catalog is
// unavailable or if the ROM version falls outside all known ranges.
func (v *VersionData) ResolveROM(ctx context.Context, gameCode string, romVersion int) (ROMRange, bool) {
	snap := v.load(ctx)
	if snap == nil {
		return ROMRange{}, false
	}
	code := strings.ToUpper(strings.TrimSpace(gameCode))
	for _, rr := range snap.rangesByCode[code] {
		if romVersion >= rr.MinROM && romVersion <= rr.MaxROM {
			return rr, true
		}
	}
	return ROMRange{}, false
}

// HasCatalog reports whether the DB version catalog is loaded and populated
// for gameCode. Servlets use this to fall back to compiled ranges only when
// running in DB-less unit tests.
func (v *VersionData) HasCatalog(ctx context.Context, gameCode string) bool {
	snap := v.load(ctx)
	if snap == nil {
		return false
	}
	return len(snap.rangesByCode[strings.ToUpper(strings.TrimSpace(gameCode))]) > 0
}

// GetRetailTier returns the version entry tagged with tier ("n-1" or "n-0")
// for game from diana_game_versions.
func (v *VersionData) GetRetailTier(ctx context.Context, game, tier string) (GameVersion, bool) {
	snap := v.load(ctx)
	if snap == nil {
		return GameVersion{}, false
	}
	for _, gv := range snap.versionsByGame[game] {
		if gv.RetailTier == tier {
			return gv, true
		}
	}
	return GameVersion{}, false
}

// PrimaryGameCodeFor returns the authoritative primary game code (e.g. SDHD,
// SDBT, SDEZ, SDDT, SDGT, M39) for (game, internalVersion).
func (v *VersionData) PrimaryGameCodeFor(ctx context.Context, game string, internalVersion int) string {
	snap := v.load(ctx)
	if snap == nil {
		return ""
	}
	if byVer, ok := snap.primaryCodeByGV[game]; ok {
		return byVer[internalVersion]
	}
	return ""
}

// IsPrimaryROMCode reports whether gameCode uses the same ROM numbering space
// as policy.PublicMaxROMVersion for the policy's target internal version.
// Regional (INTL/CN) and legacy pre-DX/pre-NEW codes with separate ROM sequences
// return false so cabinet gating uses internalVersion without false ROM
// comparisons across incompatible numbering spaces.
func IsPrimaryROMCode(ctx context.Context, versions *VersionData, game, gameCode string, policyInternalVersion int) bool {
	code := strings.ToUpper(strings.TrimSpace(gameCode))
	if code == "" {
		return true
	}
	if versions != nil {
		if primary := versions.PrimaryGameCodeFor(ctx, game, policyInternalVersion); primary != "" {
			return code == primary
		}
	}
	// Fallback when VersionData has no DB attached (unit tests): regional and
	// legacy pre-DX codes have offset ROM sequences.
	switch code {
	case "SDGS", "SDHJ", "SDGA", "SDGB",
		"SBXL", "SBZF", "SDBM", "SDCQ", "SDDK", "SDDZ", "SDEY":
		return false
	default:
		return true
	}
}
