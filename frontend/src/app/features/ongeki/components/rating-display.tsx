import { useOngekiVersion } from "@/app/features/ongeki/hooks"

import { OngekiRatingColors } from "./rating-colors"

interface OngekiRatingDisplayProps {
	playerRating: number
	highestRating: number
	ratingDecimals: number
}

export function OngekiRatingDisplay({ playerRating, highestRating, ratingDecimals }: OngekiRatingDisplayProps) {
	const version = useOngekiVersion()

	return (
		<div className="flex flex-wrap items-center gap-3">
			<div className="bg-surface-container-lowest flex items-center gap-2 rounded-[16px] px-3.5 py-2">
				<span className="text-on-surface-variant text-xs font-medium">Player Rating</span>
				{playerRating > 0 && version ? (
					<span className="font-display text-sm font-bold tabular-nums">
						<OngekiRatingColors rating={playerRating} version={version} decimals={ratingDecimals} />
					</span>
				) : (
					<span className="text-on-surface-variant text-xs font-medium">Loading...</span>
				)}
			</div>
			<div className="bg-surface-container-lowest flex items-center gap-2 rounded-[16px] px-3.5 py-2">
				<span className="text-on-surface-variant text-xs font-medium">Highest Rating</span>
				{highestRating > 0 && version ? (
					<span className="font-display text-sm font-bold tabular-nums">
						<OngekiRatingColors rating={highestRating} version={version} decimals={ratingDecimals} />
					</span>
				) : (
					<span className="text-on-surface-variant text-xs font-medium">Loading...</span>
				)}
			</div>
		</div>
	)
}
