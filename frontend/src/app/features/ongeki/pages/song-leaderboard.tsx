import { TrophyIcon } from "@phosphor-icons/react"
import { useParams } from "react-router-dom"

import { OngekiRatingColors } from "@/app/features/ongeki/components/rating-colors"
import { useScoreLeaderboard } from "@/app/features/ongeki/hooks/use-score-leaderboard"
import { useOngekiVersion } from "@/app/features/ongeki/hooks/use-version"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Card } from "@/app/shared/components/ui/card"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportTable } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"
import { CDN } from "@/app/shared/utils/constants"
import { calculateOngekiGekForceRating, calculateOngekiRating, ongekiBadgeColors } from "@/app/shared/utils/ongeki"

const OngekiSongLeaderboard = () => {
	const { musicId, chartId } = useParams<{ musicId: string; chartId: string }>()
	const version = useOngekiVersion()
	const { data, isLoading } = useScoreLeaderboard(parseInt(musicId || "0"), parseInt(chartId || "0"))

	const { containerRef, pageSize } = useViewportTable({
		rowHeight: 74,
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
						title="Song not found"
						description="No leaderboard data is available for this chart."
						className="flex-1"
					/>
				</Body>
			</Container>
		)
	}

	const chartIdNum = parseInt(chartId || "0")
	const badgeColor = ongekiBadgeColors(chartIdNum)
	const isRefresh = Number(version) >= 8

	return (
		<Container>
			<Header title="Song Leaderboard" description={data.song.title} />
			<Body className="gap-4">
				<Card className="shrink-0 p-4 sm:p-5">
					<div className="flex items-center gap-4">
						<img
							src={`${CDN}/ongeki/jacket/${data.song.jacketPath}`}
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
											Level {data.chart.level.toFixed(1)}
										</Badge>
									)}
									<Badge variant="secondary" className="tabular-nums">
										{data.total} {data.total === 1 ? "entry" : "entries"}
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
							description="Be the first player to set a score on this chart."
							className="flex-1"
						/>
					) : (
						<div className="bg-surface-container-low overflow-hidden rounded-[24px] lg:max-h-full">
							{paged.map((entry, idx) => {
								const rank = (page - 1) * pageSize + idx
								const level = data.chart?.level ?? 0
								const rating =
									level > 0
										? isRefresh
											? calculateOngekiGekForceRating(
													level,
													entry.score,
													entry.isFullCombo ?? 0,
													entry.isAllBreak ?? 0,
													entry.isFullBell ?? 0
												) / 1000
											: calculateOngekiRating(level, entry.score) / 100
										: null

								return (
									<div
										key={`${entry.userId}-${rank}`}
										className="hover:bg-surface-container m3-effects-fast flex h-[73px] items-center justify-between gap-4 px-5 transition-colors lg:h-[var(--table-row-height,73px)]"
									>
										<div className="flex min-w-0 items-center gap-3.5">
											<span
												className={cn(
													"font-display flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums",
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
												<p className="font-display text-on-surface truncate text-sm font-semibold">
													{entry.username}
												</p>
												<div className="mt-0.5 flex flex-wrap items-center gap-1.5">
													{entry.isAllBreak > 0 && (
														<Badge variant="default" className="h-5 px-2 text-[11px]">
															AB
														</Badge>
													)}
													{entry.isFullBell > 0 && (
														<Badge variant="secondary" className="h-5 px-2 text-[11px]">
															FB
														</Badge>
													)}
													{entry.isFullCombo > 0 && entry.isAllBreak === 0 && (
														<Badge variant="secondary" className="h-5 px-2 text-[11px]">
															FC
														</Badge>
													)}
												</div>
											</div>
										</div>

										<div className="shrink-0 text-right tabular-nums">
											<p className="font-display text-on-surface text-base font-bold">
												{entry.score.toLocaleString()}
											</p>
											<div className="mt-0.5 flex items-center justify-end gap-2 text-xs">
												{rating !== null && version && (
													<span className="font-semibold">
														<OngekiRatingColors rating={rating} version={version} decimals={isRefresh ? 3 : 2} />
													</span>
												)}
												<span className="text-on-surface-variant">
													{new Date(entry.playDate).toLocaleDateString()}
												</span>
											</div>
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

export default OngekiSongLeaderboard
