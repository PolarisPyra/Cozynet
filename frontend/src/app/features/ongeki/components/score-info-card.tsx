import { OngekiAchievementBadges } from "@/app/features/ongeki/components/achievement-badges"
import { CardImage } from "@/app/shared/components/common/card-image"
import { ScoreCardLeaderboardPreview } from "@/app/shared/components/common/score-card-leaderboard-preview"
import { Leaderboard } from "@/app/shared/components/leaderboard"
import { OngekiPlaylog } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"
import { formatLevel } from "@/app/shared/utils/format-level"
import { calculateOngekiGekForceRating, calculateOngekiRating, ongekiBadgeColors } from "@/app/shared/utils/ongeki"

import { useOngekiScoreCard } from "../hooks/use-ongeki-score-card"
import { OngekiRatingColors } from "./rating-colors"

const ONGEKI_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	10: "LUN"
}

const PlatinumStars = ({ count }: { count: number }) => {
	const safeCount = Math.max(0, Math.min(5, count || 0))
	const starUrl = (filled: boolean) => `${ASSETS.ongeki}/badges/${filled ? "filled" : "base"}/pstar.webp`

	return (
		<div className="flex shrink-0 items-center gap-0.5">
			{Array.from({ length: 5 }, (_, i) => {
				const filled = i < safeCount

				return (
					<img
						key={i}
						aria-hidden
						className="inline-block size-3.5 object-contain"
						src={starUrl(filled)}
						alt={filled ? "Filled Star" : "Empty Star"}
					/>
				)
			})}
		</div>
	)
}

export type OngekiScoreInfoCardProps = {
	score: OngekiPlaylog
	levelColorBadge?: (chartId?: number | undefined) => string
	className?: string
	ongekiVersion: number
}

export function OngekiScoreInfoCard({
	score,
	levelColorBadge,
	className = "",
	ongekiVersion
}: OngekiScoreInfoCardProps) {
	const {
		isDialogOpen,
		setIsDialogOpen,
		currentUser,
		calculatedRating,
		isRefresh,
		leaderboardData,
		isLoadingLeaderboard,
		isLoadingPreviewLeaderboard,
		topFourEntries,
		playTimestamp,
		metaBadges
	} = useOngekiScoreCard({ score, ongekiVersion })

	const diffCode = score.chartId != null ? ONGEKI_SHORT_DIFF[score.chartId] : undefined

	return (
		<div
			className={cn(
				"bg-surface-container-low flex h-full w-full flex-col gap-3.5 rounded-[20px] p-4",
				className
			)}
		>
			{/* Band 1: Header with status badges */}
			<div className="flex h-20 items-center gap-3.5">
				<CardImage
					src={`${ASSETS.ongeki}/jacket/${score.jacketPath}`}
					alt={score.title ?? ""}
					width={80}
					height={80}
					className="size-20 shrink-0 rounded-[14px] object-cover"
				/>

				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<h3
						title={score.title ?? undefined}
						className="font-display text-on-surface truncate text-[15px] leading-5 font-semibold tracking-[-0.01em]"
					>
						{score.title ?? ""}
					</h3>

					<div className="flex min-w-0 items-center gap-2">
						<span
							className={cn(
								"inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] leading-none font-bold tabular-nums",
								levelColorBadge ? levelColorBadge(score.chartId ?? undefined) : ongekiBadgeColors(score.chartId ?? 0)
							)}
						>
							{diffCode && <span className="opacity-80">{diffCode}</span>}
							{formatLevel(score.level)}
						</span>
					</div>

					<div className="flex h-6 items-center justify-between gap-3">
						<OngekiAchievementBadges
							isFullCombo={score.isFullCombo ?? 0}
							isAllBreak={score.isAllBreak ?? 0}
							isFullBell={score.isFullBell ?? 0}
							techScore={score.techScore ?? 0}
						/>

						<PlatinumStars count={score.platinumScoreStar ?? 0} />
					</div>
				</div>
			</div>

			{/* Band 2: Tech Score & Rating */}
			<div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
				<div className="min-w-0">
					<div className="mb-1.5 flex items-center gap-2">
						<span className="text-on-surface-variant text-[11px] leading-none font-medium">Tech Score</span>
						{metaBadges.map(badge => (
							<span key={badge.key} className="text-primary text-[11px] leading-none font-semibold">
								{badge.label}
							</span>
						))}
					</div>
					<div className="flex items-baseline gap-2">
						{score.techScore != null ? (
							score.techScore >= 1010000 ? (
								<>
									<span className="font-display text-on-surface text-[22px] leading-none font-bold tracking-tight tabular-nums">
										1,010,000
									</span>
									<span className="text-on-surface-variant text-xs leading-none font-semibold tabular-nums">
										+{(score.techScore - 1010000).toLocaleString()}
									</span>
								</>
							) : (
								<span className="font-display text-on-surface text-[22px] leading-none font-bold tracking-tight tabular-nums">
									{score.techScore.toLocaleString()}
								</span>
							)
						) : (
							<span className="font-display text-on-surface-variant text-[22px] leading-none font-bold">-</span>
						)}
					</div>
				</div>

				<div className="text-right">
					<div className="text-on-surface-variant mb-1.5 text-[11px] leading-none font-medium">Rating</div>
					<div className="font-display text-[22px] leading-none font-bold tracking-tight tabular-nums">
						{calculatedRating !== null ? (
							<OngekiRatingColors rating={calculatedRating} version={ongekiVersion} decimals={isRefresh ? 3 : 2} />
						) : (
							<span className="text-on-surface-variant">-</span>
						)}
					</div>
				</div>
			</div>

			{/* Band 3: Footer */}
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

			<Leaderboard
				open={isDialogOpen}
				onOpenChange={setIsDialogOpen}
				title="Song Leaderboard"
				description={score.title}
				isLoading={isLoadingLeaderboard}
				chartLevel={leaderboardData?.chart?.level}
				chartBadgeClassName={ongekiBadgeColors(score.chartId ?? 0)}
				totalScores={leaderboardData?.total ?? 0}
				entries={leaderboardData?.leaderboard ?? []}
				currentUserId={currentUser.userId}
				renderRating={entry => {
					const level = leaderboardData?.chart?.level ?? 0
					if (level === 0) return null

					const isRefreshEntry = ongekiVersion >= 8
					const entryRating = isRefreshEntry
						? calculateOngekiGekForceRating(
								level,
								entry.score,
								entry.isFullCombo ?? 0,
								entry.isAllBreak ?? 0,
								entry.isFullBell ?? 0
							) / 1000
						: calculateOngekiRating(level, entry.score) / 100

					return <OngekiRatingColors rating={entryRating} version={ongekiVersion} decimals={isRefreshEntry ? 3 : 2} />
				}}
			/>
		</div>
	)
}
