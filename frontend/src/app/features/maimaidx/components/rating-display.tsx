import { useMaimaiDxVersion } from "@/app/features/maimaidx/hooks"

interface MaimaiRatingDisplayProps {
	playerRating: number | null
	highestRating: number | null
}

export function MaimaiRatingDisplay({ playerRating, highestRating }: MaimaiRatingDisplayProps) {
	const version = useMaimaiDxVersion()

	return (
		<div className="flex flex-wrap items-center gap-3">
			<div className="bg-surface-container-lowest flex items-center gap-2 rounded-[16px] px-3.5 py-2">
				<span className="text-on-surface-variant text-xs font-medium">Player Rating</span>
				{playerRating !== null && playerRating !== undefined && version ? (
					<span className="font-display text-on-surface text-sm font-bold tabular-nums">{playerRating}</span>
				) : (
					<span className="text-on-surface-variant text-xs font-medium">Loading...</span>
				)}
			</div>
			<div className="bg-surface-container-lowest flex items-center gap-2 rounded-[16px] px-3.5 py-2">
				<span className="text-on-surface-variant text-xs font-medium">Highest Rating</span>
				{highestRating !== null && highestRating !== undefined && version ? (
					<span className="font-display text-on-surface text-sm font-bold tabular-nums">{highestRating}</span>
				) : (
					<span className="text-on-surface-variant text-xs font-medium">Loading...</span>
				)}
			</div>
		</div>
	)
}
