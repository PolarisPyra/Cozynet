import { useEffect, useMemo, useState } from "react"

import { MusicNoteIcon } from "@phosphor-icons/react"
import { useLocation, useNavigate } from "react-router-dom"

import { songFilters, usePopnSongs } from "@/app/features/popn/hooks"
import { DensityToggle } from "@/app/shared/components/common/density-toggle"
import Header from "@/app/shared/components/common/header"
import { InlineFilters } from "@/app/shared/components/common/inline-filters"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { getDefaults, useFiltering } from "@/app/shared/hooks/use-filtering"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportContent } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import type { FilterValues, PopnStaticMusic } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { getDifficultyFromPopnChart, popnBadgeColors } from "@/app/shared/utils/popn"

const POPN_ALLSONGS_VIEW_KEY = "popn-allsongs-view"

type GroupedSong = PopnStaticMusic & {
	charts: Array<{ chartId: number | null; difficulty: number | null }>
}

export function PopnAllSongs() {
	const [searchQuery, setSearchQuery] = useState("")
	const [filterValues, setFilterValues] = useState<FilterValues>(() => getDefaults(songFilters))
	const [viewMode, setViewMode] = useState<"list" | "grid">(() => {
		try {
			return localStorage.getItem(POPN_ALLSONGS_VIEW_KEY) === "list" ? "list" : "grid"
		} catch {
			return "grid"
		}
	})
	const location = useLocation()
	const navigate = useNavigate()
	const { data: songs, isLoading } = usePopnSongs()
	const filtered = useFiltering(songs || [], songFilters, searchQuery, filterValues)

	const viewport = useViewportContent({
		grid: { minWidth: 300, minHeight: 170, gap: 14, minCols: 2, maxCols: 4, minRows: 2, maxRows: 5, fallback: 12 },
		table: { rowHeight: 60, headerHeight: 58, minRows: 4, fallback: 12 }
	})

	const grouped = useMemo(() => {
		const map = new Map<number, GroupedSong>()
		filtered.forEach(song => {
			if (song.songId == null || !song.title) return
			if (!map.has(song.songId)) map.set(song.songId, { ...song, charts: [] })
			map.get(song.songId)!.charts.push({ chartId: song.chartId, difficulty: song.difficulty })
		})
		return Array.from(map.values())
	}, [filtered])
	const searchItems = useMemo(
		() => grouped.map(song => ({ id: song.songId as number, title: song.title || "" })),
		[grouped]
	)
	const pageSize = viewMode === "list" ? viewport.listPageSize : viewport.gridPageSize
	const { page, setPage, totalPages, paged } = usePagination(grouped, pageSize, [searchQuery, filterValues, viewMode])

	useEffect(() => {
		if (location.search) navigate(location.pathname, { replace: true })
	}, [location.pathname, location.search, navigate])
	useEffect(() => localStorage.setItem(POPN_ALLSONGS_VIEW_KEY, viewMode), [viewMode])

	const handleFilterChange = (identifier: string, value: string) => {
		setFilterValues(prev => ({ ...prev, [identifier]: value }))
		setPage(1)
	}
	const handleClearAll = () => {
		setFilterValues(getDefaults(songFilters))
		setPage(1)
	}

	if (isLoading) {
		return (
			<Container>
				<Header title="Songs" />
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
				title="Songs"
				searchProps={{
					items: searchItems,
					onSelect: setSearchQuery,
					placeholder: "Search songs...",
					emptyMessage: "No songs found.",
					groupLabel: "Songs"
				}}
			/>
			<Body className="gap-3.5">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
					<InlineFilters
						filters={songFilters}
						filterValues={filterValues}
						onFilterChange={handleFilterChange}
						onClearAll={handleClearAll}
					/>
					<DensityToggle density={viewMode} onChange={setViewMode} />
				</div>

				<div ref={viewport.containerRef} className="flex min-h-0 flex-1 flex-col">
					{grouped.length === 0 ? (
						<EmptyState
							icon={<MusicNoteIcon className="h-5 w-5" />}
							title="No songs found"
							description="Try clearing or adjusting your search query and filters."
							className="flex-1"
						/>
					) : viewMode === "list" ? (
						<Table className="min-w-[680px]">
							<TableHeader>
								<TableRow>
									<TableHead>Song</TableHead>
									<TableHead className="w-44">Genre</TableHead>
									<TableHead>Charts</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{paged.map(song => (
									<TableRow key={song.songId}>
										<TableCell className="max-w-80">
											<div className="font-display text-on-surface truncate text-sm leading-tight font-semibold">
												{song.title}
											</div>
											{song.artist && (
												<div className="text-on-surface-variant mt-0.5 truncate text-xs leading-tight">
													{song.artist}
												</div>
											)}
										</TableCell>
										<TableCell className="text-on-surface-variant max-w-44 truncate text-xs">
											{song.genre || "-"}
										</TableCell>
										<TableCell>
											<div className="flex flex-wrap gap-1.5">
												{song.charts
													.slice()
													.sort((a, b) => (a.chartId ?? 0) - (b.chartId ?? 0))
													.map((chart, index) => (
														<span
															key={`${chart.chartId}-${index}`}
															className={cn(
																"inline-flex h-5.5 items-center gap-1 rounded-md px-2 text-[11px] leading-none font-bold tabular-nums",
																popnBadgeColors(chart.chartId ?? undefined)
															)}
														>
															<span className="opacity-85">{getDifficultyFromPopnChart(chart.chartId ?? 0)}</span>
															{chart.difficulty ?? "-"}
														</span>
													))}
											</div>
										</TableCell>
									</TableRow>
								))}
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
							{paged.map(song => (
								<div
									key={song.songId}
									className="bg-surface-container-low flex h-full flex-col rounded-[24px] p-4"
								>
									<h3 className="font-display text-on-surface line-clamp-2 text-sm font-semibold tracking-tight">
										{song.title}
									</h3>
									<p className="text-on-surface-variant mt-1 truncate text-xs">{song.artist || "Unknown"}</p>
									{song.genre && <p className="text-on-surface-variant mt-0.5 truncate text-xs">{song.genre}</p>}
									<div className="mt-auto flex flex-wrap gap-1.5 pt-3">
										{song.charts
											.slice()
											.sort((a, b) => (a.chartId ?? 0) - (b.chartId ?? 0))
											.map((chart, index) => (
												<Badge
													key={`${chart.chartId}-${index}`}
													variant="outline"
													className={`text-[11px] tabular-nums ${popnBadgeColors(chart.chartId ?? undefined)}`}
												>
													{getDifficultyFromPopnChart(chart.chartId ?? 0)} {chart.difficulty ?? "-"}
												</Badge>
											))}
									</div>
								</div>
							))}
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

export default PopnAllSongs
