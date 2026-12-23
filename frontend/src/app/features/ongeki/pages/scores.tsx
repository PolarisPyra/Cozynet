import { useMemo } from "react"

import { MusicNotesSimpleIcon, SlidersHorizontalIcon } from "@phosphor-icons/react"

import { OngekiKamaiImportDialog } from "@/app/features/ongeki/components/kamai-import-dialog"
import { OngekiScoreGrid } from "@/app/features/ongeki/components/scores/score-grid"
import { OngekiScoreTable } from "@/app/features/ongeki/components/scores/score-table"
import { scoreFilters, useOngekiScoreExporter, useOngekiScores, useOngekiVersion } from "@/app/features/ongeki/hooks"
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

const ONGEKI_SCORES_DENSITY_KEY = "ongeki-scores-density"

export function OngekiScorePage() {
	const version = useOngekiVersion()
	const { data: scores, isLoading } = useOngekiScores()
	const { refetch: fetchExport } = useOngekiScoreExporter()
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
		storageKey: ONGEKI_SCORES_DENSITY_KEY,
		listPageSize: viewport.listPageSize,
		gridPageSize: viewport.gridPageSize
	})

	const searchItems = useMemo(
		() => (scores || []).map(score => ({ id: score.id, title: score.title || "" })),
		[scores]
	)

	const handleExport = async () => {
		const result = await fetchExport()
		await exportToJson(result.data, {
			filename: `ongeki_kamai_export_${new Date().toISOString().split("T")[0]}.json`,
			onStart: () => setIsExporting(true),
			onComplete: () => setIsExporting(false)
		})
	}

	if (!version) {
		return (
			<Container>
				<Header title="Scores" />
				<Body>
					<EmptyState
						icon={<SlidersHorizontalIcon className="h-5 w-5" />}
						title="Set your game version first"
						description="Choose an O.N.G.E.K.I. version in settings to view your score history."
						className="flex-1"
					/>
				</Body>
			</Container>
		)
	}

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
				actions={
					<KamaiSyncButtons
						onExport={handleExport}
						isExporting={isExporting}
						importDialog={<OngekiKamaiImportDialog existingScores={scores || []} />}
					/>
				}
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
							icon={<MusicNotesSimpleIcon className="h-5 w-5" />}
							title={hasActiveFilters ? "No scores match your filters" : "No scores recorded yet"}
							description={
								hasActiveFilters
									? "Try adjusting or clearing your active filters."
									: "Play O.N.G.E.K.I. on a connected cabinet or import records from Kamaitachi."
							}
							className="flex-1"
						/>
					) : density === "list" ? (
						<OngekiScoreTable scores={paged} version={version} />
					) : (
						<OngekiScoreGrid scores={paged} version={version} gridStyle={viewport.gridStyle} />
					)}
				</div>

				<div className="shrink-0">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>
		</Container>
	)
}
