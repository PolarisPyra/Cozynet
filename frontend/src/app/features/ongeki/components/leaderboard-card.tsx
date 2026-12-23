import { OngekiRatingColors } from "@/app/features/ongeki/components/rating-colors"
import { useOngekiVersion } from "@/app/features/ongeki/hooks"
import { cn } from "@/app/shared/utils"
import { convertOngekiScoreRating } from "@/app/shared/utils/profile-rating-utils"

interface LeaderboardPlayer {
	userName: string
	playerRating: number
	newPlayerRating: number | null
	rank: number
}

export const LeaderboardCard = function ({ score }: { score: LeaderboardPlayer }) {
	const version = useOngekiVersion()
	const isRefreshOrAbove = Number(version) >= 8
	const playerRatingToUse =
		isRefreshOrAbove && score.newPlayerRating !== null ? score.newPlayerRating : score.playerRating
	const { rating: ratingValue, decimals } = convertOngekiScoreRating(playerRatingToUse, isRefreshOrAbove)
	const displayRating = ratingValue ?? 0

	return (
		<div className="bg-surface-container-low flex items-center justify-between gap-4 rounded-[24px] p-4">
			<div className="flex min-w-0 items-center gap-3.5">
				<div
					className={cn(
						"font-display flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums",
						score.rank === 1
							? "bg-primary-container text-on-primary-container"
							: score.rank <= 3
								? "bg-secondary-container text-on-secondary-container"
								: "bg-surface-container-high text-on-surface-variant"
					)}
				>
					#{score.rank}
				</div>
				<div className="min-w-0">
					<div className="font-display text-on-surface truncate text-base font-semibold">{score.userName}</div>
					<div className="mt-0.5 flex items-center gap-2">
						<span className="text-on-surface-variant text-xs font-medium">Rating</span>
						{displayRating > 0 && version ? (
							<span className="font-display text-sm font-bold tabular-nums">
								<OngekiRatingColors rating={displayRating} version={version} decimals={decimals} />
							</span>
						) : (
							<span className="text-on-surface-variant text-sm font-medium">-</span>
						)}
					</div>
				</div>
			</div>
		</div>
	)
}

export default LeaderboardCard
