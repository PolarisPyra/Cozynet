import { useChunithmVersion } from "@/app/features/chunithm/hooks"
import { cn } from "@/app/shared/utils"
import { convertChunithmRating } from "@/app/shared/utils/profile-rating-utils"

import { ChunithmRatingColors } from "./rating-colors"

export const LeaderboardCard = function ({ score }: { score: LeaderboardPlayer }) {
	const version = useChunithmVersion()
	const ratingValue = convertChunithmRating(score.playerRating) ?? 0

	return (
		<div className="bg-surface-container-low flex items-center justify-between gap-4 rounded-[24px] p-4">
			<div className="flex min-w-0 items-center gap-3.5">
				<span
					className={cn(
						"font-display flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums",
						score.rank === 1
							? "bg-primary-container text-on-primary-container"
							: score.rank <= 3
								? "bg-secondary-container text-on-secondary-container"
								: "bg-surface-container-high text-on-surface-variant"
					)}
				>
					#{score.rank}
				</span>
				<div className="min-w-0">
					<div className="font-display text-on-surface truncate text-sm font-semibold">{score.userName}</div>
					<div className="mt-1 flex items-center gap-2">
						<span className="text-on-surface-variant text-xs">Rating</span>
						{ratingValue > 0 && version ? (
							<ChunithmRatingColors rating={ratingValue} version={version} />
						) : (
							<span className="text-on-surface text-sm font-medium tabular-nums">-</span>
						)}
					</div>
				</div>
			</div>
		</div>
	)
}

export default LeaderboardCard

interface LeaderboardPlayer {
	userName: string
	playerRating: number
	rank: number
}
