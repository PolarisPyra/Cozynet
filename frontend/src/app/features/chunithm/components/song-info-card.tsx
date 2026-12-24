import { StarIcon } from "@phosphor-icons/react"

import { useInterfacePictures } from "@/app/features/chunithm/hooks/use-interface-pictures"
import { CardImage } from "@/app/shared/components/common/card-image"
import { Badge } from "@/app/shared/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/shared/components/ui/tooltip"
import { StaticMusic } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { chunithmBadgeColors, levelToStars } from "@/app/shared/utils/chunithm"
import { ASSETS } from "@/app/shared/utils/constants"

export const SongInfoCard = function ({ score, levelColorBadge, className }: CardProps) {
	const song = score
	const logoUrl = useInterfacePictures()("logos", song.version)

	const formatLevel = (level: number) => level.toFixed(1)

	return (
		<div
			className={cn(
				"bg-surface-container-low flex h-full min-h-[208px] flex-col rounded-[24px] p-4",
				className
			)}
		>
			<div className="mb-3.5 flex items-start gap-3">
				<CardImage
					src={`${ASSETS.chunithm}/jacket/${song.jacketPath}`}
					alt={song.title ?? ""}
					width={88}
					height={88}
					className="size-22 shrink-0 rounded-[16px] object-cover"
				/>
				<div className="min-w-0 flex-1">
					<h3 className="font-display text-on-surface mb-0.5 line-clamp-2 text-sm leading-snug font-semibold break-words">
						{song.title}
					</h3>
					<div className="text-on-surface-variant line-clamp-1 text-xs">{song.artist || "Unknown"}</div>
					<div className="text-on-surface-variant/80 mt-0.5 truncate text-xs">{song.genre || "N/A"}</div>
				</div>
			</div>

			<div className="mb-3 flex min-h-6 flex-wrap items-center gap-1.5">
				{(song.charts || []).map((c, idx) => {
					const isWorldsEnd = c.chartId === 5
					const starCount = levelToStars(c.level)
					return (
						<Badge
							key={`${String(c.chartId)}-${String(c.level)}-${idx}`}
							variant="outline"
							className={cn(
								"h-5.5 px-2 text-xs font-semibold tabular-nums",
								levelColorBadge ? levelColorBadge(c.chartId ?? undefined) : chunithmBadgeColors(c.chartId ?? 0)
							)}
						>
							{isWorldsEnd ? (
								<span className="flex items-center gap-0.5">
									{Array.from({ length: starCount }, (_, i) => (
										<StarIcon weight="fill" key={i} className="size-3.5" />
									))}
								</span>
							) : (
								formatLevel(c.level!)
							)}
						</Badge>
					)
				})}
			</div>

			{logoUrl && (
				<div className="mt-auto flex items-center justify-end pt-2">
					<Tooltip>
						<TooltipTrigger asChild>
							<Badge variant="secondary" className="h-5.5 px-2 py-0.5">
								<img src={logoUrl} alt="Version Logo" className="max-h-3.5 w-auto object-contain" />
							</Badge>
						</TooltipTrigger>
						<TooltipContent>
							<p>Version the song originated in</p>
						</TooltipContent>
					</Tooltip>
				</div>
			)}
		</div>
	)
}

export default SongInfoCard

type CardProps = {
	score: StaticMusic
	levelColorBadge?: (chartId?: number | undefined) => string
	className?: string
}
