import { useEffect, useState } from "react"

import { ChartBarIcon, SlidersHorizontalIcon } from "@phosphor-icons/react"

import { OngekiAchievementBadges } from "@/app/features/ongeki/components/achievement-badges"
import { OngekiRatingColors } from "@/app/features/ongeki/components/rating-colors"
import { OngekiRatingInfoCard } from "@/app/features/ongeki/components/rating-info-card"
import { ratingFilters, useOngekiRatingData, useOngekiVersion } from "@/app/features/ongeki/hooks"
import { DensityToggle } from "@/app/shared/components/common/density-toggle"
import Header from "@/app/shared/components/common/header"
import { InlineFilters } from "@/app/shared/components/common/inline-filters"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { getDefaults, useFiltering } from "@/app/shared/hooks/use-filtering"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportContent } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import type { FilterValues, OngekiRating } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { CDN } from "@/app/shared/utils/constants"
import { formatLevel } from "@/app/shared/utils/format-level"
import {
	calculateOngekiGekForceRating,
	calculateOngekiPlatinumRating,
	calculateOngekiRating,
	getOngekiGrade,
	ongekiBadgeColors
} from "@/app/shared/utils/ongeki"

const ONGEKI_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	10: "LUN"
}

const PlatinumStars = function ({ count }: { count: number }) {
	const starUrl = (filled: boolean) => `${CDN}/ongeki/badges/${filled ? "filled" : "base"}/pstar.webp`

	return (
		<div className="flex items-center justify-center gap-0.5">
			{Array.from({ length: 5 }, (_, i) => {
				const filled = i < count
				return (
					<img
						key={i}
						aria-hidden
						className="inline-block size-3.5 object-contain"
						src={starUrl(filled)}
						alt={filled ? "Filled Star" : "Empty Star"}
					/>
				)
			})}
		</div>
	)
}

const ONGEKI_RATING_DENSITY_KEY = "ongeki-rating-density"

