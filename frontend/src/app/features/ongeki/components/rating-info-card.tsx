import { useMemo } from "react"

import { OngekiAchievementBadges } from "@/app/features/ongeki/components/achievement-badges"
import { CardImage } from "@/app/shared/components/common/card-image"
import { OngekiRating } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"
import {
	calculateOngekiGekForceRating,
	calculateOngekiPlatinumRating,
	calculateOngekiRating,
	formatOngekiScorePlaylogDate,
	ongekiBadgeColors
} from "@/app/shared/utils/ongeki"

import { OngekiRatingColors } from "./rating-colors"

const ONGEKI_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	10: "LUN"
}

interface PlatinumStarsProps {
	count: number
}

const PlatinumStars = ({ count }: PlatinumStarsProps) => {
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

export type OngekiRatingInfoCardProps = {
	score: OngekiRating
	levelColorBadge?: (chartId?: number | undefined) => string
	className?: string
	isRecommend?: boolean
	ongekiVersion?: number
	activeTab?: string
}

export function OngekiRatingInfoCard(props: OngekiRatingInfoCardProps) {
	const { score, levelColorBadge, className = "", isRecommend = false, ongekiVersion, activeTab } = props
	const rating = score

	const isRefresh = (ongekiVersion ?? 8) >= 8
	const isPScoreMode = activeTab === "pscore"
	const diffCode = rating.chartId != null ? ONGEKI_SHORT_DIFF[rating.chartId] : undefined

	const calculatedRating = useMemo<number | null>(() => {
		if (rating.techScoreMax != null && rating.level != null) {
			return isRefresh
				? calculateOngekiGekForceRating(
						rating.level,
						rating.techScoreMax,
						rating.isFullCombo ?? 0,
						rating.isAllBreake ?? 0,
						rating.isFullBell ?? 0
					) / 1000
				: calculateOngekiRating(rating.level, rating.techScoreMax) / 100
		}

		return null
	}, [rating.techScoreMax, rating.level, rating.isFullCombo, rating.isAllBreake, rating.isFullBell, isRefresh])

	const calculatedPlatinumRating = useMemo<number | null>(() => {
		if (rating.level != null && rating.platinumScoreStar != null) {
			return calculateOngekiPlatinumRating(rating.level, rating.platinumScoreStar) / 1000
		}

		return null
	}, [rating.level, rating.platinumScoreStar])

	const playTimestamp = !isRecommend && rating.userPlayDate
		? (() => {
				const { date, time } = formatOngekiScorePlaylogDate(rating.userPlayDate)
				return `${date} · ${time}`
			})()
		: null

	const statusBadges = [
		...(!isRecommend && rating.isTechNewRecord === 1 ? [{ key: "new-score-record", label: "New Score" }] : []),
		...(!isRecommend && rating.isBattleNewRecord === 1 ? [{ key: "new-battle-record", label: "New Battle" }] : [])
	]

	const formatLevel = (level?: number | null) => {
		if (level == null) return "?"
		return Number.isFinite(level) ? level.toFixed(1) : "?"
	}

	return (
		<div
			className={cn(
				"bg-surface-container-low flex h-full w-full flex-col gap-3.5 rounded-[20px] p-4",
				className
			)}
		>
			<div className="flex h-20 items-center gap-3.5">
				<CardImage
					width={80}
					height={80}
					src={`${ASSETS.ongeki}/jacket/${rating.jacketPath ?? ""}`}
					className="size-20 shrink-0 rounded-[14px] object-cover"
					alt={rating.title ?? ""}
				/>

				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<h3
						title={rating.title ?? undefined}
						className="font-display text-on-surface truncate text-[15px] leading-5 font-semibold tracking-[-0.01em]"
					>
						{rating.title ?? ""}
					</h3>

					<div className="flex min-w-0 items-center gap-2">
						<span
							className={cn(
								"inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] leading-none font-bold tabular-nums",
								levelColorBadge ? levelColorBadge(rating.chartId ?? undefined) : ongekiBadgeColors(rating.chartId ?? 0)
							)}
						>
							{diffCode && <span className="opacity-80">{diffCode}</span>}
							{formatLevel(rating.level)}
						</span>
					</div>

					{!isRecommend && (
						<div className="flex h-6 items-center justify-between gap-3">
							<OngekiAchievementBadges
								isFullCombo={rating.isFullCombo ?? 0}
								isAllBreak={rating.isAllBreake ?? 0}
								isFullBell={rating.isFullBell ?? 0}
								techScore={rating.techScoreMax ?? 0}
							/>

							<PlatinumStars count={rating.platinumScoreStar ?? 0} />
						</div>
					)}
				</div>
			</div>

			<div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
				{isPScoreMode ? (
					<>
						<div className="min-w-0">
							<div className="text-on-surface-variant mb-1.5 text-[11px] leading-none font-medium">P-Score</div>
							<div className="font-display text-on-surface truncate text-[20px] leading-none font-bold tracking-tight tabular-nums">
								{rating.platinumScoreMax != null ? (
									rating.noteCount != null ? (
										`${rating.platinumScoreMax.toLocaleString()} / ${(rating.noteCount * 2).toLocaleString()}`
									) : (
										rating.platinumScoreMax.toLocaleString()
									)
								) : (
									"-"
								)}
							</div>
						</div>

						<div className="text-right">
							<div className="text-on-surface-variant mb-1.5 text-[11px] leading-none font-medium">P-Rating</div>
							<div className="font-display text-on-surface text-[20px] leading-none font-bold tracking-tight tabular-nums">
								{calculatedPlatinumRating !== null ? calculatedPlatinumRating.toFixed(3) : "-"}
							</div>
						</div>
					</>
				) : (
					<>
						<div className="min-w-0">
							<div className="mb-1.5 flex items-center gap-2">
								<span className="text-on-surface-variant text-[11px] leading-none font-medium">Tech Score</span>
								{statusBadges.map(badge => (
									<span key={badge.key} className="text-primary text-[11px] leading-none font-semibold">
										{badge.label}
									</span>
								))}
							</div>
							<div className="flex items-baseline gap-2">
								{!isRecommend && rating.techScoreMax != null ? (
									rating.techScoreMax >= 1010000 ? (
										<>
											<span className="font-display text-on-surface text-[22px] leading-none font-bold tracking-tight tabular-nums">
												1,010,000
											</span>
											<span className="text-on-surface-variant text-xs leading-none font-semibold tabular-nums">
												+{(rating.techScoreMax - 1010000).toLocaleString()}
											</span>
										</>
									) : (
										<span className="font-display text-on-surface text-[22px] leading-none font-bold tracking-tight tabular-nums">
											{rating.techScoreMax.toLocaleString()}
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
									<OngekiRatingColors rating={calculatedRating} version={0} decimals={isRefresh ? 3 : 2} />
								) : (
									<span className="text-on-surface-variant">-</span>
								)}
							</div>
						</div>
					</>
				)}
			</div>

			{playTimestamp && (
				<div className="text-on-surface-variant mt-auto flex h-6 items-center text-xs leading-none tabular-nums">
					{playTimestamp}
				</div>
			)}
		</div>
	)
}

export default OngekiRatingInfoCard
