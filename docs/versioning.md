# Version Catalog, Policy & Gating

Diana and Cozynet store all supported game releases, regional ROM ranges, and public `n-1` access caps in PostgreSQL. Neither the Go server nor the Hono/React frontend hardcodes version maps or retail cutoffs.

## Database Tables

Defined in `backend/internal/db/migrations/00019_diana_version_catalog.sql` (building on `00017` and `00018`):

| Table | Purpose |
| --- | --- |
| `diana_game_versions` | Canonical catalog of every release per game (`chunithm`, `ongeki`, `maimaidx`, `idac`, `popn`), including `internal_version`, display `name`, `retail_tier` (`legacy`, `n-2`, `n-1`, `n-0`, `upcoming`), `primary_game_code`, JP ROM span (`jp_min_rom`–`jp_max_rom`), `released_at`, and `is_supported`. Partial unique indexes allow at most one `n-0` and one `n-1` per game. |
| `diana_game_rom_ranges` | Maps `(game_code, min_rom..max_rom)` across regions (`JP`, `INTL`, `CN`, `LEGACY`) to `(game, internal_version)`. Covers regional and pre-reboot codes such as `SDBT`, `SDHD`, `SDGS`, `SDHJ`, `SDEZ`, `SDGA`, `SDGB`, `SDEY`, `SDDT`, `SDGT`, and `M39`. |
| `diana_version_feed_observations` | Read-only log of live JP retail versions detected from `https://sls-tech.jp/allnet/ver_list.html`. Never mutates live policies automatically. |
| `diana_game_version_policies` | Active public `n-1` baseline per game: `public_max_internal_version` (web cap), `public_max_rom_version` (cabinet cap), `enforce_web_gate`, and `enforce_cabinet_gate`. |
| `diana_version_permissions` | Per-user `allow` / `deny` overrides (optional version, optional max ROM, separate web/cabinet flags, optional expiry). |

## How Enforcement Works

### Web (Hono API & React SPA)

- `frontend/src/server/utils/version-catalog.ts` caches `diana_game_versions` and `diana_game_rom_ranges` (60s TTL, invalidated immediately on admin edits).
- `GET /api/common/versions` serves the catalog to the SPA (`useVersionCatalog()`), powering all version selectors and labels.
- `frontend/src/server/utils/permissions.ts` enforces `public_max_internal_version` when `enforce_web_gate` is enabled:
  - `member` and `moderator` accounts are capped at `public_max_internal_version`.
  - `preview`, `admin`, and `owner` roles bypass the public cap and can access `n-0`.
  - Explicit `allow` grants in `diana_version_permissions` permit specific games/versions above the cap; explicit `deny` rules override even `preview`.

### Cabinets (Go Backend)

- `backend/internal/store/versions.go` (`VersionData`, 30s cache) resolves `(game_code, rom_version)` through `diana_game_rom_ranges` to an `internal_version`.
- **Fail-closed on unmapped ROMs**: Unknown or future builds resolve to `-1` and are denied rather than silently falling back to an older version.
- **Region-aware capping** (`PermissionData.HasCabinetVersionAccess`):
  - Primary JP / direct game codes (`SDHD`, `SDDT`, `SDEZ`, `SDGT`, `M39`) must satisfy both `internal_version <= public_max_internal_version` and `rom_version <= public_max_rom_version`.
  - Regional and legacy codes (`SDGS`, `SDHJ`, `SDGA`, `SDGB`, `SDEY`, etc.) are checked against `internal_version <= public_max_internal_version`, preventing international `n-0` cabs with lower numeric ROMs from bypassing JP caps while allowing legacy builds (e.g., `SDEY` `1.97`) under newer DX caps.
  - Cabinets above the public cap are allowed if an owner of the cabinet's arcade holds `preview`/`admin`/`owner` or an active `game_access` allow rule (unless blocked by an arcade, machine, or user deny rule).

## Importing Static Data (`diana-read`)

`diana-read` tags imported static rows with the `--version` internal version ID you pass:

```bash
diana-read --game SDHD --version 11 --binfolder /path/to/A000 --optfolder /path/to/option
```

Check the **Ver** column in **Admin → Policy & Presets → Version Catalog** for any release's internal version ID (for example, `11` for CHUNITHM NEW `2.00-2.04`). Once imported, both cabinets (resolved via `diana_game_rom_ranges`) and Cozynet web profiles automatically match that `internal_version`.

## Upkeep When a New Retail Version Ships

All routine updates happen from **Admin → Policy & Presets** with no code changes or redeploys:

1. **Check Retail Feed**: On the **Version Policy** tab, click **Check ALL.Net Feed** (`POST /api/admin/versions/sync-allnet`). Any newer JP ALL.Net ROMs appear in the pending updates banner.
2. **Promote n-0**: Click **Promote** on an observation (or **Promote n-0** in the **Version Catalog** tab). In a single transaction (`POST /api/admin/versions/promote`), Diana inserts the new release as `n-0`, shifts the previous `n-0` to `n-1` and `n-1` to `n-2`, adds the JP ROM range, and optionally updates `diana_game_version_policies` to the new `n-1`.
3. **Edit / Regional ROM Ranges**: Use the **Version Catalog** tab to add non-ALL.Net titles (e.g., pop'n music), edit release metadata, or attach `JP`/`INTL`/`CN`/`LEGACY` ROM ranges.
