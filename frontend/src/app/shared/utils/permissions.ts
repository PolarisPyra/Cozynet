import { ChunithmVersions } from "./chunithm"
import { IdacVersions } from "./idac-versions"
import { MaimaiDxVersions } from "./maimai"
import { OngekiVersions } from "./ongeki"

/** Wildcard version value in diana_version_permissions matching all versions of a game. */
export const ALL_VERSIONS = -1

export const PERMISSION_GAME_KEYS = ["chunithm", "ongeki", "maimaidx", "idac", "popn"] as const
export type PermissionGameKey = (typeof PERMISSION_GAME_KEYS)[number]

export interface PermissionRomOption {
	value: number
	label: string
}

export interface PermissionVersionEntry {
	internalVersion: number
	name: string
	maxRom: number
	romRange?: string
	retailTier?: "n-0" | "n-1"
}

export interface PermissionGameConfig {
	key: PermissionGameKey
	label: string
	shortLabel: string
	versions: Record<number, string>
	versionCatalog: PermissionVersionEntry[]
	romOptions: PermissionRomOption[]
	romHint?: string
}

export const PopnVersions: Record<number, string> = {
	24: "Usaneko",
	25: "peace",
	26: "Kaimei Riddles",
	27: "UniLab",
	28: "Jam&Fizz",
	29: "High☆Cheers!!"
}

const buildRomOptions = (catalog: PermissionVersionEntry[], isDirectVersion = false): PermissionRomOption[] =>
	catalog.map(entry => {
		const tier = entry.retailTier ? ` · ${entry.retailTier}` : ""
		if (isDirectVersion) {
			return {
				value: entry.maxRom,
				label: `${entry.name} (v${entry.maxRom}${tier})`
			}
		}
		const range = entry.romRange ? ` · ${entry.romRange}` : ""
		return {
			value: entry.maxRom,
			label: `${entry.name} (ROM <= ${entry.maxRom}${range}${tier})`
		}
	})

const CHUNITHM_CATALOG: PermissionVersionEntry[] = [
	{ internalVersion: 21, name: "MATE PLUS", maxRom: 259, romRange: "2.55-2.59", retailTier: "n-0" },
	{ internalVersion: 20, name: "MATE", maxRom: 254, romRange: "2.50-2.54", retailTier: "n-1" },
	{ internalVersion: 19, name: "X-VERSE-X", maxRom: 249, romRange: "2.45-2.49" },
	{ internalVersion: 18, name: "X-VERSE", maxRom: 244, romRange: "2.40-2.44" },
	{ internalVersion: 17, name: "VERSE", maxRom: 239, romRange: "2.30-2.39" },
	{ internalVersion: 16, name: "LUMINOUS PLUS", maxRom: 229, romRange: "2.25-2.29" },
	{ internalVersion: 15, name: "LUMINOUS", maxRom: 224, romRange: "2.20-2.24" },
	{ internalVersion: 14, name: "SUN PLUS", maxRom: 219, romRange: "2.15-2.19" },
	{ internalVersion: 13, name: "SUN", maxRom: 214, romRange: "2.10-2.14" },
	{ internalVersion: 12, name: "NEW PLUS", maxRom: 209, romRange: "2.05-2.09" },
	{ internalVersion: 11, name: "NEW", maxRom: 204, romRange: "2.00-2.04" },
	{ internalVersion: 10, name: "PARADISE / LOST", maxRom: 199, romRange: "1.50-1.99" },
	{ internalVersion: 9, name: "CRYSTAL PLUS", maxRom: 149, romRange: "1.45-1.49" },
	{ internalVersion: 8, name: "CRYSTAL", maxRom: 144, romRange: "1.40-1.44" },
	{ internalVersion: 7, name: "AMAZON PLUS", maxRom: 139, romRange: "1.35-1.39" },
	{ internalVersion: 6, name: "AMAZON", maxRom: 134, romRange: "1.30-1.34" },
	{ internalVersion: 5, name: "STAR PLUS", maxRom: 129, romRange: "1.25-1.29" },
	{ internalVersion: 4, name: "STAR", maxRom: 124, romRange: "1.20-1.24" },
	{ internalVersion: 3, name: "AIR PLUS", maxRom: 119, romRange: "1.15-1.19" },
	{ internalVersion: 2, name: "AIR", maxRom: 114, romRange: "1.10-1.14" },
	{ internalVersion: 1, name: "CHUNITHM PLUS", maxRom: 109, romRange: "1.05-1.09" },
	{ internalVersion: 0, name: "CHUNITHM", maxRom: 104, romRange: "1.00-1.04" }
]

