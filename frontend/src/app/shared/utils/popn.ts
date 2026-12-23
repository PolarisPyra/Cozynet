export const POPN_DIFFICULTIES: Record<number, string> = {
	0: "Easy",
	1: "Normal",
	2: "Hyper",
	3: "EX"
}

export const getDifficultyFromPopnChart = (chartId: number): string => POPN_DIFFICULTIES[chartId] ?? `Chart ${chartId}`

export const popnBadgeColors = (chartId?: number): string => {
	switch (chartId) {
		case 0:
			return "bg-emerald-500/16 text-emerald-700 dark:bg-emerald-400/18 dark:text-emerald-300"
		case 1:
			return "bg-sky-500/16 text-sky-700 dark:bg-sky-400/18 dark:text-sky-300"
		case 2:
			return "bg-amber-500/16 text-amber-700 dark:bg-amber-400/18 dark:text-amber-300"
		case 3:
			return "bg-rose-500/16 text-rose-700 dark:bg-rose-400/18 dark:text-rose-300"
		default:
			return "bg-surface-container-high text-on-surface-variant"
	}
}

export const formatPopnDate = (date: string | null | undefined): string => {
	if (!date) return "—"
	const parsed = new Date(date)
	return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleString()
}
