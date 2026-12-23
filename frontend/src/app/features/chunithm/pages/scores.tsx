import { useMemo } from "react"

import { TrophyIcon } from "@phosphor-icons/react"

import { ChunithmKamaiImportDialog } from "@/app/features/chunithm/components/kamai-import-dialog"
import { ChunithmScoreGrid } from "@/app/features/chunithm/components/scores/score-grid"
import { ChunithmScoreTable } from "@/app/features/chunithm/components/scores/score-table"
import { scoreFilters, useChunithmScores, useChunithmVersion, useScoreExporter } from "@/app/features/chunithm/hooks"
import { DensityToggle } from "@/app/shared/components/common/density-toggle"
import Header from "@/app/shared/components/common/header"
import { InlineFilters } from "@/app/shared/components/common/inline-filters"
import { KamaiSyncButtons } from "@/app/shared/components/common/kamai-sync-buttons"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { useScorePageState } from "@/app/shared/hooks/use-score-page-state"
import { useViewportContent } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { exportToJson, useExportState } from "@/app/shared/utils/export-utils"

const CHUNITHM_SCORES_DENSITY_KEY = "scores-density"

export default function ChunithmScorePage() {
	const version = useChunithmVersion()
	const { data: scores, isLoading } = useChunithmScores()
	const { refetch: fetchExport } = useScoreExporter()
	const { isExporting, setIsExporting } = useExportState()

	const viewport = useViewportContent({
		grid: { minWidth: 330, minHeight: 214, gap: 14, minCols: 2, maxCols: 4, minRows: 1, maxRows: 4, fallback: 9 },
		table: { rowHeight: 64, headerHeight: 58, minRows: 4, fallback: 10 }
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
		storageKey: CHUNITHM_SCORES_DENSITY_KEY,
		listPageSize: viewport.listPageSize,
		gridPageSize: viewport.gridPageSize
	})

	const searchItems = useMemo(() => (scores || []).map(score => ({ id: score.id, title: score.title || "" })), [scores])

	const handleExport = async () => {
		const result = await fetchExport()
		await exportToJson(result.data, {
			filename: `chunithm_kamai_export_${new Date().toISOString().split("T")[0]}.json`,
			onStart: () => setIsExporting(true),
			onComplete: () => setIsExporting(false)
		})
	}

	if (isLoading) {
		return (
			<Container>
				<Header title="Scores" />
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
				title="Scores"
				actions={
					<KamaiSyncButtons
						onExport={handleExport}
						isExporting={isExporting}
						importDialog={<ChunithmKamaiImportDialog existingScores={scores || []} />}
					/>
				}
				searchProps={{
					items: searchItems,
					onSelect: setSearchQuery,
					placeholder: "Search scores...",
					emptyMessage: "No scores found.",
					groupLabel: "Scores",
					recentStorageKey: "recent:chunithm:scores"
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
									? "Try adjusting or clearing your active filters."
									: "Play CHUNITHM on a connected cabinet or import records from Kamaitachi."
							}
							className="flex-1"
						/>
					) : density === "list" ? (
						<ChunithmScoreTable scores={paged} version={version} />
					) : (
						<ChunithmScoreGrid scores={paged} version={version} gridStyle={viewport.gridStyle} />
					)}
				</div>

				<div className="shrink-0">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>
		</Container>
	)
}
