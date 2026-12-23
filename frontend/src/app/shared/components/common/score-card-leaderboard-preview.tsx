import { CaretRightIcon, TrophyIcon } from "@phosphor-icons/react"

import { Avatar, AvatarFallback } from "@/app/shared/components/ui/avatar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/shared/components/ui/tooltip"
import { cn } from "@/app/shared/utils"

interface LeaderboardPreviewEntry {
	userId?: number | string
	username?: string
}

interface ScoreCardLeaderboardPreviewProps {
	topFourEntries: LeaderboardPreviewEntry[]
	isLoading: boolean
	onViewAll: () => void
}

const getRankToneClass = (rank: number) => {
	if (rank === 1) return "bg-amber-500/20 text-amber-700 dark:bg-amber-400/22 dark:text-amber-300"
	if (rank === 2) return "bg-slate-400/20 text-slate-700 dark:bg-slate-300/20 dark:text-slate-200"
	if (rank === 3) return "bg-orange-500/20 text-orange-700 dark:bg-orange-400/22 dark:text-orange-300"
	return "bg-surface-container-high text-on-surface-variant"
}

export function ScoreCardLeaderboardPreview({
	topFourEntries,
	isLoading,
	onViewAll
}: ScoreCardLeaderboardPreviewProps) {
	return (
		<div className="flex shrink-0 items-center gap-1.5">
			<div className="flex items-center gap-1">
				{isLoading ? (
					Array.from({ length: 3 }, (_, i) => (
						<div key={i} className="bg-surface-container-high size-5 animate-pulse rounded-full" />
					))
				) : topFourEntries.length > 0 ? (
					topFourEntries.slice(0, 4).map((entry, index) => (
						<Tooltip key={`${entry.userId ?? index}-${index}`}>
							<TooltipTrigger asChild>
								<Avatar className="size-5">
									<AvatarFallback
										className={cn(
											"font-display text-[10px] font-bold",
											getRankToneClass(index + 1)
										)}
									>
										{(entry.username ?? "?").charAt(0).toUpperCase()}
									</AvatarFallback>
								</Avatar>
							</TooltipTrigger>

							<TooltipContent>
								<p className="tabular-nums">
									{entry.username} · #{index + 1}
								</p>
							</TooltipContent>
						</Tooltip>
					))
				) : null}
			</div>

			<button
				type="button"
				className="m3-effects-fast text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-xs font-medium focus-visible:outline-none"
				onClick={onViewAll}
			>
				<TrophyIcon className="size-3.5" />
				<span>Ranks</span>
				<CaretRightIcon weight="bold" className="size-3" />
			</button>
		</div>
	)
}
