import { ChunithmVersions } from "./chunithm"
import { IdacVersions } from "./idac"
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

export const PERMISSION_GAMES: Record<PermissionGameKey, PermissionGameConfig> = {
	chunithm: {
		key: "chunithm",
		label: "CHUNITHM",
		shortLabel: "CHUNI",
		versions: ChunithmVersions,
		romHint: "e.g. 259 for 2.59, 260 for 2.60"
	},
	ongeki: {
		key: "ongeki",
		label: "O.N.G.E.K.I.",
		shortLabel: "ONGEKI",
		versions: OngekiVersions,
		romHint: "e.g. 145 for 1.45"
	},
	maimaidx: {
		key: "maimaidx",
		label: "maimai DX",
		shortLabel: "maimai",
		versions: MaimaiDxVersions,
		romHint: "e.g. 150 for 1.50"
	},
	idac: {
		key: "idac",
		label: "Initial D THE ARCADE",
		shortLabel: "IDAC",
		versions: IdacVersions,
		romHint: "e.g. 341 for 3.41"
	},
	popn: {
		key: "popn",
		label: "pop'n music",
		shortLabel: "pop'n",
		versions: {}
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
