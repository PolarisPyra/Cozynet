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

export interface PermissionGameConfig {
	key: PermissionGameKey
	label: string
	shortLabel: string
	versions: Record<number, string>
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

export const PERMISSION_GAMES: Record<PermissionGameKey, PermissionGameConfig> = {
	chunithm: {
		key: "chunithm",
		label: "CHUNITHM",
		shortLabel: "CHUNI",
		versions: ChunithmVersions,
		romOptions: [
			{ value: 259, label: "MATE PLUS (ROM <= 259)" },
			{ value: 254, label: "MATE (ROM <= 254)" },
			{ value: 249, label: "X-VERSE-X (ROM <= 249)" },
			{ value: 244, label: "X-VERSE (ROM <= 244)" },
			{ value: 239, label: "VERSE (ROM <= 239)" },
			{ value: 229, label: "LUMINOUS PLUS (ROM <= 229)" },
			{ value: 224, label: "LUMINOUS (ROM <= 224)" },
			{ value: 219, label: "SUN PLUS (ROM <= 219)" },
			{ value: 214, label: "SUN (ROM <= 214)" },
			{ value: 209, label: "NEW PLUS (ROM <= 209)" },
			{ value: 204, label: "NEW (ROM <= 204)" },
			{ value: 199, label: "PARADISE / LOST (ROM <= 199)" },
			{ value: 149, label: "CRYSTAL PLUS (ROM <= 149)" },
			{ value: 144, label: "CRYSTAL (ROM <= 144)" },
			{ value: 139, label: "AMAZON PLUS (ROM <= 139)" },
			{ value: 134, label: "AMAZON (ROM <= 134)" },
			{ value: 129, label: "STAR PLUS (ROM <= 129)" },
			{ value: 124, label: "STAR (ROM <= 124)" },
			{ value: 119, label: "AIR PLUS (ROM <= 119)" },
			{ value: 114, label: "AIR (ROM <= 114)" },
			{ value: 109, label: "CHUNITHM PLUS (ROM <= 109)" },
			{ value: 104, label: "CHUNITHM (ROM <= 104)" }
		],
		romHint: "e.g. 254 for MATE (n-1), 259 for MATE PLUS (n-0)"
	},
	ongeki: {
		key: "ongeki",
		label: "O.N.G.E.K.I.",
		shortLabel: "ONGEKI",
		versions: OngekiVersions,
		romOptions: [
			{ value: 169, label: "Re:Fresh Act.2 (ROM <= 169)" },
			{ value: 159, label: "Re:Fresh (ROM <= 159)" },
			{ value: 149, label: "bright MEMORY (ROM <= 149)" },
			{ value: 134, label: "bright (ROM <= 134)" },
			{ value: 129, label: "R.E.D. PLUS (ROM <= 129)" },
			{ value: 124, label: "R.E.D. (ROM <= 124)" },
			{ value: 119, label: "SUMMER PLUS (ROM <= 119)" },
			{ value: 114, label: "SUMMER (ROM <= 114)" },
			{ value: 109, label: "O.N.G.E.K.I. PLUS (ROM <= 109)" },
			{ value: 104, label: "O.N.G.E.K.I. (ROM <= 104)" }
		],
		romHint: "e.g. 159 for Re:Fresh (n-1), 169 for Re:Fresh Act.2 (n-0)"
	},
	maimaidx: {
		key: "maimaidx",
		label: "maimai DX",
		shortLabel: "maimai",
		versions: MaimaiDxVersions,
		romOptions: [
			{ value: 164, label: "maimai DX CIRCLE (ROM <= 164)" },
			{ value: 159, label: "maimai DX PRiSM PLUS (ROM <= 159)" },
			{ value: 154, label: "maimai DX PRiSM (ROM <= 154)" },
			{ value: 149, label: "maimai DX BUDDiES PLUS (ROM <= 149)" },
			{ value: 144, label: "maimai DX BUDDiES (ROM <= 144)" },
			{ value: 139, label: "maimai DX FESTiVAL PLUS (ROM <= 139)" },
			{ value: 134, label: "maimai DX FESTiVAL (ROM <= 134)" },
			{ value: 129, label: "maimai DX UNiVERSE PLUS (ROM <= 129)" },
			{ value: 124, label: "maimai DX UNiVERSE (ROM <= 124)" },
			{ value: 119, label: "maimai DX Splash PLUS (ROM <= 119)" },
			{ value: 116, label: "maimai DX Splash (ROM <= 116)" },
			{ value: 113, label: "maimai DX PLUS (ROM <= 113)" },
			{ value: 109, label: "maimai DX (ROM <= 109)" }
		],
		romHint: "e.g. 159 for PRiSM PLUS (n-1), 164 for CIRCLE (n-0)"
	},
	idac: {
		key: "idac",
		label: "Initial D THE ARCADE",
		shortLabel: "IDAC",
		versions: IdacVersions,
		romOptions: [
			{ value: 341, label: "Season 6 / 3.41 (ROM <= 341)" },
			{ value: 340, label: "Season 6 / 3.40 (ROM <= 340)" },
			{ value: 199, label: "Season 2 (ROM <= 199)" },
			{ value: 170, label: "Season 2 / 1.70 (ROM <= 170)" },
			{ value: 139, label: "Season 1 (ROM <= 139)" }
		],
		romHint: "e.g. 340 for 3.40 (n-1), 341 for Season 6 3.41 (n-0)"
	},
	popn: {
		key: "popn",
		label: "pop'n music",
		shortLabel: "pop'n",
		versions: PopnVersions,
		romOptions: [
			{ value: 29, label: "High☆Cheers!! (v29)" },
			{ value: 28, label: "Jam&Fizz (v28)" },
			{ value: 27, label: "UniLab (v27)" },
			{ value: 26, label: "Kaimei Riddles (v26)" },
			{ value: 25, label: "peace (v25)" },
			{ value: 24, label: "Usaneko (v24)" }
		],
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
