import { MaimaiAchievementBadges } from "@/app/features/maimaidx/components/achievement-badges"
import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { useImageLoading } from "@/app/shared/hooks/use-image-loading"
import { MaimaiRating } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { CDN } from "@/app/shared/utils/constants"
import { formatJstDateTimeShort } from "@/app/shared/utils/datetime"
import { formatMaimaiDxAchievement, getMaimaiDxGrade, maimaiDxBadgeColors } from "@/app/shared/utils/maimai"

const MAIMAI_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	4: "Re:M"
}

export type MaimaiRatingInfoCardProps = {
	score: MaimaiRating
	levelColorBadge?: (chartId?: number | undefined) => string
	className?: string
}

export function MaimaiRatingInfoCard({ score, levelColorBadge, className = "" }: MaimaiRatingInfoCardProps) {
	const { imageLoaded, onImageLoad } = useImageLoading()
	const rating = score
	const diffCode = rating.level != null ? MAIMAI_SHORT_DIFF[rating.level] : undefined

	const formatLevel = (difficulty?: number | null) => {
		if (difficulty == null) return "?"
		return Number.isFinite(difficulty) ? difficulty.toFixed(1) : "?"
	}

	const getJacketId = (musicId: number): string => {
		const musicIdStr = musicId.toString()
		const lastFourDigits = musicIdStr.slice(-4)
		return lastFourDigits.padStart(6, "0")
	}

	const playTimestamp = formatJstDateTimeShort(rating.userPlayDate)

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
						src={`${CDN}/maimaidx/jackets/${getJacketId(rating.musicId)}.jpg`}
						className="size-20 rounded-[14px] object-cover"
						alt={rating.title ?? ""}
						onLoad={onImageLoad}
						style={{ display: imageLoaded ? "block" : "none" }}
						onError={e => {
							const target = e.target as HTMLImageElement
							target.src = `${CDN}/maimaidx/jackets/000000.jpg`
						}}
					/>
				</div>

				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<h3
						title={rating.title ?? undefined}
						className="font-display text-on-surface truncate text-[15px] leading-5 font-semibold tracking-[-0.01em]"
					>
						{rating.title}
					</h3>
					<div className="flex items-center gap-2">
						<span
							className={cn(
								"inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] leading-none font-bold tabular-nums",
								levelColorBadge ? levelColorBadge(rating.level ?? undefined) : maimaiDxBadgeColors(rating.level ?? 0)
							)}
						>
							{diffCode && <span className="opacity-80">{diffCode}</span>}
							{formatLevel(rating.difficulty)}
						</span>
					</div>

					<div className="flex h-6 items-center gap-2">
						<MaimaiAchievementBadges comboStatus={rating.comboStatus ?? 0} syncStatus={rating.syncStatus ?? 0} />
					</div>
				</div>
			</div>

			<div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
				<div className="min-w-0">
					<div className="text-on-surface-variant mb-1.5 text-[11px] leading-none font-medium">Achievement</div>
					<div className="flex items-baseline gap-2">
						<span className="font-display text-on-surface text-[22px] leading-none font-bold tracking-tight tabular-nums">
							{rating.achievement ? formatMaimaiDxAchievement(rating.achievement) : "-"}
						</span>
						{rating.achievement != null && (
							<span className="text-on-surface-variant text-xs leading-none font-bold">
								{getMaimaiDxGrade(rating.achievement)}
							</span>
						)}
					</div>
				</div>
				<div className="text-right">
					<div className="text-on-surface-variant mb-1.5 text-[11px] leading-none font-medium">Rating</div>
					<div className="font-display text-on-surface text-[22px] leading-none font-bold tracking-tight tabular-nums">
						{rating.rating}
					</div>
				</div>
			</div>

			{playTimestamp && (
				<div className="text-on-surface-variant mt-auto flex h-6 items-center text-xs leading-none tabular-nums">
					{playTimestamp}
				</div>
			)}
		</div>
	)
}

export default MaimaiRatingInfoCard
