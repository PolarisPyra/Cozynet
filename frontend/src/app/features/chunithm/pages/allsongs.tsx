import { useEffect, useMemo, useState } from "react"

import { MusicNoteIcon, StarIcon } from "@phosphor-icons/react"
import { useLocation, useNavigate } from "react-router-dom"

import SongInfoCard from "@/app/features/chunithm/components/song-info-card"
import { songFilters, useChunithmSongs } from "@/app/features/chunithm/hooks"
import useGroupedSongs from "@/app/features/chunithm/hooks/use-grouped-songs"
import { DensityToggle } from "@/app/shared/components/common/density-toggle"
import Header from "@/app/shared/components/common/header"
import { InlineFilters } from "@/app/shared/components/common/inline-filters"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { getDefaults, useFiltering } from "@/app/shared/hooks/use-filtering"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportContent } from "@/app/shared/hooks/use-viewport-layout"
import { Body, CardGrid, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import type { FilterValues } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { chunithmBadgeColors, levelToStars } from "@/app/shared/utils/chunithm"
import { CDN } from "@/app/shared/utils/constants"
import { formatLevel } from "@/app/shared/utils/format-level"

const CHUNITHM_ALLSONGS_VIEW_KEY = "chunithm-allsongs-view"

const CHUNITHM_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	4: "ULT",
	5: "WE"
}

export default function ChunithmAllSongs() {
	const [searchQuery, setSearchQuery] = useState("")
	const [filterValues, setFilterValues] = useState<FilterValues>(() => getDefaults(songFilters))
	const [viewMode, setViewMode] = useState<"list" | "grid">(() => {
		try {
			return localStorage.getItem(CHUNITHM_ALLSONGS_VIEW_KEY) === "list" ? "list" : "grid"
		} catch {
			return "grid"
		}
	})

	const location = useLocation()
	const navigate = useNavigate()

	const { data: songs, isLoading } = useChunithmSongs()

	const filtered = useFiltering(songs || [], songFilters, searchQuery, filterValues)
	const grouped = useGroupedSongs({ songs: filtered })
	const inlineFilters = useMemo(() => songFilters, [])
	const searchItems = useMemo(
		() =>
			grouped.reduce((acc: { id: number; title: string }[], song) => {
				if (song.songId) {
					acc.push({ id: song.songId as number, title: song.title || "" })
				}
				return acc
			}, []),
		[grouped]
	)

	const viewport = useViewportContent({
		grid: { minWidth: 290, minHeight: 198, gap: 14, minCols: 2, maxCols: 4, minRows: 2, maxRows: 5, fallback: 12 },
		table: { rowHeight: 64, headerHeight: 58, minRows: 4, fallback: 10 }
	})

	const pageSize = viewMode === "list" ? viewport.listPageSize : viewport.gridPageSize
	const { page, setPage, totalPages, paged } = usePagination(grouped, pageSize, [searchQuery, filterValues])

	useEffect(() => {
		if (location.search) {
			navigate(location.pathname, { replace: true })
		}
	}, [location.pathname, location.search, navigate])

	useEffect(() => {
		localStorage.setItem(CHUNITHM_ALLSONGS_VIEW_KEY, viewMode)
	}, [viewMode])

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
				<Header title="All Songs" />
				<Body>
					<div className="flex flex-1 items-center justify-center">
						<Spinner size={24} />
					</div>
				</Body>
			</Container>
		)
	}

	return (
		<Container>
			<Header
				title="All Songs"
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
						filters={inlineFilters}
						filterValues={filterValues}
						onFilterChange={handleFilterChange}
						onClearAll={handleClearAll}
						labelOverrides={{ chartType: "Difficulty" }}
					/>
					<DensityToggle density={viewMode} onChange={setViewMode} />
				</div>

				<div ref={viewport.containerRef} className="flex min-h-0 flex-1 flex-col">
					{grouped.length === 0 ? (
						<EmptyState
							icon={<MusicNoteIcon className="h-5 w-5" />}
							title="No songs found"
							description="Try adjusting your search query or clearing active filters."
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
											<div className="flex items-center gap-3">
												<img
													src={`${CDN}/chunithm/jacket/${song.jacketPath}`}
													alt={song.title || "Song jacket"}
													width={40}
													height={40}
													className="block size-10 shrink-0 rounded-[10px] object-cover"
												/>
												<div className="min-w-0">
													<div
														title={song.title || undefined}
														className="font-display text-on-surface truncate text-sm leading-tight font-semibold"
													>
														{song.title || "Unknown"}
													</div>
													{song.artist && (
														<div
															title={song.artist}
															className="text-on-surface-variant mt-0.5 truncate text-xs leading-tight"
														>
															{song.artist}
														</div>
													)}
												</div>
											</div>
										</TableCell>

										<TableCell className="text-on-surface-variant text-xs">{song.genre || "-"}</TableCell>

										<TableCell>
											<div className="flex flex-wrap gap-1.5">
												{(song.charts || [])
													.slice()
													.sort((a, b) => (a.chartId ?? 0) - (b.chartId ?? 0))
													.map(chart => {
														const isWorldsEnd = chart.chartId === 5
														const diffCode = chart.chartId != null ? CHUNITHM_SHORT_DIFF[chart.chartId] : undefined
														const starCount = levelToStars(chart.level)

														return (
															<span
																key={`${song.songId}-${chart.chartId}`}
																className={cn(
																	"inline-flex h-5.5 items-center gap-1 rounded-md px-2 text-[11px] leading-none font-bold tabular-nums",
																	chunithmBadgeColors(chart.chartId ?? 0)
																)}
															>
																{diffCode && !isWorldsEnd && <span className="opacity-80">{diffCode}</span>}
																{isWorldsEnd ? (
																	<span className="flex items-center gap-0.5">
																		{Array.from({ length: starCount }, (_, i) => (
																			<StarIcon weight="fill" key={i} className="size-3" />
																		))}
																	</span>
																) : (
																	formatLevel(chart.level)
																)}
															</span>
														)
													})}
											</div>
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					) : viewport.gridStyle ? (
						<div style={viewport.gridStyle} className="grid min-h-0 flex-1 gap-3.5">
							{paged.map(song => (
								<SongInfoCard
									key={song.songId}
									score={song}
									levelColorBadge={chunithmBadgeColors}
									jacketArt="chunithm/jacket"
								/>
							))}
						</div>
					) : (
						<CardGrid className="auto-rows-fr">
							{paged.map(song => (
								<SongInfoCard
									key={song.songId}
									score={song}
									levelColorBadge={chunithmBadgeColors}
									jacketArt="chunithm/jacket"
								/>
							))}
						</CardGrid>
					)}
				</div>

				<div className="shrink-0">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>
		</Container>
	)
}
