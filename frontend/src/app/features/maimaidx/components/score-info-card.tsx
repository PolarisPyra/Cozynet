import { MaimaiAchievementBadges } from "@/app/features/maimaidx/components/achievement-badges"
import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { useImageLoading } from "@/app/shared/hooks/use-image-loading"
import { Mai2Playlog } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"
import { formatJstDateTimeShort } from "@/app/shared/utils/datetime"
import { formatLevel } from "@/app/shared/utils/format-level"
import { getMaimaiDxGrade, maimaiDxBadgeColors } from "@/app/shared/utils/maimai"

const MAIMAI_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	4: "Re:M"
}

export type MaimaiDxScoreInfoCardProps = {
	score: Mai2Playlog
	levelColorBadge?: (chartId?: number | undefined) => string
	className?: string
}

export function MaimaiDxScoreInfoCard({ score, className = "" }: MaimaiDxScoreInfoCardProps) {
	const { imageLoaded, onImageLoad } = useImageLoading()
	const grade = getMaimaiDxGrade(score.achievement ?? 0)
	const diffCode = score.level != null ? MAIMAI_SHORT_DIFF[score.level] : undefined
	const playTimestamp = formatJstDateTimeShort(score.userPlayDate)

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
						src={`${ASSETS.maimai}/jacket/${score.jacketPath}`}
						alt={score.title ?? ""}
						className="size-20 rounded-[14px] object-cover"
						onLoad={onImageLoad}
						style={{ display: imageLoaded ? "block" : "none" }}
					/>
				</div>

				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<h3
						title={score.title ?? undefined}
						className="font-display text-on-surface truncate text-[15px] leading-5 font-semibold tracking-[-0.01em]"
					>
						{score.title}
					</h3>
					<div className="flex items-center gap-2">
						<span
							className={cn(
								"inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] leading-none font-bold tabular-nums",
								maimaiDxBadgeColors(score.level ?? 0)
							)}
						>
							{diffCode && <span className="opacity-80">{diffCode}</span>}
							{formatLevel(score.difficulty)}
						</span>
					</div>

					<div className="flex h-6 items-center gap-2">
						<MaimaiAchievementBadges comboStatus={score.comboStatus ?? 0} syncStatus={score.syncStatus ?? 0} />
					</div>
				</div>
			</div>

			<div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
				<div className="min-w-0">
					<div className="text-on-surface-variant mb-1.5 text-[11px] leading-none font-medium">Achievement</div>
					<div className="flex items-baseline gap-2">
						<span className="font-display text-on-surface text-[22px] leading-none font-bold tracking-tight tabular-nums">
							{((score.achievement ?? 0) / 10000).toFixed(4)}%
						</span>
						<span className="text-on-surface-variant text-xs leading-none font-bold">{grade}</span>
					</div>
				</div>
				{score.deluxscore !== null && score.deluxscore !== undefined && (
					<div className="text-right">
						<div className="text-on-surface-variant mb-1.5 text-[11px] leading-none font-medium">DX Score</div>
						<div className="font-display text-on-surface text-[22px] leading-none font-bold tracking-tight tabular-nums">
							{(score.deluxscore ?? 0).toLocaleString()}
						</div>
					</div>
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
