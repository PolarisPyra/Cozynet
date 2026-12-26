import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
	CheckIcon,
	LockSimpleIcon,
	LockSimpleOpenIcon,
	MagnifyingGlassIcon,
	SparkleIcon,
	XIcon
} from "@phosphor-icons/react"

import { Pagination } from "@/app/shared/components/common/pagination"
import { SlidingIndicator } from "@/components/primitives/sliding-indicator"
import { cn } from "@/app/shared/utils"

export type UserboxMediaVariant = "square" | "wide" | "video"

export interface UserboxCatalogItem {
	id: number
	name: string
	imageUrl?: string
	locked?: boolean
	subtitle?: string
}

interface UserboxCatalogProps<T extends UserboxCatalogItem = UserboxCatalogItem> {
	items: T[]
	equippedId?: number | number[] | null
	previewId?: number | number[] | null
	lockedFilter: boolean | null
	onLockedFilterChange: (value: boolean | null) => void
	onSelect: (id: number) => void
	onUnlock?: (id: number) => void
	isUnlocking?: boolean
	isLoading?: boolean
	mediaVariant?: UserboxMediaVariant
	pageSize?: number
	searchPlaceholder?: string
	emptyTitle?: string
	extraControls?: ReactNode
	renderMedia?: (item: T, state: { isLocked: boolean }) => ReactNode
	resetKey?: string | number
}

const FALLBACK_GRID_CLASS: Record<UserboxMediaVariant, string> = {
	square: "grid-cols-2 sm:grid-cols-4 md:grid-cols-5",
	wide: "grid-cols-1 sm:grid-cols-2",
	video: "grid-cols-1 sm:grid-cols-2"
}

const FALLBACK_MEDIA_CLASS: Record<UserboxMediaVariant, string> = {
	square: "h-24 p-2",
	wide: "h-16 px-2.5 py-2",
	video: "aspect-video p-1.5"
}

const TARGET_CARD_SIZE: Record<
	UserboxMediaVariant,
	{ width: number; height: number; minCols: number; maxCols: number; minRows: number; maxRows: number }
> = {
	square: { width: 176, height: 168, minCols: 3, maxCols: 8, minRows: 2, maxRows: 5 },
	wide: { width: 320, height: 118, minCols: 2, maxCols: 5, minRows: 3, maxRows: 6 },
	video: { width: 296, height: 196, minCols: 2, maxCols: 5, minRows: 2, maxRows: 4 }
}

const DEFAULT_PAGE_SIZE: Record<UserboxMediaVariant, number> = {
	square: 24,
	wide: 16,
	video: 12
}

const LOCK_FILTERS: Array<{ key: "all" | "unlocked" | "locked"; label: string; value: boolean | null }> = [
	{ key: "all", label: "All", value: null },
	{ key: "unlocked", label: "Unlocked", value: false },
	{ key: "locked", label: "Locked", value: true }
]

function CatalogImage({
	src,
	alt,
	mediaVariant,
	isLocked
}: {
	src?: string
	alt: string
	mediaVariant: UserboxMediaVariant
	isLocked: boolean
}) {
	const [failed, setFailed] = useState(false)

	useEffect(() => {
		setFailed(false)
	}, [src])

	if (!src || failed) {
		return <span className="text-on-surface-variant truncate px-2 text-xs font-medium opacity-50">No preview</span>
	}

	return (
		<img
			src={src}
			alt={alt}
			loading="lazy"
			onError={() => setFailed(true)}
			className={cn(
				"max-h-full max-w-full object-contain transition-transform duration-200",
				mediaVariant === "video" && "rounded-[10px]",
				!isLocked && "group-hover:scale-[1.05]",
				isLocked && "opacity-50 grayscale-[25%]"
			)}
		/>
	)
}

