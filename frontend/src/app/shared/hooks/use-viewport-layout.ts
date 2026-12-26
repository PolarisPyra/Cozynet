import { type CSSProperties, useCallback, useEffect, useState } from "react"

export interface ViewportGridSpec {
	minWidth: number
	minHeight: number
	gap?: number
	minCols?: number
	maxCols?: number
	minRows?: number
	maxRows?: number
	fallback?: number
}

export interface ViewportTableSpec {
	rowHeight: number
	headerHeight?: number
	rowGap?: number
	maxStretch?: number
	minRows?: number
	maxRows?: number
	fallback?: number
}

export interface UseViewportContentOptions {
	grid?: ViewportGridSpec
	table?: ViewportTableSpec
}

interface ViewportMetrics {
	gridCols: number
	gridRows: number
	tableRows: number
}

const DEFAULT_GRID: Required<ViewportGridSpec> = {
	minWidth: 300,
	minHeight: 200,
	gap: 14,
	minCols: 1,
	maxCols: 4,
	minRows: 1,
	maxRows: 6,
	fallback: 12
}

const DEFAULT_TABLE: Required<ViewportTableSpec> = {
	rowHeight: 60,
	headerHeight: 48,
	rowGap: 5,
	maxStretch: 2,
	minRows: 3,
	maxRows: 60,
	fallback: 10
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

export function useViewportContent(options: UseViewportContentOptions = {}) {
	const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null)
	const [metrics, setMetrics] = useState<ViewportMetrics | null>(null)

	const gMinW = options.grid?.minWidth ?? DEFAULT_GRID.minWidth
	const gMinH = options.grid?.minHeight ?? DEFAULT_GRID.minHeight
	const gGap = options.grid?.gap ?? DEFAULT_GRID.gap
	const gMinCols = options.grid?.minCols ?? DEFAULT_GRID.minCols
	const gMaxCols = options.grid?.maxCols ?? DEFAULT_GRID.maxCols
	const gMinRows = options.grid?.minRows ?? DEFAULT_GRID.minRows
	const gMaxRows = options.grid?.maxRows ?? DEFAULT_GRID.maxRows
	const gFallback = options.grid?.fallback ?? DEFAULT_GRID.fallback

	const tRowH = options.table?.rowHeight ?? DEFAULT_TABLE.rowHeight
	const tHeaderH = options.table?.headerHeight ?? DEFAULT_TABLE.headerHeight
	const tRowGap = options.table?.rowGap ?? DEFAULT_TABLE.rowGap
	const tMaxStretch = options.table?.maxStretch ?? DEFAULT_TABLE.maxStretch
	const tMinRows = options.table?.minRows ?? DEFAULT_TABLE.minRows
	const tMaxRows = options.table?.maxRows ?? DEFAULT_TABLE.maxRows
	const tFallback = options.table?.fallback ?? DEFAULT_TABLE.fallback

	const containerRef = useCallback((node: HTMLDivElement | null) => {
		setContainerEl(node)
	}, [])

	useEffect(() => {
		if (!containerEl) return

		let rafId = 0
		let pendingWidth = 0
		let pendingHeight = 0
		let lastRowHeightVar: string | null = null

		const setRowHeightVar = (value: string | null) => {
			if (value === lastRowHeightVar) return
			lastRowHeightVar = value
			if (value) containerEl.style.setProperty("--table-row-height", value)
			else containerEl.style.removeProperty("--table-row-height")
		}

		const compute = (width: number, height: number) => {
			if (window.innerWidth < 1024 || width < 260 || height < 120) {
				setRowHeightVar(null)
				setMetrics(prev => (prev === null ? prev : null))
				return
			}

			const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
			const remScale = rootFontSize / 16
			const scaledGap = gGap * remScale
			const scaledMinW = gMinW * remScale
			const scaledMinH = gMinH * remScale
			const scaledRowH = tRowH * remScale
			const scaledHeaderH = tHeaderH * remScale

			const wideColBonus = width >= 2300 ? 2 : width >= 1700 ? 1 : 0
			const tallRowBonus = height >= 1200 ? 1 : 0

			const gridCols = clamp(
				Math.floor((width + scaledGap) / (scaledMinW + scaledGap)),
				gMinCols,
				gMaxCols + wideColBonus
			)
			const gridRows = clamp(
				Math.floor((height + scaledGap) / (scaledMinH + scaledGap)),
				gMinRows,
				gMaxRows + tallRowBonus
			)

			const tableOverhead = tHeaderH <= 12 ? Math.ceil(scaledHeaderH) : Math.ceil(scaledHeaderH + 8)
			const availableTableH = Math.max(0, height - tableOverhead)
			const tableRows = clamp(Math.floor(availableTableH / scaledRowH), tMinRows, tMaxRows)

			const minTrHeight = Math.max(36, scaledRowH - tRowGap - 1)
			const rawTrHeight = availableTableH / tableRows - tRowGap
			if (availableTableH >= tableRows * (minTrHeight + tRowGap)) {
				const maxTrHeight = scaledRowH - tRowGap + tMaxStretch
				const fittedTrHeight = Math.floor(Math.min(rawTrHeight, maxTrHeight))
				setRowHeightVar(`${fittedTrHeight}px`)
			} else {
				setRowHeightVar(null)
			}

			setMetrics(prev =>
				prev && prev.gridCols === gridCols && prev.gridRows === gridRows && prev.tableRows === tableRows
					? prev
					: { gridCols, gridRows, tableRows }
			)
		}

		const flush = () => {
			rafId = 0
			compute(pendingWidth, pendingHeight)
		}

		const schedule = (width: number, height: number) => {
			pendingWidth = width
			pendingHeight = height
			if (rafId) return
			rafId = requestAnimationFrame(flush)
		}

		const initialRect = containerEl.getBoundingClientRect()
		compute(initialRect.width, initialRect.height)

		const observer = new ResizeObserver(entries => {
			const entry = entries[0]
			if (!entry) return
			schedule(entry.contentRect.width, entry.contentRect.height)
		})

		observer.observe(containerEl)
		return () => {
			if (rafId) cancelAnimationFrame(rafId)
			observer.disconnect()
			containerEl.style.removeProperty("--table-row-height")
		}
	}, [
		containerEl,
		gMinW,
		gMinH,
		gGap,
		gMinCols,
		gMaxCols,
		gMinRows,
		gMaxRows,
		tRowH,
		tHeaderH,
		tRowGap,
		tMaxStretch,
		tMinRows,
		tMaxRows
	])

	const listPageSize = metrics ? metrics.tableRows : tFallback
	const gridPageSize = metrics ? metrics.gridCols * metrics.gridRows : gFallback
	const gridStyle: CSSProperties | undefined = metrics
		? {
				gridTemplateColumns: `repeat(${metrics.gridCols}, minmax(0, 1fr))`,
				gridTemplateRows: `repeat(${metrics.gridRows}, minmax(0, 1fr))`
			}
		: undefined

	return {
		containerRef,
		listPageSize,
		gridPageSize,
		gridStyle,
		cols: metrics?.gridCols ?? null,
		rows: metrics?.gridRows ?? null,
		isDesktopFitted: metrics !== null
	}
}

export function useViewportTable(table: ViewportTableSpec) {
	const { containerRef, listPageSize, isDesktopFitted } = useViewportContent({ table })
	return { containerRef, pageSize: listPageSize, isDesktopFitted }
}

export function useViewportGrid(grid: ViewportGridSpec) {
	const { containerRef, gridPageSize, gridStyle, cols, rows, isDesktopFitted } = useViewportContent({ grid })
	return { containerRef, pageSize: gridPageSize, gridStyle, cols, rows, isDesktopFitted }
}
