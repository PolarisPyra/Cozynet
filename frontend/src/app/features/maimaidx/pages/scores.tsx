import { useMemo, useState } from "react"

import { MusicNotesSimpleIcon } from "@phosphor-icons/react"

import { MaimaiDxScoreInfoCard } from "@/app/features/maimaidx/components/score-info-card"
import { scoreFilters, useMaimaiDxScores } from "@/app/features/maimaidx/hooks"
import Header from "@/app/shared/components/common/header"
import { MultiFilter } from "@/app/shared/components/common/multi-filter"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { getDefaults, useFiltering } from "@/app/shared/hooks/use-filtering"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState, FilterArea } from "@/app/shared/pages/layout/layout"
import type { FilterValues } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { maimaiDxBadgeColors } from "@/app/shared/utils/maimai"

export function MaimaiDxScorePage() {
	const [searchQuery, setSearchQuery] = useState("")
	const [filterValues, setFilterValues] = useState<FilterValues>(getDefaults(scoreFilters))

	const { data: scores, isLoading } = useMaimaiDxScores()

	const { containerRef, pageSize, gridStyle } = useViewportGrid({
		minWidth: 320,
		minHeight: 230,
		gap: 14,
		minCols: 2,
		maxCols: 4,
		minRows: 2,
		maxRows: 5,
		fallback: 12
	})

	const filtered = useFiltering(scores || [], scoreFilters, searchQuery, filterValues)

	const { page, setPage, totalPages, paged } = usePagination(filtered, pageSize, [searchQuery, filterValues])

	const searchItems = useMemo(() => (scores || []).map(s => ({ id: s.id, title: s.title || "" })), [scores])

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

	const showEmptyState = !isLoading && filtered.length === 0
	const hasActiveFilters =
		searchQuery || Object.values(filterValues).some((v, i) => v !== Object.values(getDefaults(scoreFilters))[i])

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
				<FilterArea className="mb-0">
					<MultiFilter
						filters={scoreFilters}
						filterValues={filterValues}
						onFilterChange={(id, val) => {
							setFilterValues(prev => ({ ...prev, [id]: val }))
							setPage(1)
						}}
						onClearAll={() => {
							setFilterValues(getDefaults(scoreFilters))
							setPage(1)
						}}
					/>
				</FilterArea>

				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					{showEmptyState ? (
						<EmptyState
							icon={<MusicNotesSimpleIcon className="h-5 w-5" />}
							title={hasActiveFilters ? "No scores match your filters" : "No scores recorded yet"}
							description={
								hasActiveFilters
									? "Try adjusting or clearing your active filters."
									: "Play maimai DX on a connected cabinet to record your scores."
							}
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
							{paged.map(score => (
								<MaimaiDxScoreInfoCard key={score.id} score={score} levelColorBadge={maimaiDxBadgeColors} />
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