const ONGEKI_CATALOG: PermissionVersionEntry[] = [
	{ internalVersion: 9, name: "Re:Fresh Act.2", maxRom: 169, romRange: "1.60-1.69", retailTier: "n-0" },
	{ internalVersion: 8, name: "Re:Fresh", maxRom: 159, romRange: "1.50-1.59", retailTier: "n-1" },
	{ internalVersion: 7, name: "bright MEMORY", maxRom: 149, romRange: "1.35-1.49" },
	{ internalVersion: 6, name: "bright", maxRom: 134, romRange: "1.30-1.34" },
	{ internalVersion: 5, name: "R.E.D. PLUS", maxRom: 129, romRange: "1.25-1.29" },
	{ internalVersion: 4, name: "R.E.D.", maxRom: 124, romRange: "1.20-1.24" },
	{ internalVersion: 3, name: "SUMMER PLUS", maxRom: 119, romRange: "1.15-1.19" },
	{ internalVersion: 2, name: "SUMMER", maxRom: 114, romRange: "1.10-1.14" },
	{ internalVersion: 1, name: "O.N.G.E.K.I. PLUS", maxRom: 109, romRange: "1.05-1.09" },
	{ internalVersion: 0, name: "O.N.G.E.K.I.", maxRom: 104, romRange: "1.00-1.04" }
]

const MAIMAIDX_CATALOG: PermissionVersionEntry[] = [
	{ internalVersion: 27, name: "maimai DX MAGiCAL", maxRom: 174, romRange: "1.70-1.74", retailTier: "n-0" },
	{ internalVersion: 26, name: "maimai DX CiRCLE PLUS", maxRom: 169, romRange: "1.65-1.69", retailTier: "n-1" },
	{ internalVersion: 25, name: "maimai DX CiRCLE", maxRom: 164, romRange: "1.60-1.64" },
	{ internalVersion: 24, name: "maimai DX PRiSM PLUS", maxRom: 159, romRange: "1.55-1.59" },
	{ internalVersion: 23, name: "maimai DX PRiSM", maxRom: 154, romRange: "1.50-1.54" },
	{ internalVersion: 22, name: "maimai DX BUDDiES PLUS", maxRom: 149, romRange: "1.45-1.49" },
	{ internalVersion: 21, name: "maimai DX BUDDiES", maxRom: 144, romRange: "1.40-1.44" },
	{ internalVersion: 20, name: "maimai DX FESTiVAL PLUS", maxRom: 139, romRange: "1.35-1.39" },
	{ internalVersion: 19, name: "maimai DX FESTiVAL", maxRom: 134, romRange: "1.30-1.34" },
	{ internalVersion: 18, name: "maimai DX UNiVERSE PLUS", maxRom: 129, romRange: "1.25-1.29" },
	{ internalVersion: 17, name: "maimai DX UNiVERSE", maxRom: 124, romRange: "1.20-1.24" },
	{ internalVersion: 16, name: "maimai DX Splash PLUS", maxRom: 119, romRange: "1.17-1.19" },
	{ internalVersion: 15, name: "maimai DX Splash", maxRom: 116, romRange: "1.14-1.16" },
	{ internalVersion: 14, name: "maimai DX PLUS", maxRom: 113, romRange: "1.10-1.13" },
	{ internalVersion: 13, name: "maimai DX", maxRom: 109, romRange: "1.00-1.09" }
]

