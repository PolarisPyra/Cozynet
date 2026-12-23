import { TrophyIcon } from "@phosphor-icons/react"
import { useParams } from "react-router-dom"

import { useScoreLeaderboard } from "@/app/features/chunithm/hooks/use-score-leaderboard"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Card } from "@/app/shared/components/ui/card"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportTable } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"
import { chunithmBadgeColors, getDifficultyFromChunithmChart } from "@/app/shared/utils/chunithm"
import { CDN } from "@/app/shared/utils/constants"

const ChunithmSongLeaderboard = () => {
	const { musicId, chartId } = useParams<{ musicId: string; chartId: string }>()
	const { data, isLoading } = useScoreLeaderboard(parseInt(musicId || "0"), parseInt(chartId || "0"))

	const { containerRef, pageSize } = useViewportTable({
		rowHeight: 68,
		headerHeight: 4,
		rowGap: 0,
		minRows: 3,
		fallback: 8
	})

	const entries = data?.leaderboard ?? []
	const { page, setPage, totalPages, paged } = usePagination(entries, pageSize, [musicId, chartId])

	if (isLoading) {
		return (
			<Container>
				<Header title="Song Leaderboard" />
				<Body>
					<div className="flex flex-1 items-center justify-center">
						<Spinner size={28} />
					</div>
				</Body>
			</Container>
		)
	}

	if (!data || !data.song) {
		return (
			<Container>
				<Header title="Song Leaderboard" />
				<Body>
					<EmptyState
						icon={<TrophyIcon className="h-5 w-5" />}
						title="Song leaderboard unavailable"
						description="No song or chart data was found for this link."
						className="flex-1"
					/>
				</Body>
			</Container>
		)
	}

	const chartIdNum = parseInt(chartId || "0")
	const badgeColor = chunithmBadgeColors(chartIdNum)
	const difficultyLabel = getDifficultyFromChunithmChart(chartIdNum)

	return (
		<Container>
			<Header title="Song Leaderboard" description={data.song.title} />
			<Body className="gap-4">
				<Card className="shrink-0 p-4 sm:p-5">
					<div className="flex items-center gap-4">
						<img
							src={`${CDN}/chunithm/jacket/${data.song.jacketPath}`}
							alt={data.song.title}
							className="size-16 shrink-0 rounded-[14px] object-cover"
						/>
						<div className="min-w-0 flex-1 space-y-1.5">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<div className="min-w-0">
									<h2 className="font-display text-on-surface truncate text-lg font-bold tracking-tight">
										{data.song.title}
									</h2>
									<p className="text-on-surface-variant truncate text-xs">{data.song.artist}</p>
								</div>
								<div className="flex items-center gap-2">
									{data.chart && (
										<Badge variant="outline" className={cn("font-semibold tabular-nums", badgeColor)}>
											{difficultyLabel} {data.chart.level.toFixed(1)}
										</Badge>
									)}
									<Badge variant="secondary" className="tabular-nums">
										{data.total} recorded
									</Badge>
								</div>
							</div>
						</div>
					</div>
				</Card>

				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					{entries.length === 0 ? (
						<EmptyState
							icon={<TrophyIcon className="h-5 w-5" />}
							title="No scores recorded yet"
							description="Be the first player to submit a score on this chart."
							className="flex-1"
						/>
					) : (
						<div className="bg-surface-container-low overflow-hidden rounded-[24px] lg:max-h-full">
							{paged.map((entry, idx) => {
								const rank = (page - 1) * pageSize + idx
								return (
									<div
										key={`${entry.userId}-${rank}`}
										className="hover:bg-surface-container m3-effects-fast flex h-[67px] items-center justify-between gap-4 px-5 transition-colors lg:h-[var(--table-row-height,67px)]"
									>
										<div className="flex min-w-0 items-center gap-3.5">
											<span
												className={cn(
													"flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums",
													rank === 0
														? "bg-primary-container text-on-primary-container"
														: rank < 3
															? "bg-secondary-container text-on-secondary-container"
															: "bg-surface-container-high text-on-surface-variant"
												)}
											>
												#{rank + 1}
											</span>
											<div className="min-w-0">
												<p className="text-on-surface truncate text-sm font-semibold">{entry.username}</p>
												<div className="mt-0.5 flex flex-wrap items-center gap-1.5">
													{entry.isAllJustice && (
														<Badge variant="secondary" className="px-2 py-0 text-[11px]">
															AJ
														</Badge>
													)}
													{!entry.isAllJustice && entry.isFullCombo && (
														<Badge variant="secondary" className="px-2 py-0 text-[11px]">
															FC
														</Badge>
													)}
													<span className="text-on-surface-variant text-xs">{entry.rank}</span>
												</div>
											</div>
										</div>

										<div className="shrink-0 text-right">
											<p className="font-display text-on-surface text-base font-bold tabular-nums">
												{entry.score.toLocaleString()}
											</p>
											<p className="text-on-surface-variant text-xs tabular-nums">
												{new Date(entry.playDate).toLocaleDateString()}
											</p>
										</div>
									</div>
								)
							})}
						</div>
					)}
				</div>

				<div className="shrink-0">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>
		</Container>
	)
}

export default ChunithmSongLeaderboard
