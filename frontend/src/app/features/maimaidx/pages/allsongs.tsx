import { useMemo, useState } from "react"

import { MusicNotesSimpleIcon, SlidersHorizontalIcon } from "@phosphor-icons/react"
import { useSearchParams } from "react-router-dom"

import { MaimaiDxSongInfoCard } from "@/app/features/maimaidx/components/song-info-card"
import { songFilters, useMaimaiDxSongs, useMaimaiDxVersion } from "@/app/features/maimaidx/hooks"
import Header from "@/app/shared/components/common/header"
import { MultiFilter } from "@/app/shared/components/common/multi-filter"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { getDefaults, useFiltering } from "@/app/shared/hooks/use-filtering"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState, FilterArea } from "@/app/shared/pages/layout/layout"
import type { DB, FilterValues, Mai2StaticMusic } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { maimaiDxBadgeColors } from "@/app/shared/utils/maimai"

export function MaimaiDxAllSongs() {
	const [searchParams, setSearchParams] = useSearchParams()
	const searchQuery = searchParams.get("search") || ""
	const [filterValues, setFilterValues] = useState<FilterValues>(getDefaults(songFilters))

	const version = useMaimaiDxVersion()
	const { data: songs, isLoading } = useMaimaiDxSongs()
	const filtered = useFiltering(songs || [], songFilters, searchQuery, filterValues)

	const { containerRef, pageSize, gridStyle } = useViewportGrid({
		minWidth: 320,
		minHeight: 200,
		gap: 14,
		minCols: 2,
		maxCols: 4,
		minRows: 2,
		maxRows: 5,
		fallback: 12
	})

	const grouped = useMemo(() => {
		const map = new Map<number, Mai2StaticMusic>()
		filtered.forEach((s: DB.Mai2StaticMusic) => {
			if (s.difficulty == null || !s.songId || !s.title) return
			if (!map.has(s.songId)) map.set(s.songId, { ...s, charts: [] })
			map.get(s.songId)!.charts.push({ chartId: s.chartId ?? null, difficulty: s.difficulty, level: s.level })
		})
		return Array.from(map.values())
	}, [filtered])

	const { page, setPage, totalPages, paged } = usePagination(grouped, pageSize, [searchQuery, filterValues])

	if (!version) {
		return (
			<Container>
				<Header title="All Songs" />
				<Body>
					<EmptyState
						icon={<SlidersHorizontalIcon className="h-5 w-5" />}
						title="Set your game version first"
						description="Choose a maimai DX version in settings to browse the song list."
						className="flex-1"
					/>
				</Body>
			</Container>
		)
	}

	if (isLoading) {
		return (
			<Container>
				<Header title="All Songs" />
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
				title="All Songs"
				searchProps={{
					items: grouped.filter(s => s.songId).map(s => ({ id: s.songId as number, title: s.title || "" })),
					onSelect: val => setSearchParams({ search: val }),
					placeholder: "Search songs...",
					emptyMessage: "No songs found.",
					groupLabel: "Songs"
				}}
			/>
			<Body className="gap-3.5">
				<FilterArea className="mb-0">
					<MultiFilter
						filters={songFilters}
						filterValues={filterValues}
						onFilterChange={(id, val) => setFilterValues(p => ({ ...p, [id]: val }))}
						onClearAll={() => setFilterValues(getDefaults(songFilters))}
					/>
				</FilterArea>

				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					{grouped.length === 0 ? (
						<EmptyState
							icon={<MusicNotesSimpleIcon className="h-5 w-5" />}
							title="No songs found"
							description="Try adjusting your search or filter selections."
							className="flex-1"
						/>
					) : (
						<div
							style={gridStyle}
							className={cn(
								"grid min-h-0 flex-1 gap-3.5",
								!gridStyle && "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
							)}
						>
							{paged.map((song, idx) => (
								<MaimaiDxSongInfoCard key={idx} score={song} levelColorBadge={maimaiDxBadgeColors} />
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
