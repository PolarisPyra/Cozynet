import { useEffect, useMemo, useState } from "react"

import { ChartBarIcon, GearSixIcon, StarIcon } from "@phosphor-icons/react"
import { Link } from "react-router-dom"

import { ChunithmAchievementBadges } from "@/app/features/chunithm/components/achievement-badges"
import { ChunithmRatingColors } from "@/app/features/chunithm/components/rating-colors"
import ChunithmRatingInfoCard from "@/app/features/chunithm/components/rating-info-card"
import { ratingFilters, useChunithmRatingData, useChunithmVersion } from "@/app/features/chunithm/hooks"
import { DensityToggle } from "@/app/shared/components/common/density-toggle"
import Header from "@/app/shared/components/common/header"
import { InlineFilters } from "@/app/shared/components/common/inline-filters"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { getDefaults, useFiltering } from "@/app/shared/hooks/use-filtering"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportContent } from "@/app/shared/hooks/use-viewport-layout"
import { Body, CardGrid, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import type { ChunithmRating, FilterValues } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import {
	calculateChunithmRating,
	chunithmBadgeColors,
	getChunithmGrade,
	levelToStars
} from "@/app/shared/utils/chunithm"
import { CDN } from "@/app/shared/utils/constants"
import { formatLevel } from "@/app/shared/utils/format-level"

const CHUNITHM_RATING_DENSITY_KEY = "chunithm-rating-density"

const CHUNITHM_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	4: "ULT",
	5: "WE"
}

const getLevelSortValue = (rating: ChunithmRating): number => {
	if (rating.level == null || !Number.isFinite(rating.level) || rating.chartId === 5) {
		return Number.POSITIVE_INFINITY
	}

	return rating.level
}

