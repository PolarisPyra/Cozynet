import { ReactNode } from "react"

import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/app/shared/components/ui/dialog"
import { cn } from "@/app/shared/utils"

interface LeaderboardEntryData {
	userId: number
	username: string
	score: number
	playDate: string
	isFullCombo?: number
	isAllBreak?: number
	isAllBell?: number
	isFullBell?: number
	isAllJustice?: number
}

interface LeaderboardProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	title: string
	description?: string
	isLoading: boolean
	chartLevel?: number
	chartBadgeClassName?: string
	totalScores: number
	entries: LeaderboardEntryData[]
	currentUserId: number
	renderRating?: (entry: LeaderboardEntryData, index: number) => ReactNode
	emptyMessage?: string
}

function RankBadge({ rank, highlighted }: { rank: number; highlighted?: boolean }) {
	const style =
		highlighted && rank === 1
			? "bg-primary text-on-primary"
			: rank === 1
				? "bg-primary-container text-on-primary-container"
				: rank === 2
					? "bg-secondary-container text-on-secondary-container"
					: rank === 3
						? "bg-tertiary-container text-on-tertiary-container"
						: "bg-surface-container-highest text-on-surface-variant"

	return (
		<div
			className={cn(
				"font-display flex size-8 shrink-0 items-center justify-center text-xs font-bold tabular-nums",
				rank <= 3 ? "rounded-[10px]" : "rounded-full",
				style
			)}
		>
			{rank}
		</div>
	)
}

export function Leaderboard({
	open,
	onOpenChange,
	title,
	description,
	isLoading,
	chartLevel,
	chartBadgeClassName,
	totalScores,
	entries,
	currentUserId,
	renderRating,
	emptyMessage = "No scores recorded yet"
}: LeaderboardProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[84vh] max-w-2xl overflow-y-auto">
				<DialogHeader>
					<DialogTitle className="pr-8">{title}</DialogTitle>
					{description && <DialogDescription>{description}</DialogDescription>}
				</DialogHeader>

				{isLoading ? (
					<div className="flex h-48 items-center justify-center">
						<Spinner />
					</div>
				) : entries.length === 0 ? (
					<div className="bg-surface-container-low rounded-[24px] p-8 text-center">
						<p className="text-on-surface-variant text-sm">{emptyMessage}</p>
					</div>
				) : (
					<div className="space-y-4">
						<div className="flex flex-wrap items-center justify-between gap-2">
							{chartLevel !== undefined && chartBadgeClassName && (
								<Badge
									className={cn("px-3 py-1 text-xs font-bold tabular-nums", chartBadgeClassName)}
								>
									Level {chartLevel.toFixed(1)}
								</Badge>
							)}
							<span className="bg-surface-container-low text-on-surface-variant rounded-full px-3 py-1 text-xs font-semibold tabular-nums">
								Top {totalScores} Scores
							</span>
						</div>

						<div className="space-y-1.5">
							{entries.map((entry, index) => {
								const isUserScore = entry.userId === currentUserId
								const rank = index + 1
								const rating = renderRating ? renderRating(entry, index) : undefined

								return (
									<div
										key={`${entry.userId}-${index}`}
										className={cn(
											"m3-effects-fast flex items-center justify-between gap-4 rounded-[20px] px-4 py-3",
											isUserScore
												? "bg-primary-container/70 text-on-primary-container"
												: "bg-surface-container-low hover:bg-surface-container"
										)}
									>
										<div className="flex min-w-0 items-center gap-3">
											<RankBadge rank={rank} highlighted={isUserScore} />
											<div className="min-w-0">
												<div className="flex items-center gap-2">
													<p
														className={cn(
															"font-display truncate text-sm font-semibold",
															isUserScore ? "text-on-primary-container font-bold" : "text-on-surface"
														)}
													>
														{entry.username}
													</p>
													{isUserScore && (
														<Badge variant="default" className="h-5 px-2 text-[10px]">
															You
														</Badge>
													)}
												</div>
												<div className="mt-1 flex flex-wrap items-center gap-1">
													{entry.isAllBreak !== undefined && entry.isAllBreak > 0 && (
														<Badge variant="tertiary" className="h-5 px-2 text-[10px]">
															AB
														</Badge>
													)}
													{((entry.isAllBell !== undefined && entry.isAllBell > 0) ||
														(entry.isFullBell !== undefined && entry.isFullBell > 0)) && (
														<Badge variant="secondary" className="h-5 px-2 text-[10px]">
															FB
														</Badge>
													)}
													{entry.isAllJustice !== undefined && entry.isAllJustice > 0 && (
														<Badge variant="tertiary" className="h-5 px-2 text-[10px]">
															AJ
														</Badge>
													)}
													{entry.isFullCombo !== undefined &&
														entry.isFullCombo > 0 &&
														(entry.isAllBreak === undefined || entry.isAllBreak === 0) &&
														(entry.isAllJustice === undefined || entry.isAllJustice === 0) && (
															<Badge variant="secondary" className="h-5 px-2 text-[10px]">
																FC
															</Badge>
														)}
												</div>
											</div>
										</div>
										<div className="shrink-0 text-right tabular-nums">
											<p className="font-display text-sm font-bold sm:text-base">
												{entry.score.toLocaleString()}
											</p>
											{rating && <div className="mt-0.5 text-xs">{rating}</div>}
											<p className="text-on-surface-variant text-xs">
												{new Date(entry.playDate).toLocaleDateString()}
											</p>
										</div>
									</div>
								)
							})}
						</div>
					</div>
				)}
			</DialogContent>
		</Dialog>
	)
}
