/** Wildcard version value in diana_version_permissions matching all versions of a game. */
export const ALL_VERSIONS = -1

export const PERMISSION_GAME_KEYS = ["chunithm", "ongeki", "maimaidx", "idac", "popn"] as const
export type PermissionGameKey = (typeof PERMISSION_GAME_KEYS)[number]

export type RetailTier = "legacy" | "n-2" | "n-1" | "n-0" | "upcoming"
export type RomRegion = "JP" | "INTL" | "CN" | "LEGACY"

export interface PermissionRomOption {
	value: number
	label: string
}

export interface GameVersionCatalogEntry {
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

export interface GameRomRangeEntry {
	gameCode: string
	minRom: number
	maxRom: number
	game: PermissionGameKey
	internalVersion: number
	region: RomRegion
	label: string | null
}

export interface VersionCatalogData {
	versions: GameVersionCatalogEntry[]
	romRanges: GameRomRangeEntry[]
	byGame: Record<PermissionGameKey, GameVersionCatalogEntry[]>
}

export interface PermissionGameConfig {
	key: PermissionGameKey
	label: string
	shortLabel: string
	defaultGameCode: string
	isDirectVersion: boolean
}

export const PERMISSION_GAMES: Record<PermissionGameKey, PermissionGameConfig> = {
	chunithm: {
		key: "chunithm",
		label: "CHUNITHM",
		shortLabel: "CHUNI",
		defaultGameCode: "SDHD",
		isDirectVersion: false
	},
	ongeki: {
		key: "ongeki",
		label: "O.N.G.E.K.I.",
		shortLabel: "ONGEKI",
		defaultGameCode: "SDDT",
		isDirectVersion: false
	},
	maimaidx: {
		key: "maimaidx",
		label: "maimai DX",
		shortLabel: "maimai",
		defaultGameCode: "SDEZ",
		isDirectVersion: false
	},
	idac: {
		key: "idac",
		label: "Initial D THE ARCADE",
		shortLabel: "IDAC",
		defaultGameCode: "SDGT",
		isDirectVersion: false
	},
	popn: {
		key: "popn",
		label: "pop'n music",
		shortLabel: "pop'n",
		defaultGameCode: "M39",
		isDirectVersion: true
	}
}

export const isPermissionGameKey = (value: string): value is PermissionGameKey =>
	(PERMISSION_GAME_KEYS as readonly string[]).includes(value)

export const formatRomCode = (rom: number): string => {
	const major = Math.floor(rom / 100)
	const minor = rom % 100
	return `${major}.${String(minor).padStart(2, "0")}`
}

export const formatGameRom = (game: PermissionGameKey, rom: number): string =>
	PERMISSION_GAMES[game].isDirectVersion ? String(rom) : formatRomCode(rom)

export const formatVersionNumber = (
	entry: Pick<GameVersionCatalogEntry, "internalVersion" | "romRange">
): string => entry.romRange ?? String(entry.internalVersion)

export const formatVersionOptionLabel = (
	entry: Pick<GameVersionCatalogEntry, "name" | "internalVersion" | "romRange">
): string => `${entry.name} ${formatVersionNumber(entry)}`

export const buildRomOptionsFromCatalog = (
	game: PermissionGameKey,
	entries: readonly GameVersionCatalogEntry[]
): PermissionRomOption[] => {
	const isDirect = PERMISSION_GAMES[game].isDirectVersion
	// Deduplicate identical jpMaxRom values (e.g. legacy eras) so SelectItem values remain unique.
	const seen = new Set<number>()
	const options: PermissionRomOption[] = []
	for (const entry of entries) {
		if (seen.has(entry.jpMaxRom)) continue
		seen.add(entry.jpMaxRom)
		options.push({
			value: entry.jpMaxRom,
			label: isDirect ? `${entry.name} ${entry.jpMaxRom}` : `${entry.name} ${formatRomCode(entry.jpMaxRom)}`
		})
	}
	return options
}

export const getVersionCatalogEntryFromList = (
	entries: readonly GameVersionCatalogEntry[] | undefined,
	internalVersion: number
): GameVersionCatalogEntry | undefined => entries?.find(entry => entry.internalVersion === internalVersion)

export const getRetailTierFromList = (
	entries: readonly GameVersionCatalogEntry[] | undefined,
	tier: "n-0" | "n-1"
): GameVersionCatalogEntry | undefined => entries?.find(entry => entry.retailTier === tier)

export const getVersionLabelFromCatalog = (
	byGame: Partial<Record<PermissionGameKey, readonly GameVersionCatalogEntry[]>> | undefined,
	game: string,
	version: number
): string => {
	if (version === ALL_VERSIONS) return "All Versions"
	if (isPermissionGameKey(game)) {
		const entry = byGame?.[game]?.find(v => v.internalVersion === version)
		if (entry) return `${entry.name} ${formatVersionNumber(entry)}`
	}
	return String(version)
}

export const buildRomHintFromCatalog = (
	game: PermissionGameKey,
	entries: readonly GameVersionCatalogEntry[] | undefined
): string => {
	const n1 = getRetailTierFromList(entries, "n-1")
	const n0 = getRetailTierFromList(entries, "n-0")
	if (n1 && n0) {
		return `e.g. ${n1.jpMaxRom} for ${n1.name}, ${n0.jpMaxRom} for ${n0.name}`
	}
	if (n1) {
		return `e.g. ${n1.jpMaxRom} for ${n1.name}`
	}
	return PERMISSION_GAMES[game].isDirectVersion ? "Internal version number" : "ROM version number"
}
