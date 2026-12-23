import { memo } from "react"

import { StarIcon } from "@phosphor-icons/react"

import { ChunithmAchievementBadges } from "@/app/features/chunithm/components/achievement-badges"
import { CardImage } from "@/app/shared/components/common/card-image"
import { ScoreCardLeaderboardPreview } from "@/app/shared/components/common/score-card-leaderboard-preview"
import { Leaderboard } from "@/app/shared/components/leaderboard"
import { ChunithmPlaylog } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { calculateChunithmRating, chunithmBadgeColors, getChunithmGrade } from "@/app/shared/utils/chunithm"
import { CDN } from "@/app/shared/utils/constants"
import { formatLevel } from "@/app/shared/utils/format-level"

import { useChunithmScoreCard } from "../hooks/use-chunithm-score-card"
import { ChunithmRatingColors } from "./rating-colors"

const CHUNITHM_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	4: "ULT",
	5: "WE"
}

export type ChunithmScoreInfoCardProps = {
	score: ChunithmPlaylog
	levelColorBadge?: (chartId?: number | undefined) => string
	className?: string
	version?: number
	currentUserId?: number
}

export const ChunithmScoreInfoCard = memo(function ChunithmScoreInfoCard({
	score,
	levelColorBadge,
	className = "",
	version,
	currentUserId
}: ChunithmScoreInfoCardProps) {
	const {
		isDialogOpen,
		setIsDialogOpen,
		scoreVersionId,
		ratingValue,
		isWorldsEnd,
		starCount,
		leaderboardData,
		isLoadingLeaderboard,
		isLoadingPreviewLeaderboard,
		topFourEntries,
		playTimestamp
	} = useChunithmScoreCard({ score })

	const diffCode = score.chartId != null ? CHUNITHM_SHORT_DIFF[score.chartId] : undefined

	return (
		<div
			className={cn(
				"bg-surface-container-low flex h-full w-full flex-col gap-3.5 rounded-[20px] p-4",
				className
			)}
		>
			{/* Band 1: Header (fixed 56px height across all cards) */}
			<div className="flex h-14 items-center gap-3">
				<CardImage
					src={`${CDN}/chunithm/jacket/${score.jacketPath}`}
					alt={score.title ?? ""}
					width={56}
					height={56}
					className="size-14 shrink-0 rounded-[12px] object-cover"
				/>

				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<h3
						title={score.title ?? undefined}
						className="font-display text-on-surface truncate text-[15px] leading-5 font-semibold tracking-[-0.01em]"
					>
						{score.title}
					</h3>

					<div className="flex min-w-0 items-center gap-2">
						<span
							className={cn(
								"inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] leading-none font-bold tabular-nums",
								levelColorBadge ? levelColorBadge(score.chartId ?? undefined) : chunithmBadgeColors(score.chartId ?? 0)
							)}
						>
							{diffCode && !isWorldsEnd && <span className="opacity-80">{diffCode}</span>}
							{score.level == null || !Number.isFinite(score.level) ? (
								"?"
							) : isWorldsEnd ? (
								<span className="flex items-center gap-0.5">
									{Array.from({ length: starCount }, (_, i) => (
										<StarIcon weight="fill" key={i} className="size-3" />
									))}
								</span>
							) : (
								formatLevel(score.level)
							)}
						</span>
					</div>
				</div>
			</div>

			{/* Band 2: Score & Rating (shared label row + shared number baseline) */}
			<div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
				<div className="min-w-0">
					<div className="mb-1.5 flex items-center gap-2">
						<span className="text-on-surface-variant text-[11px] leading-none font-medium">Score</span>
						{score.isNewRecord === 1 && (
							<span className="text-primary text-[11px] leading-none font-semibold">New Record</span>
						)}
					</div>
					<div className="flex items-baseline gap-2">
						<span className="font-display text-on-surface text-[22px] leading-none font-bold tracking-tight tabular-nums">
							{score.score?.toLocaleString() ?? "-"}
						</span>
						<span className="text-on-surface-variant text-xs leading-none font-bold">
							{getChunithmGrade(score.score ?? 0)}
						</span>
					</div>
				</div>

				<div className="text-right">
					<div className="text-on-surface-variant mb-1.5 text-[11px] leading-none font-medium">Rating</div>
					<div className="font-display text-[22px] leading-none font-bold tracking-tight tabular-nums">
						{ratingValue > 0 ? (
							version || scoreVersionId ? (
								<ChunithmRatingColors rating={ratingValue} version={version || scoreVersionId} />
							) : (
								<span className="text-on-surface">{ratingValue.toFixed(2)}</span>
							)
						) : (
							<span className="text-on-surface-variant">-</span>
						)}
					</div>
				</div>
			</div>

			{/* Band 3: Status row (fixed 24px height, left badges, right skill) */}
			<div className="flex h-6 items-center justify-between gap-3">
				<div className="flex shrink-0 items-center">
					<ChunithmAchievementBadges
						isFullCombo={score.isFullCombo ?? 0}
						isAllJustice={score.isAllJustice ?? 0}
						isClear={score.isClear ?? 0}
						fullChainKind={score.fullChainKind ?? 0}
						score={score.score ?? 0}
						skillId={score.skillId ?? 0}
					/>
				</div>

				{score.skillName && (
					<span
						title={score.skillName}
						className="text-on-surface-variant min-w-0 truncate text-right text-[11px] leading-none"
					>
						{score.skillName}
					</span>
				)}
			</div>

			{/* Band 4: Footer (fixed 28px height, left timestamp, right ranks) */}
			<div className="mt-auto flex h-7 items-center justify-between gap-2 pt-0.5">
				<span className="text-on-surface-variant min-w-0 truncate text-xs leading-none tabular-nums">
					{playTimestamp ?? ""}
				</span>

				<ScoreCardLeaderboardPreview
					topFourEntries={topFourEntries}
					isLoading={isLoadingPreviewLeaderboard}
					onViewAll={() => setIsDialogOpen(true)}
				/>
			</div>

			{isDialogOpen && (
				<Leaderboard
					open={isDialogOpen}
					onOpenChange={setIsDialogOpen}
					title="Song Leaderboard"
					description={score.title}
					isLoading={isLoadingLeaderboard}
					chartLevel={leaderboardData?.chart?.level}
					chartBadgeClassName={chunithmBadgeColors(score.chartId ?? 0)}
					totalScores={leaderboardData?.total ?? 0}
					entries={leaderboardData?.leaderboard ?? []}
					currentUserId={currentUserId ?? 0}
					renderRating={entry => {
						const level = leaderboardData?.chart?.level ?? 0
						if (level === 0 || !version) return null

						const entryRating = calculateChunithmRating(level, entry.score) / 100
						return <ChunithmRatingColors rating={entryRating} version={version} />
					}}
				/>
			)}
		</div>
	)
})

export default ChunithmScoreInfoCard