export function OngekiRatingFrames() {
	const version = useOngekiVersion()
	const filters = ratingFilters(version || 0)

	const [searchQuery, setSearchQuery] = useState("")
	const [filterValues, setFilterValues] = useState<FilterValues>(() => getDefaults(filters))
	const [density, setDensity] = useState<"list" | "grid">(() => {
		try {
			const saved = localStorage.getItem(ONGEKI_RATING_DENSITY_KEY)
			if (saved === "grid" || saved === "comfortable") return "grid"
			return "list"
		} catch {
			return "list"
		}
	})

	const viewport = useViewportContent({
		grid: { minWidth: 330, minHeight: 214, gap: 14, minCols: 2, maxCols: 4, minRows: 1, maxRows: 5, fallback: 9 },
		table: { rowHeight: 64, headerHeight: 58, minRows: 4, fallback: 10 }
	})

	const activeTab = filterValues.category || "base"
	const isPScoreMode = activeTab === "pscore"
	const isRefresh = (version ?? 8) >= 8

	const { getActiveData, getActiveLoading } = useOngekiRatingData(version || 0, activeTab)

	const data = getActiveData(activeTab)
	const isLoading = getActiveLoading(activeTab)
	const filtered = useFiltering(data || [], filters, searchQuery, filterValues)

	const pageSize = density === "list" ? viewport.listPageSize : viewport.gridPageSize
	const { page, setPage, totalPages, paged } = usePagination(filtered, pageSize, [
		searchQuery,
		filterValues,
		density
	])

	useEffect(() => {
		localStorage.setItem(ONGEKI_RATING_DENSITY_KEY, density)
	}, [density])

	if (!version) {
		return (
			<Container>
				<Header title="Rating" />
				<Body>
					<EmptyState
						icon={<SlidersHorizontalIcon className="h-5 w-5" />}
						title="Set your game version first"
						description="Choose an O.N.G.E.K.I. version in settings to view your rating frames."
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
					items: filtered.map((rating: OngekiRating, index: number) => ({ id: index, title: rating.title || "" })),
					onSelect: setSearchQuery,
					placeholder: "Search rating entries...",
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
					{filtered.length === 0 ? (
						<EmptyState
							icon={<ChartBarIcon className="h-5 w-5" />}
							title="No ratings found"
							description="No rating entries are available for this category yet."
							className="flex-1"
						/>
					) : density === "list" ? (
						<Table className="min-w-[740px]">
							<TableHeader>
								<TableRow>
									<TableHead>Song</TableHead>
									<TableHead className="w-28">Chart</TableHead>
									{isPScoreMode ? (
										<>
											<TableHead className="w-32 text-right">P-Score</TableHead>
											<TableHead className="w-28 text-center">Stars</TableHead>
											<TableHead className="w-28 text-right">P-Rating</TableHead>
										</>
									) : (
										<>
											<TableHead className="w-32">Badges</TableHead>
											<TableHead className="w-36 text-right">Score</TableHead>
											<TableHead className="w-28 text-center">Stars</TableHead>
											<TableHead className="w-24 text-right">Rating</TableHead>
										</>
									)}
								</TableRow>
							</TableHeader>

							<TableBody>
								{paged.map((rating, index) => {
									const score = rating.techScoreMax ?? null
									const diffCode = rating.chartId != null ? ONGEKI_SHORT_DIFF[rating.chartId] : undefined
									const calculatedRating =
										rating.level != null && score != null
											? isRefresh
												? calculateOngekiGekForceRating(
														rating.level,
														score,
														rating.isFullCombo ?? 0,
														rating.isAllBreake ?? 0,
														rating.isFullBell ?? 0
													) / 1000
												: calculateOngekiRating(rating.level, score) / 100
											: null

									const calculatedPlatinumRating =
										rating.level != null && rating.platinumScoreStar != null
											? calculateOngekiPlatinumRating(rating.level, rating.platinumScoreStar) / 1000
											: null

									return (
										<TableRow key={`${rating.musicId ?? index}-${rating.chartId ?? 0}`}>
											<TableCell className="max-w-80">
												<div className="flex items-center gap-3">
													<img
														src={`${CDN}/ongeki/jacket/${rating.jacketPath}`}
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
														ongekiBadgeColors(rating.chartId ?? 0)
													)}
												>
													{diffCode && <span className="opacity-80">{diffCode}</span>}
													{formatLevel(rating.level)}
												</span>
											</TableCell>

											{isPScoreMode ? (
												<>
													<TableCell className="font-display text-on-surface text-right text-[15px] font-bold tracking-tight tabular-nums">
														{rating.platinumScoreMax == null ? (
															<span className="text-on-surface-variant">-</span>
														) : (
															rating.platinumScoreMax.toLocaleString()
														)}
													</TableCell>
													<TableCell className="text-center">
														<PlatinumStars count={rating.platinumScoreStar ?? 0} />
													</TableCell>
													<TableCell className="font-display text-right text-sm font-bold tabular-nums">
														{calculatedPlatinumRating == null ? (
															<span className="text-on-surface-variant">-</span>
														) : (
															<OngekiRatingColors rating={calculatedPlatinumRating} version={0} decimals={3} />
														)}
													</TableCell>
												</>
											) : (
												<>
													<TableCell>
														{score == null ? (
															<span className="text-on-surface-variant">-</span>
														) : (
															<OngekiAchievementBadges
																isFullCombo={rating.isFullCombo ?? 0}
																isAllBreak={rating.isAllBreake ?? 0}
																isFullBell={rating.isFullBell ?? 0}
																techScore={score}
															/>
														)}
													</TableCell>
													<TableCell className="text-right">
														{score == null ? (
															<span className="text-on-surface-variant">-</span>
														) : (
															<div className="flex items-baseline justify-end gap-2 tabular-nums">
																<span className="font-display text-on-surface text-[15px] font-bold tracking-tight">
																	{score.toLocaleString()}
																</span>
																<span className="text-on-surface-variant w-8 text-left text-xs font-bold">
																	{getOngekiGrade(score)}
																</span>
															</div>
														)}
													</TableCell>
													<TableCell className="text-center">
														<PlatinumStars count={rating.platinumScoreStar ?? 0} />
													</TableCell>
													<TableCell className="font-display text-right text-sm font-bold tabular-nums">
														{calculatedRating == null ? (
															<span className="text-on-surface-variant">-</span>
														) : (
															<OngekiRatingColors
																rating={calculatedRating}
																version={0}
																decimals={isRefresh ? 3 : 2}
															/>
														)}
													</TableCell>
												</>
											)}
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
							{paged.map((rating: OngekiRating, index: number) => (
								<OngekiRatingInfoCard
									key={`${rating.musicId ?? index}-${rating.chartId ?? 0}`}
									score={rating}
									levelColorBadge={ongekiBadgeColors}
									ongekiVersion={version}
									isRecommend={filterValues.category === "next"}
									activeTab={activeTab}
								/>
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