export function UserboxCatalog<T extends UserboxCatalogItem = UserboxCatalogItem>({
	items,
	equippedId,
	previewId,
	lockedFilter,
	onLockedFilterChange,
	onSelect,
	onUnlock,
	isUnlocking = false,
	isLoading = false,
	mediaVariant = "square",
	pageSize,
	searchPlaceholder = "Search items...",
	emptyTitle = "No items match your filters",
	extraControls,
	renderMedia,
	resetKey
}: UserboxCatalogProps<T>) {
	const [searchQuery, setSearchQuery] = useState("")
	const [page, setPage] = useState(1)
	const [gridAreaEl, setGridAreaEl] = useState<HTMLDivElement | null>(null)
	const [gridLayout, setGridLayout] = useState<{ cols: number; rows: number } | null>(null)
	const lockFilterRef = useRef<HTMLDivElement>(null)

	const gridAreaRef = useCallback((node: HTMLDivElement | null) => {
		setGridAreaEl(node)
	}, [])

	useEffect(() => {
		if (!gridAreaEl) return

		const computeLayout = (width: number, height: number) => {
			if (window.innerWidth < 1024 || width < 300 || height < 200) {
				setGridLayout(prev => (prev === null ? prev : null))
				return
			}

			const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
			const remScale = rootFontSize / 16
			const spec = TARGET_CARD_SIZE[mediaVariant]
			const gap = 12 * remScale
			const cardW = spec.width * remScale
			const cardH = spec.height * remScale
			const cols = Math.max(
				spec.minCols,
				Math.min(spec.maxCols, Math.floor((width + gap) / (cardW + gap)))
			)
			const rows = Math.max(
				spec.minRows,
				Math.min(spec.maxRows, Math.floor((height + gap) / (cardH + gap)))
			)

			setGridLayout(prev => (prev && prev.cols === cols && prev.rows === rows ? prev : { cols, rows }))
		}

		let rafId = 0
		let pendingWidth = 0
		let pendingHeight = 0

		const flush = () => {
			rafId = 0
			computeLayout(pendingWidth, pendingHeight)
		}

		const initialRect = gridAreaEl.getBoundingClientRect()
		computeLayout(initialRect.width, initialRect.height)

		const observer = new ResizeObserver(entries => {
			const entry = entries[0]
			if (!entry) return
			pendingWidth = entry.contentRect.width
			pendingHeight = entry.contentRect.height
			if (rafId) return
			rafId = requestAnimationFrame(flush)
		})

		observer.observe(gridAreaEl)
		return () => {
			if (rafId) cancelAnimationFrame(rafId)
			observer.disconnect()
		}
	}, [gridAreaEl, mediaVariant])

	const resolvedPageSize = pageSize ?? (gridLayout ? gridLayout.cols * gridLayout.rows : DEFAULT_PAGE_SIZE[mediaVariant])

	const filteredItems = useMemo(() => {
		const trimmed = searchQuery.trim().toLowerCase()
		if (!trimmed) return items
		return items.filter(
			item =>
				item.name.toLowerCase().includes(trimmed) ||
				(item.subtitle && item.subtitle.toLowerCase().includes(trimmed))
		)
	}, [items, searchQuery])

	useEffect(() => {
		setPage(1)
	}, [searchQuery, lockedFilter, resetKey])

	const totalPages = Math.max(1, Math.ceil(filteredItems.length / resolvedPageSize))
	const safePage = Math.min(page, totalPages)

	const paginatedItems = useMemo(() => {
		const start = (safePage - 1) * resolvedPageSize
		return filteredItems.slice(start, start + resolvedPageSize)
	}, [filteredItems, safePage, resolvedPageSize])

	const hasActiveFilters = searchQuery.trim().length > 0 || lockedFilter !== null

	const desktopGridStyle = gridLayout
		? {
				gridTemplateColumns: `repeat(${gridLayout.cols}, minmax(0, 1fr))`,
				gridTemplateRows: `repeat(${gridLayout.rows}, minmax(0, 1fr))`
			}
		: undefined

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3.5">
			{/* M3 Expressive Catalog Control Bar */}
			<div className="bg-surface-container-low flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-[22px] p-2.5">
				<div className="relative w-full min-w-0 sm:w-auto sm:min-w-[13rem] sm:flex-1 sm:max-w-sm">
					<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2" />
					<input
						type="text"
						value={searchQuery}
						onChange={e => setSearchQuery(e.target.value)}
						placeholder={searchPlaceholder}
						className="bg-surface-container-high/80 text-on-surface placeholder:text-on-surface-variant h-9 w-full rounded-full pr-9 pl-10 text-sm outline-none"
					/>
					{searchQuery && (
						<button
							type="button"
							onClick={() => setSearchQuery("")}
							aria-label="Clear search"
							className="text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface absolute top-1/2 right-2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full transition-colors"
						>
							<XIcon className="size-4" />
						</button>
					)}
				</div>

				<div className="flex flex-wrap items-center gap-2">
					{extraControls}

					<div
						ref={lockFilterRef}
						role="group"
						aria-label="Filter by unlock status"
						className="bg-surface-container-high relative inline-flex items-center gap-0.5 rounded-full p-1"
					>
						<SlidingIndicator containerRef={lockFilterRef} activeKey={String(lockedFilter)} />
						{LOCK_FILTERS.map(option => {
							const active = lockedFilter === option.value
							return (
								<button
									key={option.key}
									type="button"
									aria-pressed={active}
									onClick={() => onLockedFilterChange(option.value)}
									className={cn(
										"relative z-10 inline-flex h-7 cursor-pointer items-center justify-center rounded-full px-3 text-xs font-semibold transition-colors duration-200 outline-none select-none",
										active
											? "text-on-primary"
											: "text-on-surface-variant hover:bg-surface-container/60 hover:text-on-surface"
									)}
								>
									{option.label}
								</button>
							)
						})}
					</div>

					<span className="bg-surface-container-high text-on-surface-variant inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold tabular-nums">
						{filteredItems.length} {filteredItems.length === 1 ? "item" : "items"}
					</span>
				</div>
			</div>

			{/* Viewport-Fitted Catalog Grid Area */}
			<div ref={gridAreaRef} className="flex min-h-0 flex-1 flex-col">
				{isLoading ? (
					<div
						style={desktopGridStyle}
						className={cn("grid min-h-0 flex-1 gap-3", !gridLayout && FALLBACK_GRID_CLASS[mediaVariant])}
					>
						{Array.from({ length: resolvedPageSize }).map((_, index) => (
							<div key={index} className="bg-surface-container-low flex min-h-0 flex-col gap-2 rounded-[20px] p-2">
								<div
									className={cn(
										"bg-surface-container-high min-h-0 flex-1 animate-pulse rounded-[14px]",
										!gridLayout && FALLBACK_MEDIA_CLASS[mediaVariant]
									)}
								/>
								<div className="bg-surface-container-high mx-1 h-4 w-3/4 shrink-0 animate-pulse rounded-full" />
							</div>
						))}
					</div>
				) : paginatedItems.length === 0 ? (
					<div className="bg-surface-container-low flex flex-1 flex-col items-center justify-center gap-3 rounded-[24px] px-6 py-12 text-center">
						<p className="font-display text-on-surface text-base font-bold tracking-tight">{emptyTitle}</p>
						<p className="text-on-surface-variant max-w-sm text-xs leading-relaxed">
							{hasActiveFilters
								? "Try clearing your search term or switching back to all items."
								: "There are no items available in this category yet."}
						</p>
						{hasActiveFilters && (
							<button
								type="button"
								onClick={() => {
									setSearchQuery("")
									onLockedFilterChange(null)
								}}
								className="m3-spring-fast bg-primary text-on-primary mt-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
							>
								Reset filters
							</button>
						)}
					</div>
				) : (
					<div
						style={desktopGridStyle}
						className={cn("grid min-h-0 flex-1 gap-3", !gridLayout && FALLBACK_GRID_CLASS[mediaVariant])}
					>
						{paginatedItems.map(item => {
							const isPreviewed = Array.isArray(previewId)
								? previewId.includes(item.id)
								: previewId != null && previewId === item.id
							const isEquipped = Array.isArray(equippedId)
								? equippedId.includes(item.id)
								: equippedId != null && equippedId === item.id
							const isLocked = Boolean(item.locked)

							return (
								<div
									key={item.id}
									role="button"
									tabIndex={isLocked ? -1 : 0}
									aria-pressed={isPreviewed || (isEquipped && previewId == null)}
									onClick={() => {
										if (!isLocked) onSelect(item.id)
									}}
									onKeyDown={e => {
										if (!isLocked && (e.key === "Enter" || e.key === " ")) {
											e.preventDefault()
											onSelect(item.id)
										}
									}}
									className={cn(
										"group m3-spring-fast relative flex h-full min-h-0 min-w-0 flex-col gap-2 rounded-[20px] p-2 text-left outline-none",
										isPreviewed
											? "bg-secondary-container text-on-secondary-container"
											: isEquipped
												? "bg-surface-container-high text-on-surface"
												: isLocked
													? "bg-surface-container-low/85 text-on-surface"
													: "bg-surface-container-low hover:bg-surface-container text-on-surface cursor-pointer"
									)}
								>
									{/* Flat Clean Artwork Preview Frame */}
									<div
										className={cn(
											"relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-[14px] p-2",
											isPreviewed
												? "bg-surface-container-lowest dark:bg-surface-container-high"
												: isEquipped
													? "bg-surface-container-lowest dark:bg-surface-container-high"
													: "bg-surface-container-lowest dark:bg-surface-container-high/75",
											!gridLayout && FALLBACK_MEDIA_CLASS[mediaVariant]
										)}
									>
										{renderMedia ? (
											<div className="flex h-full w-full items-center justify-center">
												{renderMedia(item, { isLocked })}
											</div>
										) : (
											<CatalogImage
												src={item.imageUrl}
												alt={item.name}
												mediaVariant={mediaVariant}
												isLocked={isLocked}
											/>
										)}

										{/* Crisp Status Indicator */}
										{isPreviewed ? (
											<span
												title="Previewing unsaved selection"
												className="bg-primary text-on-primary absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold"
											>
												<SparkleIcon className="size-2.5" />
												New
											</span>
										) : isEquipped ? (
											<span
												title="Currently equipped"
												className="bg-primary text-on-primary absolute top-1.5 right-1.5 inline-flex size-5 items-center justify-center rounded-full"
											>
												<CheckIcon weight="bold" className="size-3.5" />
											</span>
										) : isLocked ? (
											<span
												title="Locked"
												className="bg-surface-container-highest text-on-surface-variant absolute top-1.5 right-1.5 inline-flex size-5 items-center justify-center rounded-full"
											>
												<LockSimpleIcon className="size-2.5" />
											</span>
										) : null}

										{/* Inline Unlock Action anchored cleanly in frame corner */}
										{isLocked && onUnlock && (
											<button
												type="button"
												disabled={isUnlocking}
												onClick={e => {
													e.stopPropagation()
													onUnlock(item.id)
												}}
												className="m3-spring-fast bg-surface-container-highest text-on-surface hover:bg-primary hover:text-on-primary absolute right-1.5 bottom-1.5 inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[10px] font-bold disabled:opacity-50"
											>
												<LockSimpleOpenIcon className="size-2.5" />
												Unlock
											</button>
										)}
									</div>

									{/* Crisp Title Footer */}
									<div className="flex shrink-0 flex-col justify-center px-1 pb-0.5">
										<p className="text-on-surface truncate text-xs font-semibold leading-tight" title={item.name}>
											{item.name}
										</p>
										{item.subtitle && (
											<p className="text-on-surface-variant mt-0.5 truncate text-[10px] font-medium leading-tight">
												{item.subtitle}
											</p>
										)}
									</div>
								</div>
							)
						})}
					</div>
				)}
			</div>

			<div className="shrink-0">
				<Pagination page={safePage} totalPages={totalPages} onPageChange={setPage} />
			</div>
		</div>
	)
}
