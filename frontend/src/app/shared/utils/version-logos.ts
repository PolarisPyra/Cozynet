import { ASSETS } from "@/app/shared/utils/constants"

const ONGEKI_LOGOS: Record<number, string> = {
	[0]: `${ASSETS.ongeki}/logos/0.webp`, // O.N.G.E.K.I.
	[1]: `${ASSETS.ongeki}/logos/1.webp`, // O.N.G.E.K.I. PLUS
	[2]: `${ASSETS.ongeki}/logos/2.webp`, // SUMMER
	[3]: `${ASSETS.ongeki}/logos/3.webp`, // SUMMER PLUS
	[4]: `${ASSETS.ongeki}/logos/4.webp`, // R.E.D.
	[5]: `${ASSETS.ongeki}/logos/5.webp`, // R.E.D. PLUS
	[6]: `${ASSETS.ongeki}/logos/6.webp`, // bright
	[7]: `${ASSETS.ongeki}/logos/7.webp`, // bright MEMORY
	[8]: `${ASSETS.ongeki}/logos/8.webp` // Re:Refresh
}

export const getOngekiLogo = {
	getLogo(version?: number | null): string | null {
		if (version === null || version === undefined) return null
		return ONGEKI_LOGOS[version] ?? null
	}
}
