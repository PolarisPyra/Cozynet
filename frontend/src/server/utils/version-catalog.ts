import { isPermissionGameKey, PERMISSION_GAME_KEYS, type PermissionGameKey } from "@/app/shared/utils/permissions"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cached, invalidateCacheKey, invalidateCachePrefix } from "@/server/utils/cache"

const VERSION_CATALOG_TTL_MS = 60 * 1000

export type RetailTier = "legacy" | "n-2" | "n-1" | "n-0" | "upcoming"
export type RomRegion = "JP" | "INTL" | "CN" | "LEGACY"

export interface GameVersionRecord {
	game: PermissionGameKey
	internalVersion: number
	name: string
	retailTier: RetailTier
	primaryGameCode: string
	jpMinRom: number
	jpMaxRom: number
	romRange: string | null
	releasedAt: string | null
	isSupported: boolean
	updatedAt: string | null
}

export interface GameRomRangeRecord {
	gameCode: string
	minRom: number
	maxRom: number
	game: PermissionGameKey
	internalVersion: number
	region: RomRegion
	label: string | null
}

export interface VersionCatalogSnapshot {
	versions: GameVersionRecord[]
	romRanges: GameRomRangeRecord[]
	byGame: Record<PermissionGameKey, GameVersionRecord[]>
}

type GameVersionRow = {
	game: string
	internal_version: number
	name: string
	retail_tier: string
	primary_game_code: string
	jp_min_rom: number
	jp_max_rom: number
	released_at: string | Date | null
	is_supported: boolean
	updated_at: string | Date | null
} & Row

type GameRomRangeRow = {
	game_code: string
	min_rom: number
	max_rom: number
	game: string
	internal_version: number
	region: string
	label: string | null
} & Row

export const formatRomCode = (rom: number): string => {
	const major = Math.floor(rom / 100)
	const minor = rom % 100
	return `${major}.${String(minor).padStart(2, "0")}`
}

export const formatRomRange = (game: PermissionGameKey, minRom: number, maxRom: number): string | null => {
	if (game === "popn") return null
	if (minRom === maxRom) return formatRomCode(minRom)
	return `${formatRomCode(minRom)}-${formatRomCode(maxRom)}`
}

const formatDateOnly = (value: string | Date | null | undefined): string | null => {
	if (!value) return null
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10)
	}
	const s = String(value)
	return s.length >= 10 ? s.slice(0, 10) : s
}

const formatTimestamp = (value: string | Date | null | undefined): string | null => {
	if (!value) return null
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? null : value.toISOString()
	}
	return String(value)
}

export const getVersionCatalog = (): Promise<VersionCatalogSnapshot> =>
	cached("version_catalog:all", VERSION_CATALOG_TTL_MS, async () => {
		const [[versionRows], [rangeRows]] = await Promise.all([
			db.execute<GameVersionRow[]>(
				`SELECT
					game,
					internal_version,
					name,
					retail_tier,
					primary_game_code,
					jp_min_rom,
					jp_max_rom,
					released_at,
					is_supported,
					updated_at
				FROM diana_game_versions
				ORDER BY game ASC, internal_version DESC`
			),
			db.execute<GameRomRangeRow[]>(
				`SELECT
					game_code,
					min_rom,
					max_rom,
					game,
					internal_version,
					region,
					label
				FROM diana_game_rom_ranges
				ORDER BY game ASC, internal_version DESC, game_code ASC, min_rom ASC`
			)
		])

		const byGame: Record<PermissionGameKey, GameVersionRecord[]> = {
			chunithm: [],
			ongeki: [],
			maimaidx: [],
			idac: [],
			popn: []
		}
		const versions: GameVersionRecord[] = []

		for (const row of versionRows) {
			const gameRaw = String(row.game)
			if (!isPermissionGameKey(gameRaw)) continue
			const jpMinRom = Number(row.jp_min_rom)
			const jpMaxRom = Number(row.jp_max_rom)
			const record: GameVersionRecord = {
				game: gameRaw,
				internalVersion: Number(row.internal_version),
				name: String(row.name),
				retailTier: String(row.retail_tier) as RetailTier,
				primaryGameCode: String(row.primary_game_code),
				jpMinRom,
				jpMaxRom,
				romRange: formatRomRange(gameRaw, jpMinRom, jpMaxRom),
				releasedAt: formatDateOnly(row.released_at),
				isSupported: Boolean(row.is_supported),
				updatedAt: formatTimestamp(row.updated_at)
			}
			versions.push(record)
			byGame[gameRaw].push(record)
		}

		const romRanges: GameRomRangeRecord[] = []
		for (const row of rangeRows) {
			const gameRaw = String(row.game)
			if (!isPermissionGameKey(gameRaw)) continue
			romRanges.push({
				gameCode: String(row.game_code),
				minRom: Number(row.min_rom),
				maxRom: Number(row.max_rom),
				game: gameRaw,
				internalVersion: Number(row.internal_version),
				region: String(row.region) as RomRegion,
				label: row.label !== null && row.label !== undefined ? String(row.label) : null
			})
		}

		return { versions, romRanges, byGame }
	})

export const getGameVersions = async (game: PermissionGameKey): Promise<GameVersionRecord[]> => {
	const catalog = await getVersionCatalog()
	return catalog.byGame[game] ?? []
}

export const getRetailTierVersion = async (
	game: PermissionGameKey,
	tier: "n-1" | "n-0"
): Promise<GameVersionRecord | null> => {
	const list = await getGameVersions(game)
	return list.find(v => v.retailTier === tier) ?? null
}

export const getGameVersionNumbersDesc = async (game: PermissionGameKey): Promise<number[]> => {
	const list = await getGameVersions(game)
	return list.map(v => v.internalVersion)
}

export const invalidateVersionCatalogCache = () => {
	invalidateCacheKey("version_catalog:all")
	invalidateCachePrefix("ver_policy:")
	invalidateCachePrefix("enforced_ver:")
}

export const getOrderedGameKeys = (): readonly PermissionGameKey[] => PERMISSION_GAME_KEYS
