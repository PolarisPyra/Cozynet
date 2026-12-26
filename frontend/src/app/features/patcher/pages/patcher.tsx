import { useCallback, useEffect, useMemo, useState } from "react"

import {
	ArrowLeftIcon,
	FileCodeIcon,
	InfoIcon,
	MagnifyingGlassIcon,
	PuzzlePieceIcon,
	WarningCircleIcon
} from "@/components/icons"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import Header from "@/app/shared/components/common/header"
import { PageLoader } from "@/app/shared/components/common/page-loader"
import { Pagination } from "@/app/shared/components/common/pagination"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"
import { Button } from "@/components/primitives/button"
import { Input } from "@/components/primitives/input"
import { Tabs, TabsList, TabsTrigger } from "@/components/primitives/tabs"

import { PatchContainerPanel } from "../components/patch-container-panel"
import { PATCHER_CATALOG, loadPatcherDefinition } from "../data/catalog"
import type { PatchModValue, PatcherCatalogEntry, PatcherCategory, PatcherGameDefinition } from "../types"
import {
	type ContainerSessionState,
	buildSessionForContainer,
	checkUnpackedExecutable,
	readPatchValues,
	validatePatcher
} from "../utils/engine"

type CategoryFilter = "all" | PatcherCategory

function CatalogCard({ entry }: { entry: PatcherCatalogEntry }) {
	return (
		<Link
			to={`/tools/patcher/${entry.id}`}
			className="group m3-state-layer m3-spring-fast bg-surface-container hover:bg-surface-container-high focus-visible:ring-primary flex h-full min-h-0 flex-col justify-between gap-3 overflow-hidden rounded-[24px] p-4 outline-none focus-visible:ring-2"
		>
			<div className="flex min-w-0 items-start gap-3">
				<div className="bg-surface-container-low border-outline-variant/60 shadow-m3-1 flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[16px] border">
					{entry.image ? (
						<img
							src={entry.image}
							alt={entry.title}
							loading="lazy"
							className="h-full w-full object-cover"
						/>
					) : (
						<PuzzlePieceIcon className="text-on-surface-variant size-7 shrink-0" />
					)}
				</div>

				<div className="min-w-0 flex-1">
					<div className="flex items-start justify-between gap-2">
						<h2 className="font-display text-on-surface truncate text-sm leading-snug font-semibold tracking-tight">
							{entry.title}
						</h2>
						<span className="bg-secondary-container text-on-secondary-container inline-flex h-6 shrink-0 items-center justify-center rounded-full px-2.5 text-[11px] leading-none font-semibold tabular-nums">
							{entry.patchCount} {entry.patchCount === 1 ? "patch" : "patches"}
						</span>
					</div>

					<p className="text-on-surface-variant mt-1 text-xs tabular-nums">
						{entry.versionCount} {entry.versionCount === 1 ? "version" : "versions"} supported
					</p>
				</div>
			</div>

			<div className="flex min-w-0 flex-wrap gap-1.5">
				{entry.filenames.map(fname => (
					<span
						key={fname}
						className="bg-surface-container-highest text-on-surface-variant inline-flex h-6 max-w-full items-center justify-center rounded-full px-2.5 font-mono text-[11px] font-medium"
					>
						<span className="truncate leading-snug">{fname}</span>
					</span>
				))}
			</div>
		</Link>
	)
}