export default function ChunithmRatingPage() {
	const version = useChunithmVersion()
	const filters = ratingFilters(version || 0)

	const [searchQuery, setSearchQuery] = useState("")
	const [filterValues, setFilterValues] = useState<FilterValues>(() => getDefaults(filters))
	const [density, setDensity] = useState<"list" | "grid">(() => {
		try {
			const saved = localStorage.getItem(CHUNITHM_RATING_DENSITY_KEY)
			if (saved === "grid" || saved === "comfortable") return "grid"
			return "list"
		} catch {
			return "list"
		}
	})

	const activeTab = filterValues.tab || "base"
	const { getActiveData, getActiveLoading } = useChunithmRatingData(activeTab)
	const data = getActiveData(activeTab)
	const isLoading = getActiveLoading(activeTab)

	const filtered = useFiltering(data || [], filters, searchQuery, filterValues)

	const sorted = useMemo(() => {
		const list = [...filtered]
		const sortMode = filterValues.sort || "default"

		if (sortMode === "floor") {
			list.sort((a, b) => getLevelSortValue(a) - getLevelSortValue(b))
		} else if (sortMode === "ceiling") {
			list.sort((a, b) => getLevelSortValue(b) - getLevelSortValue(a))
		}

		return list
	}, [filtered, filterValues.sort])

	const viewport = useViewportContent({
		grid: { minWidth: 320, minHeight: 214, gap: 14, minCols: 2, maxCols: 4, minRows: 1, maxRows: 4, fallback: 9 },
		table: { rowHeight: 64, headerHeight: 58, minRows: 4, fallback: 10 }
	})

	const pageSize = density === "list" ? viewport.listPageSize : viewport.gridPageSize
	const { page, setPage, totalPages, paged } = usePagination(sorted, pageSize, [searchQuery, filterValues])

	useEffect(() => {
		if (!version) return

		const newFilters = ratingFilters(version)
		const validTabs = newFilters.find(filter => filter.identifier === "tab")?.options.map(option => option.value) || []

		if (filterValues.tab && !validTabs.includes(filterValues.tab)) {
			setFilterValues(getDefaults(newFilters))
		}
	}, [version, filterValues.tab])

	useEffect(() => {
		localStorage.setItem(CHUNITHM_RATING_DENSITY_KEY, density)
	}, [density])

	if (!version) {
		return (
			<Container>
				<Header title="Rating" />
				<Body>
					<EmptyState
						icon={<GearSixIcon className="h-5 w-5" />}
						title="Game version not configured"
						description="Select your active CHUNITHM version in settings to view your rating breakdown."
						action={
							<Button asChild size="sm">
								<Link to="/chunithm/settings">Open Settings</Link>
							</Button>
						}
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
						<Spinner size={24} />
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
					items: sorted.map((rating: ChunithmRating, index: number) => ({ id: index, title: rating.title || "" })),
					onSelect: setSearchQuery,
					placeholder: "Search rating charts...",
					emptyMessage: "No ratings found.",
					groupLabel: "Ratings"
				}}
			/>

			<Body className="gap-3.5">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
					<InlineFilters
						filters={filters}
						filterValues={filterValues}
						onFilterChange={(id, val) => setFilterValues(prev => ({ ...prev, [id]: val }))}
						onClearAll={() => setFilterValues(getDefaults(filters))}
					/>
					<DensityToggle density={density} onChange={setDensity} />
				</div>

				<div ref={viewport.containerRef} className="flex min-h-0 flex-1 flex-col">
					{sorted.length === 0 ? (
						<EmptyState
							icon={<ChartBarIcon className="h-5 w-5" />}
							title="No rating entries found"
							description="Play charts on a connected cabinet or switch rating tabs to see entries."
							className="flex-1"
						/>
					) : density === "list" ? (
						<Table className="min-w-[680px]">
							<TableHeader>
								<TableRow>
									<TableHead>Song</TableHead>
									<TableHead className="w-28">Chart</TableHead>
									{filterValues.tab !== "potential" && <TableHead className="w-48">Status</TableHead>}
									<TableHead className="w-36 text-right">Score</TableHead>
									<TableHead className="w-24 text-right">Rating</TableHead>
								</TableRow>
							</TableHeader>

							<TableBody>
								{paged.map((rating, index) => {
									const isWorldsEnd = rating.chartId === 5
									const diffCode = rating.chartId != null ? CHUNITHM_SHORT_DIFF[rating.chartId] : undefined
									const starCount = levelToStars(rating.level)

									return (
										<TableRow key={`${rating.musicId ?? index}-${rating.chartId ?? 0}`}>
											<TableCell className="max-w-80">
												<div className="flex items-center gap-3">
													<img
														src={`${CDN}/chunithm/jacket/${rating.jacketPath}`}
														alt={rating.title || "Song jacket"}
														width={40}
														height={40}
														className="block size-10 shrink-0 rounded-[10px] object-cover"
													/>
													<div
														title={rating.title || undefined}
														className="font-display text-on-surface min-w-0 truncate text-sm leading-tight font-semibold"
													>
														{rating.title || "Unknown"}
													</div>
												</div>
											</TableCell>

											<TableCell>
												<span
													className={cn(
														"inline-flex h-5.5 items-center gap-1 rounded-md px-2 text-[11px] leading-none font-bold tabular-nums",
														chunithmBadgeColors(rating.chartId ?? 0)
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
														formatLevel(rating.level)
													)}
												</span>
											</TableCell>

											{filterValues.tab !== "potential" && (
												<TableCell>
													<ChunithmAchievementBadges
														isFullCombo={rating.isFullCombo ?? 0}
														isAllJustice={rating.isAllJustice ?? 0}
														isClear={rating.isClear ?? 0}
														fullChainKind={rating.fullChainKind ?? 0}
														score={rating.score ?? 0}
														skillId={rating.skillId}
													/>
												</TableCell>
											)}

											<TableCell className="text-right">
												<div className="flex items-baseline justify-end gap-2 tabular-nums">
													<span className="font-display text-on-surface text-[15px] font-bold tracking-tight">
														{(rating.score ?? 0).toLocaleString()}
													</span>
													<span className="text-on-surface-variant w-8 text-left text-xs font-bold">
														{getChunithmGrade(rating.score ?? 0)}
													</span>
												</div>
											</TableCell>

											<TableCell className="font-display text-right text-sm font-bold tabular-nums">
												<ChunithmRatingColors
													rating={
														rating.level != null && rating.score != null
															? calculateChunithmRating(rating.level, rating.score) / 100
															: 0
													}
													version={rating.version ?? version}
												/>
											</TableCell>
										</TableRow>
									)
								})}
							</TableBody>
						</Table>
					) : viewport.gridStyle ? (
						<div style={viewport.gridStyle} className="grid min-h-0 flex-1 gap-3.5">
							{paged.map((rating: ChunithmRating, index: number) => (
								<ChunithmRatingInfoCard
									key={`${rating.musicId ?? index}-${rating.chartId ?? 0}`}
									score={rating}
									levelColorBadge={chunithmBadgeColors}
									isPotential={filterValues.tab === "potential"}
								/>
							))}
						</div>
					) : (
						<CardGrid className="lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-3">
							{paged.map((rating: ChunithmRating, index: number) => (
								<ChunithmRatingInfoCard
									key={`${rating.musicId ?? index}-${rating.chartId ?? 0}`}
									score={rating}
									levelColorBadge={chunithmBadgeColors}
									isPotential={filterValues.tab === "potential"}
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
