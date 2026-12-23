import { useMemo } from "react"

import { TrophyIcon } from "@phosphor-icons/react"

import { scoreFilters, usePopnScores } from "@/app/features/popn/hooks"
import { DensityToggle } from "@/app/shared/components/common/density-toggle"
import Header from "@/app/shared/components/common/header"
import { InlineFilters } from "@/app/shared/components/common/inline-filters"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { useScorePageState } from "@/app/shared/hooks/use-score-page-state"
import { useViewportContent } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"
import { formatPopnDate, getDifficultyFromPopnChart, popnBadgeColors } from "@/app/shared/utils/popn"

export function PopnScoresPage() {
	const { data: scores, isLoading } = usePopnScores()

	const viewport = useViewportContent({
		grid: { minWidth: 320, minHeight: 184, gap: 14, minCols: 2, maxCols: 4, minRows: 2, maxRows: 5, fallback: 9 },
		table: { rowHeight: 60, headerHeight: 58, minRows: 4, fallback: 10 }
	})

	const {
		setSearchQuery,
		filterValues,
		density,
		setDensity,
		page,
		setPage,
		totalPages,
		paged,
		hasActiveFilters,
		showEmptyState,
		handleFilterChange,
		resetFilters
	} = useScorePageState({
		data: scores,
		filters: scoreFilters,
		storageKey: "popn-scores-density",
		defaultDensity: "grid",
		listPageSize: viewport.listPageSize,
		gridPageSize: viewport.gridPageSize
	})
	const searchItems = useMemo(() => (scores || []).map(score => ({ id: score.id, title: score.title || "" })), [scores])

	if (isLoading) {
		return (
			<Container>
				<Header title="Scores" />
				<Body>
					<div className="flex flex-1 items-center justify-center">
						<Spinner size={28} />
					</div>
				</Body>
			</Container>
		)
	}

	return (
		<Container>
			<Header
				title="Scores"
				searchProps={{
					items: searchItems,
					onSelect: setSearchQuery,
					placeholder: "Search scores...",
					emptyMessage: "No scores found.",
					groupLabel: "Scores"
				}}
			/>
			<Body className="gap-3.5">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
					<InlineFilters
						filters={scoreFilters}
						filterValues={filterValues}
						onFilterChange={handleFilterChange}
						onClearAll={resetFilters}
					/>
					<DensityToggle density={density} onChange={setDensity} />
				</div>

				<div ref={viewport.containerRef} className="flex min-h-0 flex-1 flex-col">
					{showEmptyState ? (
						<EmptyState
							icon={<TrophyIcon className="h-5 w-5" />}
							title={hasActiveFilters ? "No scores match your filters" : "No scores recorded"}
							description={
								hasActiveFilters
									? "Try clearing or adjusting your active filters."
									: "Play Pop'n Music on a connected cabinet to see your scores here."
							}
							className="flex-1"
						/>
					) : density === "list" ? (
						<Table className="min-w-[780px]">
							<TableHeader>
								<TableRow>
									<TableHead>Song</TableHead>
									<TableHead className="w-32">Chart</TableHead>
									<TableHead className="w-32 text-right">Score</TableHead>
									<TableHead className="w-24 text-right">Combo</TableHead>
									<TableHead className="w-28 text-right">Clear Rank</TableHead>
									<TableHead className="w-40 text-right">Date</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{paged.map(score => {
									const chartId = score.chartId ?? score.sheet_num ?? 0
									return (
										<TableRow key={score.id}>
											<TableCell className="max-w-xs">
												<div className="font-display text-on-surface truncate text-sm leading-tight font-semibold">
													{score.title || `Song ${score.music_num ?? "-"}`}
												</div>
												{score.artist && (
													<div className="text-on-surface-variant mt-0.5 truncate text-xs leading-tight">
														{score.artist}
													</div>
												)}
											</TableCell>
											<TableCell>
												<span
													className={cn(
														"inline-flex h-5.5 items-center gap-1 rounded-md px-2 text-[11px] leading-none font-bold tabular-nums",
														popnBadgeColors(chartId)
													)}
												>
													<span className="opacity-85">{getDifficultyFromPopnChart(chartId)}</span>
													{score.difficulty ?? "-"}
												</span>
											</TableCell>
											<TableCell className="font-display text-on-surface text-right text-[15px] font-bold tracking-tight tabular-nums">
												{score.score?.toLocaleString() ?? "-"}
											</TableCell>
											<TableCell className="text-on-surface text-right text-sm font-medium tabular-nums">
												{score.combo ?? "-"}
											</TableCell>
											<TableCell className="text-on-surface text-right text-sm font-medium tabular-nums">
												{score.clear_rank ?? "-"}
											</TableCell>
											<TableCell className="text-on-surface-variant text-right text-xs tabular-nums">
												{formatPopnDate(score.playdate)}
											</TableCell>
										</TableRow>
									)
								})}
							</TableBody>
						</Table>
					) : (
						<div
							style={viewport.gridStyle}
							className={cn(
								"grid min-h-0 flex-1 gap-3.5",
								!viewport.gridStyle && "grid-cols-1 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3"
							)}
						>
							{paged.map(score => {
								const chartId = score.chartId ?? score.sheet_num ?? 0
								return (
									<div
										key={score.id}
										className="bg-surface-container-low flex h-full w-full flex-col gap-3 rounded-[24px] p-4"
									>
										<div className="flex items-start justify-between gap-3">
											<div className="min-w-0">
												<h3 className="font-display text-on-surface line-clamp-2 text-[15px] leading-snug font-bold tracking-[-0.01em]">
													{score.title || `Song ${score.music_num ?? "-"}`}
												</h3>
												<p className="text-on-surface-variant mt-0.5 truncate text-xs">{score.artist || "Unknown"}</p>
											</div>
											<Badge className={cn("h-5.5 shrink-0 px-2.5 text-xs font-bold", popnBadgeColors(chartId))}>
												{getDifficultyFromPopnChart(chartId)}
											</Badge>
										</div>

										<div className="flex items-end justify-between gap-3 pt-0.5">
											<div>
												<div className="text-on-surface-variant text-[10px] font-semibold tracking-wider uppercase">Score</div>
												<div className="font-display text-on-surface text-[1.4rem] leading-none font-extrabold tracking-tight tabular-nums">
													{score.score?.toLocaleString() ?? "-"}
												</div>
											</div>
											<div className="flex items-end gap-4 text-right">
												<div>
													<div className="text-on-surface-variant text-[10px] font-semibold tracking-wider uppercase">Level</div>
													<div className="font-display text-on-surface text-base leading-tight font-bold tabular-nums">
														{score.difficulty ?? "-"}
													</div>
												</div>
												<div>
													<div className="text-on-surface-variant text-[10px] font-semibold tracking-wider uppercase">Combo</div>
													<div className="font-display text-on-surface text-base leading-tight font-bold tabular-nums">
														{score.combo ?? "-"}
													</div>
												</div>
											</div>
										</div>

										<div className="text-on-surface-variant mt-auto pt-1 text-xs tabular-nums">
											{formatPopnDate(score.playdate)}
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

export default PopnScoresPage
