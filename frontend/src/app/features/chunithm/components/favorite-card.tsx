import { HeartIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import type { DB } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { CDN } from "@/app/shared/utils/constants"

type FavoriteSong = DB.ChuniStaticMusic & {
	songId: number
	title: string
	jacketPath: string
}

export interface FavoriteCardProps {
	score: FavoriteSong
	isFavorited?: boolean
	onToggleFavorite: (songId: number) => void
	favoriteSongIds?: Array<{ favId: number }>
	levelColorBadge?: (chartId?: number) => string
	jacketArt?: string
	chunithmVersion?: number
	isPotential?: boolean
	isRecommend?: boolean
	ongekiVersion?: number
	density?: "list" | "grid"
}

export const FavoriteCard = function ({
	score,
	onToggleFavorite,
	favoriteSongIds = [],
	density = "list"
}: FavoriteCardProps) {
	const isFavorited = favoriteSongIds.some(fav => fav.favId === score.songId)
	const isGrid = density === "grid"

	return (
		<div
			className={cn(
				"bg-surface-container-low flex items-center justify-between gap-3 rounded-[24px] p-4",
				isGrid ? "min-h-24" : "min-h-20"
			)}
		>
			<div className="flex min-w-0 flex-1 items-center gap-3.5">
				<img
					width={isGrid ? 64 : 56}
					height={isGrid ? 64 : 56}
					src={`${CDN}/chunithm/jacket/${score.jacketPath}`}
					alt={score.title}
					className={cn("shrink-0 rounded-[14px] object-cover", isGrid ? "size-16" : "size-14")}
				/>
				<div className="min-w-0">
					<div className="font-display text-on-surface line-clamp-2 text-sm leading-snug font-semibold">
						{score.title}
					</div>
					<div className="text-on-surface-variant mt-0.5 font-mono text-xs tabular-nums">#{score.songId}</div>
				</div>
			</div>
			<Button
				variant={isFavorited ? "tonal" : "ghost"}
				size="icon-sm"
				onClick={() => onToggleFavorite(score.songId)}
				aria-label={isFavorited ? `Remove ${score.title} from favorites` : `Add ${score.title} to favorites`}
				aria-pressed={isFavorited}
				className={cn(
					"shrink-0",
					isFavorited && "bg-error-container text-on-error-container hover:bg-error-container/85"
				)}
			>
				<HeartIcon
					weight={isFavorited ? "fill" : "duotone"}
					className={cn("size-[18px] transition-colors", !isFavorited && "text-on-surface-variant hover:text-error")}
				/>
			</Button>
		</div>
	)
}

export default FavoriteCard
