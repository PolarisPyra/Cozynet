import { useInterfacePictures } from "@/app/features/chunithm/hooks/use-interface-pictures"
import { cn } from "@/app/shared/utils"

interface ChunithmAchievementBadgesProps {
	isFullCombo: number
	isAllJustice: number
	score: number
	isClear: number
	fullChainKind: number
	skillId?: number
}

const Badge = ({ name, alt, wide }: { name: string; alt: string; wide?: boolean }) => {
	const src = useInterfacePictures()("badges", name)
	if (!src) return null

	return (
		<img
			src={src}
			alt={alt}
			className={cn("h-auto max-h-5 w-auto min-w-0 object-contain", wide ? "max-w-[92px]" : "max-w-[50px]")}
		/>
	)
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
				<Badge name={clearBadge} alt={`${clearBadge.charAt(0).toUpperCase() + clearBadge.slice(1)} Badge`} wide />
			)}

			{score === 1010000 ? (
				<Badge name="alljusticecritical" alt="AJC Badge" wide />
			) : isAllJustice === 1 ? (
				<Badge name="alljustice" alt="AJ Badge" wide />
			) : isFullCombo === 1 ? (
				<Badge name="fullcombo" alt="FC Badge" wide />
			) : null}

			{fullChainKind === 2 ? (
				<Badge name="fullchain_rainbow" alt="Full Chain Rainbow" />
			) : fullChainKind === 1 ? (
				<Badge name="fullchain" alt="Full Chain" />
			) : null}
		</div>
	)
}

export default ChunithmAchievementBadges
