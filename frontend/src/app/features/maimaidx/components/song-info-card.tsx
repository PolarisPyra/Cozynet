import { Badge } from "@/app/shared/components/ui/badge"
import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { useImageLoading } from "@/app/shared/hooks/use-image-loading"
import { Mai2StaticMusic } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { CDN } from "@/app/shared/utils/constants"
import { formatMaimaiLevel, maimaiDxBadgeColors } from "@/app/shared/utils/maimai"

interface MaimaiDxSongInfoCardProps {
	score: Mai2StaticMusic
	jacketArt?: string
	levelColorBadge?: (chartId?: number) => string
}

export function MaimaiDxSongInfoCard({
	score,
	jacketArt = "maimaidx/jacket",
	levelColorBadge
}: MaimaiDxSongInfoCardProps) {
	const { imageLoaded, onImageLoad } = useImageLoading()
	const song = score
	const isUtage = song.songId && song.songId > 100000

	return (
		<div className="bg-surface-container-low flex h-full min-h-[180px] flex-col rounded-[24px] p-4">
			<div className="mb-3 flex items-start gap-3">
				<div className="relative size-16 shrink-0">
					{!imageLoaded && <Skeleton className="absolute inset-0 rounded-[14px]" />}
					<img
						width={64}
						height={64}
						src={`${CDN}/${jacketArt}/${song.jacketPath}`}
						alt={song.title ?? ""}
						className="size-16 shrink-0 rounded-[14px] object-cover"
						onLoad={onImageLoad}
						style={{ display: imageLoaded ? "block" : "none" }}
					/>
				</div>
				<div className="min-w-0 flex-1">
					<h3 className="font-display text-on-surface mb-1 line-clamp-2 text-sm leading-snug font-semibold break-words">
						{song.title}
					</h3>
					<div className="text-on-surface-variant mb-0.5 line-clamp-1 text-xs">{song.artist || "Unknown"}</div>
					<div className="text-on-surface-variant/80 text-xs whitespace-nowrap">{song.genre || "N/A"}</div>
				</div>
			</div>
			<div className="mt-auto flex min-h-7 flex-wrap items-start gap-1.5 pt-1">
				{(song.charts || []).map((c, idx) => {
					const levelData = formatMaimaiLevel(c, Boolean(isUtage))

					return (
						<Badge
							key={`${String(c.chartId)}-${String(c.difficulty)}-${idx}`}
							variant="outline"
							className={cn(
								"h-6 px-2.5 text-xs font-semibold tabular-nums",
								isUtage
									? "bg-blue-500/15 text-blue-700 dark:bg-blue-400/18 dark:text-blue-300"
									: levelColorBadge
										? levelColorBadge(c.chartId ?? undefined)
										: maimaiDxBadgeColors(c.difficulty ?? 0)
							)}
						>
							{levelData.value}
						</Badge>
					)
				})}
			</div>
		</div>
	)
}
