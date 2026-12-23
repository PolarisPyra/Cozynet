import { useState } from "react"

import { ChartBarIcon, SlidersHorizontalIcon } from "@phosphor-icons/react"

import { MaimaiRatingDisplay } from "@/app/features/maimaidx/components/rating-display"
import { MaimaiRatingInfoCard } from "@/app/features/maimaidx/components/rating-info-card"
import { ratingFilters, useMaimaiDxRatingData, useMaimaiDxVersion } from "@/app/features/maimaidx/hooks"
import Header from "@/app/shared/components/common/header"
import { InlineFilters } from "@/app/shared/components/common/inline-filters"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { getDefaults, useFiltering } from "@/app/shared/hooks/use-filtering"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import type { FilterValues, MaimaiRating } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { maimaiDxBadgeColors } from "@/app/shared/utils/maimai"

export function MaimaiDxRatingFrames() {
	const version = useMaimaiDxVersion()
	const [searchQuery, setSearchQuery] = useState("")
	const [filterValues, setFilterValues] = useState<FilterValues>(getDefaults(ratingFilters))

	const { containerRef, pageSize, gridStyle } = useViewportGrid({
		minWidth: 320,
		minHeight: 220,
		gap: 14,
		minCols: 2,
		maxCols: 4,
		minRows: 2,
		maxRows: 5,
		fallback: 12
	})

	const activeTab = filterValues.tab || "base"
	const { activeData, isLoading, playerRatingValue, highestRatingValue } = useMaimaiDxRatingData(activeTab)

	const filtered = useFiltering(activeData || [], ratingFilters, searchQuery, filterValues)
	const { page, setPage, totalPages, paged: displayItems } = usePagination(filtered, pageSize, [
		searchQuery,
		filterValues
	])

	if (!version) {
		return (
			<Container>
				<Header title="Rating" />
				<Body>
					<EmptyState
						icon={<SlidersHorizontalIcon className="h-5 w-5" />}
						title="Set your game version first"
						description="Choose a maimai DX version in settings to view your rating frames."
						className="flex-1"
					/>
				</Body>
			</Container>
		)
	}

	if (isLoading) {
		return (
			<Container>
				<Header title="Rating" />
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
				title="Rating"
				searchProps={{
					items: filtered.map((r: MaimaiRating, i: number) => ({ id: i, title: r.title || "" })),
					onSelect: setSearchQuery,
					placeholder: "Search rating entries...",
					emptyMessage: "No ratings found.",
					groupLabel: "Ratings"
				}}
			/>
			<Body className="gap-3.5">
				<div className="bg-surface-container-low flex shrink-0 flex-wrap items-center justify-between gap-4 rounded-[22px] px-4 py-3 sm:px-5">
					<MaimaiRatingDisplay playerRating={playerRatingValue} highestRating={highestRatingValue} />
					<InlineFilters
						filters={ratingFilters}
						filterValues={filterValues}
						onFilterChange={(id, val) => setFilterValues(p => ({ ...p, [id]: val }))}
						onClearAll={() => setFilterValues(getDefaults(ratingFilters))}
					/>
				</div>

				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					{filtered.length === 0 ? (
						<EmptyState
							icon={<ChartBarIcon className="h-5 w-5" />}
							title="No ratings found"
							description="No rating entries are available for this category yet."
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
							{displayItems.map((rating: MaimaiRating, idx: number) => (
								<MaimaiRatingInfoCard key={idx} score={rating} levelColorBadge={maimaiDxBadgeColors} />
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

export default MaimaiDxRatingFrames