const IDAC_CATALOG: PermissionVersionEntry[] = [
	{ internalVersion: 5, name: "Season 6", maxRom: 349, romRange: "3.30-3.41", retailTier: "n-0" },
	{ internalVersion: 4, name: "Season 5", maxRom: 329, romRange: "3.00-3.21", retailTier: "n-1" },
	{ internalVersion: 3, name: "Season 4", maxRom: 299, romRange: "2.40-2.80" },
	{ internalVersion: 2, name: "Season 3", maxRom: 239, romRange: "2.00-2.31" },
	{ internalVersion: 1, name: "Season 2", maxRom: 199, romRange: "1.40-1.70" },
	{ internalVersion: 0, name: "Season 1", maxRom: 139, romRange: "1.05-1.31" }
]

const POPN_CATALOG: PermissionVersionEntry[] = [
	{ internalVersion: 29, name: "High☆Cheers!!", maxRom: 29, retailTier: "n-0" },
	{ internalVersion: 28, name: "Jam&Fizz", maxRom: 28, retailTier: "n-1" },
	{ internalVersion: 27, name: "UniLab", maxRom: 27 },
	{ internalVersion: 26, name: "Kaimei Riddles", maxRom: 26 },
	{ internalVersion: 25, name: "peace", maxRom: 25 },
	{ internalVersion: 24, name: "Usaneko", maxRom: 24 }
]

export const PERMISSION_GAMES: Record<PermissionGameKey, PermissionGameConfig> = {
	chunithm: {
		key: "chunithm",
		label: "CHUNITHM",
		shortLabel: "CHUNI",
		versions: ChunithmVersions,
		versionCatalog: CHUNITHM_CATALOG,
		romOptions: buildRomOptions(CHUNITHM_CATALOG),
		romHint: "e.g. 254 for MATE (n-1), 259 for MATE PLUS (n-0)"
	},
	ongeki: {
		key: "ongeki",
		label: "O.N.G.E.K.I.",
		shortLabel: "ONGEKI",
		versions: OngekiVersions,
		versionCatalog: ONGEKI_CATALOG,
		romOptions: buildRomOptions(ONGEKI_CATALOG),
		romHint: "e.g. 159 for Re:Fresh (n-1), 169 for Re:Fresh Act.2 (n-0)"
	},
	maimaidx: {
		key: "maimaidx",
		label: "maimai DX",
		shortLabel: "maimai",
		versions: MaimaiDxVersions,
		versionCatalog: MAIMAIDX_CATALOG,
		romOptions: buildRomOptions(MAIMAIDX_CATALOG),
		romHint: "e.g. 169 for CiRCLE PLUS (n-1), 174 for MAGiCAL (n-0)"
	},
	idac: {
		key: "idac",
		label: "Initial D THE ARCADE",
		shortLabel: "IDAC",
		versions: IdacVersions,
		versionCatalog: IDAC_CATALOG,
		romOptions: buildRomOptions(IDAC_CATALOG),
		romHint: "e.g. 329 for Season 5 3.00-3.21 (n-1), 341 for Season 6 3.30-3.41 (n-0)"
	},
	popn: {
		key: "popn",
		label: "pop'n music",
		shortLabel: "pop'n",
		versions: PopnVersions,
		versionCatalog: POPN_CATALOG,
		romOptions: buildRomOptions(POPN_CATALOG, true),
		romHint: "Internal version: 28 for Jam&Fizz (n-1), 29 for High☆Cheers!! (n-0)"
	}
}

export const isPermissionGameKey = (value: string): value is PermissionGameKey =>
	(PERMISSION_GAME_KEYS as readonly string[]).includes(value)

export const getVersionCatalogEntry = (
	game: PermissionGameKey,
	internalVersion: number
): PermissionVersionEntry | undefined =>
	PERMISSION_GAMES[game].versionCatalog.find(entry => entry.internalVersion === internalVersion)

export const getRetailTierEntry = (
	game: PermissionGameKey,
	tier: "n-0" | "n-1"
): PermissionVersionEntry | undefined =>
	PERMISSION_GAMES[game].versionCatalog.find(entry => entry.retailTier === tier)

export const getPermissionVersionLabel = (game: string, version: number): string => {
	if (version === ALL_VERSIONS) return "All Versions"
	if (isPermissionGameKey(game)) {
		const name = PERMISSION_GAMES[game].versions[version]
		if (name) return `${name} (v${version})`
	}
	return `v${version}`
}
