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
	if (rank === 1) return "bg-primary-container text-on-primary-container"
	if (rank === 2) return "bg-secondary-container text-on-secondary-container"
	if (rank === 3) return "bg-tertiary-container text-on-tertiary-container"
	return "bg-surface-container-highest text-on-surface-variant"
}

export function ScoreCardLeaderboardPreview({
	topFourEntries,
	isLoading,
	onViewAll
}: ScoreCardLeaderboardPreviewProps) {
	return (
		<div className="flex shrink-0 items-center gap-1.5">
			<div className="flex items-center -space-x-1.5">
				{isLoading ? (
					Array.from({ length: 3 }, (_, i) => (
						<div
							key={i}
							className="bg-surface-container-high ring-surface-container-low size-6 animate-pulse rounded-[8px] ring-2"
						/>
					))
				) : topFourEntries.length > 0 ? (
					topFourEntries.slice(0, 4).map((entry, index) => (
						<Tooltip key={`${entry.userId ?? index}-${index}`}>
							<TooltipTrigger asChild>
								<Avatar className="m3-spring-fast ring-surface-container-low size-6 rounded-[8px] ring-2 hover:z-10 hover:scale-105 hover:rounded-full">
									<AvatarFallback
										className={cn(
											"font-display rounded-[inherit] text-[11px] font-semibold tracking-tight",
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