function PatcherCatalogView() {
	const navigate = useNavigate()
	const [category, setCategory] = useState<CategoryFilter>("all")
	const [query, setQuery] = useState("")

	const searchItems = useMemo(
		() =>
			PATCHER_CATALOG.map(entry => ({
				id: entry.id,
				title: `${entry.title} (${entry.filenames.join(", ")})`
			})),
		[]
	)

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase()
		return PATCHER_CATALOG.filter(item => {
			if (category !== "all" && item.category !== category) return false
			if (!q) return true
			const haystack = `${item.title} ${item.filenames.join(" ")}`.toLowerCase()
			return haystack.includes(q)
		})
	}, [category, query])

	const { containerRef, pageSize, gridStyle } = useViewportGrid({
		minWidth: 270,
		minHeight: 168,
		gap: 14,
		minCols: 2,
		maxCols: 5,
		minRows: 2,
		maxRows: 5,
		fallback: 12
	})

	const { page, setPage, totalPages, paged } = usePagination(filtered, pageSize, [category, query])
	const hasActiveFilters = category !== "all" || query.trim().length > 0

	return (
		<Container>
			<Header
				title="Web Patcher"
				searchProps={{
					items: searchItems,
					onSelect: (_value, item) => {
						if (item) navigate(`/tools/patcher/${item.id}`)
					},
					placeholder: "Jump to a patcher...",
					emptyMessage: "No matching patchers.",
					groupLabel: "Patchers",
					recentStorageKey: "patcher-recent"
				}}
			/>

			<Body size="wide" className="gap-3.5">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
					<Tabs
						value={category}
						onValueChange={next => setCategory(next as CategoryFilter)}
						className="shrink-0 gap-0"
					>
						<TabsList
							aria-label="Patcher category"
							className="bg-surface-container inline-grid h-9 grid-cols-3"
						>
							<TabsTrigger value="all" className="w-full px-3.5 text-xs">
								All
							</TabsTrigger>
							<TabsTrigger value="chunithm" className="w-full px-3.5 text-xs">
								CHUNITHM
							</TabsTrigger>
							<TabsTrigger value="other" className="w-full px-3.5 text-xs">
								Other
							</TabsTrigger>
						</TabsList>
					</Tabs>

					<div className="flex flex-wrap items-center gap-2">
						<div className="relative w-full sm:w-60">
							<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-4 shrink-0 -translate-y-1/2" />
							<Input
								type="search"
								value={query}
								onChange={e => setQuery(e.target.value)}
								placeholder="Filter games or binaries..."
								className="h-9 rounded-full pl-9 text-xs"
							/>
						</div>

						{hasActiveFilters && (
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => {
									setCategory("all")
									setQuery("")
								}}
								className="h-9 px-3 text-xs"
							>
								<span className="leading-none">Clear</span>
							</Button>
						)}
					</div>
				</div>

				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					{filtered.length === 0 ? (
						<EmptyState
							icon={<PuzzlePieceIcon />}
							title="No patchers found"
							description="Try clearing your category or search filter."
							action={
								<Button
									type="button"
									variant="tonal"
									onClick={() => {
										setCategory("all")
										setQuery("")
									}}
								>
									<span className="leading-none">Reset filters</span>
								</Button>
							}
							className="flex-1"
						/>
					) : (
						<div
							className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
							style={gridStyle}
						>
							{paged.map(entry => (
								<CatalogCard key={entry.id} entry={entry} />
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

function PatcherWorkspaceView({ gameId }: { gameId: string }) {
	const navigate = useNavigate()

	const [definition, setDefinition] = useState<PatcherGameDefinition | null>(null)
	const [isLoading, setIsLoading] = useState(true)
	const [activeContainerIdx, setActiveContainerIdx] = useState(0)
	const [sessions, setSessions] = useState<Record<number, ContainerSessionState | null>>({})

	useEffect(() => {
		let cancelled = false

		loadPatcherDefinition(gameId)
			.then(def => {
				if (!cancelled) {
					setDefinition(def)
					setIsLoading(false)
				}
			})
			.catch(() => {
				if (!cancelled) {
					setDefinition(null)
					setIsLoading(false)
				}
			})

		return () => {
			cancelled = true
		}
	}, [gameId])

	const handleLoadFile = useCallback(
		async (containerIndex: number, file: File) => {
			if (!definition) return
			try {
				const arrayBuffer = await file.arrayBuffer()
				const bytes = new Uint8Array(arrayBuffer)
				const crackProofError = checkUnpackedExecutable(bytes)

				if (crackProofError) {
					const target = definition.containers[containerIndex]
					setSessions(prev => ({
						...prev,
						[containerIndex]: buildSessionForContainer(target, file.name, bytes, [], crackProofError)
					}))
					toast.error(crackProofError)
					return
				}

				const activeTarget = definition.containers[containerIndex]
				const activeValidations = activeTarget.patchers.map(p => validatePatcher(p, bytes))

				// If the active container has a 100% match, use it directly
				if (activeValidations.some(v => v.isFullMatch)) {
					const session = buildSessionForContainer(activeTarget, file.name, bytes, activeValidations)
					setSessions(prev => ({ ...prev, [containerIndex]: session }))
					const matched = activeTarget.patchers[session.selectedPatcherIndex ?? 0]
					toast.success(`Loaded ${matched.filename} (${matched.description})`)
					return
				}

				// Otherwise, check if another target container in this game is a 100% match and auto-switch
				for (let otherIdx = 0; otherIdx < definition.containers.length; otherIdx++) {
					if (otherIdx === containerIndex) continue
					const otherTarget = definition.containers[otherIdx]
					const otherValidations = otherTarget.patchers.map(p => validatePatcher(p, bytes))
					if (otherValidations.some(v => v.isFullMatch)) {
						const session = buildSessionForContainer(otherTarget, file.name, bytes, otherValidations)
						setSessions(prev => ({ ...prev, [otherIdx]: session }))
						setActiveContainerIdx(otherIdx)
						const matched = otherTarget.patchers[session.selectedPatcherIndex ?? 0]
						toast.success(`Matched ${matched.filename} (${matched.description})`)
						return
					}
				}

				// Fall back to showing partial match percentages on the current container
				const session = buildSessionForContainer(activeTarget, file.name, bytes, activeValidations)
				setSessions(prev => ({ ...prev, [containerIndex]: session }))
				toast.warning("No patch set was a 100% match. You can inspect percentages or force load a version.")
			} catch {
				toast.error("Failed to read file")
			}
		},
		[definition]
	)

	const handleForceLoad = useCallback(
		(containerIndex: number, patcherIndex: number) => {
			if (!definition) return
			setSessions(prev => {
				const existing = prev[containerIndex]
				if (!existing) return prev
				const patcher = definition.containers[containerIndex]?.patchers[patcherIndex]
				if (!patcher) return prev
				const initial = readPatchValues(patcher, existing.buffer)
				return {
					...prev,
					[containerIndex]: {
						...existing,
						selectedPatcherIndex: patcherIndex,
						forcedLoad: true,
						values: initial.map(v => ({ ...v })),
						initialValues: initial
					}
				}
			})
		},
		[definition]
	)

	const handleUpdateValue = useCallback((containerIndex: number, modIndex: number, next: PatchModValue) => {
		setSessions(prev => {
			const existing = prev[containerIndex]
			if (!existing) return prev
			const nextValues = existing.values.slice()
			nextValues[modIndex] = next
			return {
				...prev,
				[containerIndex]: { ...existing, values: nextValues }
			}
		})
	}, [])

	const handleRevert = useCallback((containerIndex: number) => {
		setSessions(prev => {
			const existing = prev[containerIndex]
			if (!existing) return prev
			return {
				...prev,
				[containerIndex]: {
					...existing,
					values: existing.initialValues.map(v => ({ ...v }))
				}
			}
		})
		toast.info("Reverted patches to loaded file state")
	}, [])

	const handleClear = useCallback((containerIndex: number) => {
		setSessions(prev => ({ ...prev, [containerIndex]: null }))
	}, [])

	const backAction = (
		<Button type="button" variant="tonal" size="sm" onClick={() => navigate("/tools/patcher")} className="h-9 text-xs">
			<ArrowLeftIcon className="size-4 shrink-0" />
			<span className="leading-none">All Patchers</span>
		</Button>
	)

	if (isLoading) {
		return (
			<Container>
				<Header title="Web Patcher" actions={backAction} />
				<PageLoader />
			</Container>
		)
	}

	if (!definition) {
		return (
			<Container>
				<Header title="Web Patcher" actions={backAction} />
				<Body size="wide">
					<EmptyState
						icon={<PuzzlePieceIcon />}
						title="Patcher not found"
						description={`No patcher definition exists for "${gameId}".`}
						action={
							<Button asChild variant="tonal">
								<Link to="/tools/patcher">Back to Patcher Catalog</Link>
							</Button>
						}
						className="flex-1"
					/>
				</Body>
			</Container>
		)
	}

	const activeContainer = definition.containers[activeContainerIdx] ?? definition.containers[0]

	return (
		<Container>
			<Header title={definition.title} actions={backAction} />

			<Body size="wide" className="gap-3.5">
				{/* Optional game notes / warnings */}
				{definition.notes && definition.notes.length > 0 && (
					<div
						className={cn(
							"mx-auto grid w-full max-w-4xl shrink-0 grid-cols-1 gap-3",
							definition.notes.length > 1 && "lg:grid-cols-2"
						)}
					>
						{definition.notes.map(note => (
							<div
								key={note.title}
								className={cn(
									"flex items-center gap-3 rounded-[20px] px-4 py-3 text-xs leading-snug",
									note.tone === "warning"
										? "bg-tone-warning text-on-tone-warning"
										: "bg-secondary-container text-on-secondary-container"
								)}
							>
								{note.tone === "warning" ? (
									<WarningCircleIcon weight="bold" className="size-4 shrink-0" />
								) : (
									<InfoIcon weight="bold" className="size-4 shrink-0" />
								)}
								<div className="min-w-0">
									<div className="font-display text-xs leading-tight font-semibold">{note.title}</div>
									<p className="mt-0.5 opacity-90">{note.body}</p>
								</div>
							</div>
						))}
					</div>
				)}

				{/* Target Binary Switcher when game has multiple files */}
				{definition.containers.length > 1 && (
					<div className="mx-auto flex w-full max-w-4xl shrink-0 flex-wrap items-center justify-center gap-3">
						<Tabs
							value={String(activeContainerIdx)}
							onValueChange={next => setActiveContainerIdx(Number(next))}
							className="max-w-full shrink-0 gap-0"
						>
							<TabsList
								aria-label="Target binary"
								className="bg-surface-container inline-grid h-9 max-w-full overflow-x-auto"
								style={{
									gridTemplateColumns: `repeat(${definition.containers.length}, minmax(0, 1fr))`
								}}
							>
								{definition.containers.map((cont, idx) => {
									const hasLoaded = Boolean(sessions[idx] && sessions[idx]?.selectedPatcherIndex !== null)
									return (
										<TabsTrigger
											key={`${cont.filenames.join(",")}-${idx}`}
											value={String(idx)}
											className="w-full gap-1.5 px-3.5 font-mono text-xs"
										>
											<FileCodeIcon className="size-3.5 shrink-0" />
											<span className="truncate leading-snug">{cont.filenames.join(", ")}</span>
											{hasLoaded && (
												<span
													className={cn(
														"size-1.5 shrink-0 rounded-full",
														activeContainerIdx === idx ? "bg-on-primary" : "bg-primary"
													)}
												/>
											)}
										</TabsTrigger>
									)
								})}
							</TabsList>
						</Tabs>
					</div>
				)}

				{activeContainer && (
					<PatchContainerPanel
						key={`${definition.id}-${activeContainerIdx}`}
						container={activeContainer}
						session={sessions[activeContainerIdx] ?? null}
						onLoadFile={file => void handleLoadFile(activeContainerIdx, file)}
						onForceLoad={patcherIdx => handleForceLoad(activeContainerIdx, patcherIdx)}
						onUpdateValue={(modIdx, next) => handleUpdateValue(activeContainerIdx, modIdx, next)}
						onRevert={() => handleRevert(activeContainerIdx)}
						onClear={() => handleClear(activeContainerIdx)}
					/>
				)}
			</Body>
		</Container>
	)
}

export default function PatcherPage() {
	const { gameId } = useParams<{ gameId?: string }>()
	if (gameId) {
		return <PatcherWorkspaceView key={gameId} gameId={gameId} />
	}
	return <PatcherCatalogView />
}
