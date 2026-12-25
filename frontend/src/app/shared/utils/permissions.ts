import { ChunithmVersions } from "./chunithm"
import { IdacVersions } from "./idac-versions"
import { MaimaiDxVersions } from "./maimai"
import { OngekiVersions } from "./ongeki"

/** Wildcard version value in diana_version_permissions matching all versions of a game. */
export const ALL_VERSIONS = -1

export const PERMISSION_GAME_KEYS = ["chunithm", "ongeki", "maimaidx", "idac", "popn"] as const
export type PermissionGameKey = (typeof PERMISSION_GAME_KEYS)[number]

export interface PermissionGameConfig {
	key: PermissionGameKey
	label: string
	shortLabel: string
	versions: Record<number, string>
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

export const PERMISSION_GAMES: Record<PermissionGameKey, PermissionGameConfig> = {
	chunithm: {
		key: "chunithm",
		label: "CHUNITHM",
		shortLabel: "CHUNI",
		versions: ChunithmVersions,
		romHint: "e.g. 254 for MATE (n-1), 259 for MATE PLUS (n-0)"
	},
	ongeki: {
		key: "ongeki",
		label: "O.N.G.E.K.I.",
		shortLabel: "ONGEKI",
		versions: OngekiVersions,
		romHint: "e.g. 159 for Re:Fresh (n-1), 160 for Re:Fresh Act.2 (n-0)"
	},
	maimaidx: {
		key: "maimaidx",
		label: "maimai DX",
		shortLabel: "maimai",
		versions: MaimaiDxVersions,
		romHint: "e.g. 159 for PRiSM PLUS (n-1), 160 for CiRCLE (n-0)"
	},
	idac: {
		key: "idac",
		label: "Initial D THE ARCADE",
		shortLabel: "IDAC",
		versions: IdacVersions,
		romHint: "e.g. 340 for n-1, 341 for Season 6 (n-0)"
	},
	popn: {
		key: "popn",
		label: "pop'n music",
		shortLabel: "pop'n",
		versions: PopnVersions,
		romHint: "Internal version: 28 for Jam&Fizz (n-1), 29 for High☆Cheers!! (n-0)"
	}
}

export const isPermissionGameKey = (value: string): value is PermissionGameKey =>
	(PERMISSION_GAME_KEYS as readonly string[]).includes(value)

export const getPermissionVersionLabel = (game: string, version: number): string => {
	if (version === ALL_VERSIONS) return "All Versions"
	if (isPermissionGameKey(game)) {
		const name = PERMISSION_GAMES[game].versions[version]
		if (name) return `${name} (v${version})`
	}
	return `v${version}`
}
