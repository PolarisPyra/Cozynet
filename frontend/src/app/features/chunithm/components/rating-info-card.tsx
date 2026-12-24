import { useMemo } from "react"

import { StarIcon } from "@phosphor-icons/react"

import { ChunithmAchievementBadges } from "@/app/features/chunithm/components/achievement-badges"
import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { useImageLoading } from "@/app/shared/hooks/use-image-loading"
import { ChunithmRating } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import {
	calculateChunithmRating,
	chunithmBadgeColors,
	getChunithmGrade,
	levelToStars
} from "@/app/shared/utils/chunithm"
import { ASSETS } from "@/app/shared/utils/constants"
import { formatJstDateTimeShort } from "@/app/shared/utils/datetime"

import { ChunithmRatingColors } from "./rating-colors"

const CHUNITHM_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	4: "ULT",
	5: "WE"
}

export const ChunithmRatingInfoCard = function ({
	score,
	levelColorBadge,
	className = "",
	isPotential = false
}: ChunithmRatingInfoCardProps) {
	const { imageLoaded, onImageLoad } = useImageLoading()
	const rating = score

	const calculatedRating = useMemo<number | null>(() => {
		if (rating.level != null && rating.score != null) {
			return calculateChunithmRating(rating.level, rating.score) / 100
		}
		return null
	}, [rating.level, rating.score])

	const diffCode = rating.chartId != null ? CHUNITHM_SHORT_DIFF[rating.chartId] : undefined
	const isWorldsEnd = rating.chartId === 5
	const starCount = levelToStars(rating.level)

	const formatLevel = function (level?: number | null, chartId?: number | null) {
		if (level == null) return "?"
		const lvl = chartId === 5 ? (level + 1) / 2 : level
		return Number.isFinite(lvl) ? lvl.toFixed(1) : "?"
	}

	const playTimestamp = !isPotential ? formatJstDateTimeShort(rating.userPlayDate) : null

	return (
		<div
			className={cn(
				"bg-surface-container-low flex h-full w-full flex-col gap-3.5 rounded-[20px] p-4",
				className
			)}
		>
			<div className="flex h-20 items-center gap-3.5">
				<div className="relative size-20 shrink-0">
					{!imageLoaded && <Skeleton className="absolute inset-0 rounded-[14px]" />}
					<img
						width={80}
						height={80}
						src={`${ASSETS.chunithm}/jacket/${rating.jacketPath}`}
						className="size-20 rounded-[14px] object-cover"
						alt={rating.title ?? ""}
						onLoad={onImageLoad}
						style={{ display: imageLoaded ? "block" : "none" }}
					/>
				</div>

				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<h3
						title={rating.title ?? undefined}
						className="font-display text-on-surface truncate text-[15px] leading-5 font-semibold tracking-[-0.01em]"
					>
						{rating.title}
					</h3>

					<div className="flex min-w-0 items-center gap-2">
						<span
							className={cn(
								"inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] leading-none font-bold tabular-nums",
								levelColorBadge ? levelColorBadge(rating.chartId ?? undefined) : chunithmBadgeColors(rating.chartId ?? 0)
							)}
						>
							{diffCode && !isWorldsEnd && <span className="opacity-80">{diffCode}</span>}
							{rating.level == null || !Number.isFinite(rating.level) ? (
								"?"
							) : isWorldsEnd ? (
								<span className="flex items-center gap-0.5">
									{Array.from({ length: starCount }, (_, i) => (
										<StarIcon weight="fill" key={i} className="size-3" />
									))}
								</span>
							) : (
								formatLevel(rating.level, rating.chartId)
							)}
						</span>
					</div>

					{!isPotential && (
						<div className="flex h-6 items-center justify-between gap-3">
							<ChunithmAchievementBadges
								isFullCombo={rating.isFullCombo ?? 0}
								isAllJustice={rating.isAllJustice ?? 0}
								score={rating.score ?? 0}
								isClear={rating.isClear ?? 0}
								fullChainKind={rating.fullChainKind ?? 0}
								skillId={rating.skillId}
							/>
						</div>
					)}
				</div>
			</div>

			{isPotential ? (
				<div>
					<div className="text-on-surface-variant mb-1.5 text-[11px] leading-none font-medium">Target Rating</div>
					<div className="font-display text-[22px] leading-none font-bold tracking-tight tabular-nums">
						{calculatedRating !== null ? (
							<ChunithmRatingColors rating={calculatedRating} version={rating.version} />
						) : (
							<span className="text-on-surface-variant">-</span>
						)}
					</div>
				</div>
			) : (
				<div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
					<div className="min-w-0">
						<div className="mb-1.5 flex items-center gap-2">
							<span className="text-on-surface-variant text-[11px] leading-none font-medium">Score</span>
							{rating.isNewRecord === 1 && (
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
							{calculatedRating !== null ? (
								<ChunithmRatingColors rating={calculatedRating} version={rating.version} />
							) : (
								<span className="text-on-surface-variant">-</span>
							)}
						</div>
					</div>
				</div>
			)}

			{playTimestamp && (
				<div className="text-on-surface-variant mt-auto flex h-6 items-center text-xs leading-none tabular-nums">
					{playTimestamp}
				</div>
			)}
		</div>
	)
}

export default ChunithmRatingInfoCard

export type ChunithmRatingInfoCardProps = {
	score: ChunithmRating
	levelColorBadge?: (chartId?: number | undefined) => string
	className?: string
	isPotential?: boolean
}
