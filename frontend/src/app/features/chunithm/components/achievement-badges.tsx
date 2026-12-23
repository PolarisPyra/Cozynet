import { CDN } from "@/app/shared/utils/constants"

interface ChunithmAchievementBadgesProps {
	isFullCombo: number
	isAllJustice: number
	score: number
	isClear: number
	fullChainKind: number
	skillId?: number
}

const clearBadges: Record<number, string> = {
	103003: "hard",
	103005: "brave",
	103006: "absolute",
	103007: "catastrophy"
}

export const ChunithmAchievementBadges = function ({
	isFullCombo,
	isAllJustice,
	score,
	isClear,
	fullChainKind,
	skillId
}: ChunithmAchievementBadgesProps) {
	const clearBadge = (skillId && clearBadges[skillId]) || "clear"
	const hasClear = isClear === 1
	const hasCombo = score === 1010000 || isAllJustice === 1 || isFullCombo === 1
	const hasChain = fullChainKind === 1 || fullChainKind === 2

	if (!hasClear && !hasCombo && !hasChain) {
		return <span className="text-on-surface-variant/65 text-xs font-medium">Failed</span>
	}

	return (
		<div className="flex min-w-0 flex-nowrap items-center gap-1.5">
			{hasClear && (
				<img
					src={`${CDN}/chunithm/badges/filled/${clearBadge}.webp`}
					alt={`${clearBadge.charAt(0).toUpperCase() + clearBadge.slice(1)} Badge`}
					className="h-auto max-h-5 w-auto max-w-[92px] min-w-0 object-contain"
				/>
			)}

			{score === 1010000 ? (
				<img
					src={`${CDN}/chunithm/badges/filled/alljusticecritical.webp`}
					alt="AJC Badge"
					className="h-auto max-h-5 w-auto max-w-[92px] min-w-0 object-contain"
				/>
			) : isAllJustice === 1 ? (
				<img
					src={`${CDN}/chunithm/badges/filled/alljustice.webp`}
					alt="AJ Badge"
					className="h-auto max-h-5 w-auto max-w-[92px] min-w-0 object-contain"
				/>
			) : isFullCombo === 1 ? (
				<img
					src={`${CDN}/chunithm/badges/filled/fullcombo.webp`}
					alt="FC Badge"
					className="h-auto max-h-5 w-auto max-w-[92px] min-w-0 object-contain"
				/>
			) : null}

			{fullChainKind === 2 ? (
				<img
					src={`${CDN}/chunithm/badges/filled/fullchain_rainbow.webp`}
					alt="Full Chain Rainbow"
					className="h-auto max-h-5 w-auto max-w-[50px] min-w-0 object-contain"
				/>
			) : fullChainKind === 1 ? (
				<img
					src={`${CDN}/chunithm/badges/filled/fullchain.webp`}
					alt="Full Chain"
					className="h-auto max-h-5 w-auto max-w-[50px] min-w-0 object-contain"
				/>
			) : null}
		</div>
	)
}

export default ChunithmAchievementBadges
