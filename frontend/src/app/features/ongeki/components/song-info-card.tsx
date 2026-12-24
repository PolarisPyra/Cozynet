import { useOngekiInterfacePictures } from "@/app/features/ongeki/hooks/use-interface-pictures"
import { CardImage } from "@/app/shared/components/common/card-image"
import { Badge } from "@/app/shared/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/shared/components/ui/tooltip"
import { StaticMusic } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"
import { formatOngekiLevel, ongekiBadgeColors } from "@/app/shared/utils/ongeki"

type CardProps = {
	score: StaticMusic
	levelColorBadge?: (chartId?: number | undefined) => string
	className?: string
}

export function SongInfoCard({ score, levelColorBadge, className }: CardProps) {
	const song = score
	const logoUrl = useOngekiInterfacePictures()("logos", song.version)

	return (
		<div
			className={cn(
				"bg-surface-container-low flex h-full min-h-[208px] flex-col rounded-[24px] p-4",
				className
			)}
		>
			<div className="mb-3 flex items-start gap-3">
				<CardImage
					src={`${ASSETS.ongeki}/jacket/${score.jacketPath ?? ""}`}
					alt={song.title ?? ""}
					width={88}
					height={88}
					className="size-22 shrink-0 rounded-[16px] object-cover"
				/>
				<div className="min-w-0 flex-1">
					<h3 className="font-display text-on-surface mb-1 line-clamp-2 text-sm leading-snug font-semibold break-words">
						{song.title ?? ""}
					</h3>
					<div className="text-on-surface-variant mb-0.5 line-clamp-1 text-xs">{song.artist ?? "Unknown"}</div>
					<div className="text-on-surface-variant/80 text-xs whitespace-nowrap">{song.genre ?? "N/A"}</div>
				</div>
			</div>

			<div className="mb-3 flex min-h-7 flex-wrap items-start gap-1.5">
				{(song.charts || []).map((c, idx) => {
					const levelData = formatOngekiLevel(c)

					return (
						<Badge
							key={`${String(c.chartId)}-${String(c.level)}-${idx}`}
							variant="outline"
							className={cn(
								"h-6 px-2.5 text-xs font-semibold tabular-nums",
								levelColorBadge ? levelColorBadge(c.chartId ?? undefined) : ongekiBadgeColors(c.chartId ?? 0)
							)}
						>
							{levelData.value}
						</Badge>
					)
				})}
			</div>

			{logoUrl && (
				<div className="mt-auto flex items-center justify-end pt-2">
					<Tooltip>
						<TooltipTrigger asChild>
							<Badge variant="secondary" className="h-5.5 px-1.5 py-0.5">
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
