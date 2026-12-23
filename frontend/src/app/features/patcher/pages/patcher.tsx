import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
	ArrowLeftIcon,
	FileCodeIcon,
	InfoIcon,
	PuzzlePieceIcon,
	WarningCircleIcon
} from "@phosphor-icons/react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import Header from "@/app/shared/components/common/header"
import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"

import {
	type ContainerSessionState,
	PatchContainerPanel,
	buildSessionForContainer
} from "../components/patch-container-panel"
import { PATCHER_CATALOG, loadPatcherDefinition } from "../data/catalog"
import type { PatchModValue, PatcherCatalogEntry, PatcherCategory, PatcherGameDefinition } from "../types"
import { checkUnpackedExecutable, readPatchValues, validatePatcher } from "../utils/engine"

type CategoryFilter = "all" | PatcherCategory

function CatalogCard({ entry }: { entry: PatcherCatalogEntry }) {
	return (
		<Link
			to={`/tools/patcher/${entry.id}`}
			className="group m3-spring-fast bg-surface-container-low hover:bg-surface-container flex flex-col overflow-hidden rounded-[28px] outline-none focus-visible:ring-2 focus-visible:ring-primary"
		>
			<div className="relative flex h-36 w-full items-center justify-center px-3 pt-4 pb-2">
				<span className="bg-surface-container-high/85 text-on-surface-variant group-hover:bg-surface-container-highest absolute top-3 left-3 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors">
					{entry.patchCount} {entry.patchCount === 1 ? "patch" : "patches"}
				</span>

				<div className="bg-surface-container-lowest/90 ring-on-surface/10 flex size-[92px] items-center justify-center overflow-hidden rounded-[24px] shadow-md ring-1 dark:ring-white/15">
					{entry.image ? (
						<img
							src={entry.image}
							alt={entry.title}
							loading="lazy"
							className="h-full w-full object-cover"
						/>
					) : (
						<PuzzlePieceIcon className="text-on-surface-variant size-10" />
					)}
				</div>
			</div>

			<div className="flex min-w-0 flex-1 flex-col justify-between gap-3 px-3 pt-1 pb-4">
				<div className="px-2.5">
					<h2 className="font-display text-on-surface text-[15px] font-bold leading-snug tracking-tight">
						{entry.title}
					</h2>
					<p className="text-on-surface-variant mt-0.5 text-xs">
						{entry.versionCount} {entry.versionCount === 1 ? "version" : "versions"} supported
					</p>
				</div>

				<div className="flex flex-wrap gap-1.5">
					{entry.filenames.map(fname => (
						<span
							key={fname}
							className="bg-surface-container-high/85 text-on-surface-variant group-hover:bg-surface-container-highest rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium transition-colors"
						>
							{fname}
						</span>
					))}
				</div>
			</div>
		</Link>
	)
}

function PatcherCatalogView() {
	const navigate = useNavigate()
	const [category, setCategory] = useState<CategoryFilter>("all")
	const tabsRef = useRef<HTMLDivElement>(null)

	const searchItems = useMemo(
		() =>
			PATCHER_CATALOG.map(entry => ({
				id: entry.id,
				title: `${entry.title} (${entry.filenames.join(", ")})`
			})),
		[]
	)

	const counts = useMemo(() => {
		let chunithm = 0
		let other = 0
		for (const item of PATCHER_CATALOG) {
			if (item.category === "chunithm") chunithm++
			else other++
		}
		return { all: PATCHER_CATALOG.length, chunithm, other }
	}, [])

	const filtered = useMemo(() => {
		if (category === "all") return PATCHER_CATALOG
		return PATCHER_CATALOG.filter(item => item.category === category)
	}, [category])

	const chunithmItems = useMemo(() => filtered.filter(i => i.category === "chunithm"), [filtered])
	const otherItems = useMemo(() => filtered.filter(i => i.category === "other"), [filtered])

	return (
		<Container className="flex flex-col lg:overflow-hidden">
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

			<div className="flex min-h-0 w-full flex-1 flex-col gap-5 overflow-y-auto px-4 py-4 sm:px-6 lg:px-8">
				<div className="flex flex-wrap items-center gap-3">
					<div
						ref={tabsRef}
						role="tablist"
						aria-label="Patcher category"
						className="bg-surface-container-low relative inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1"
					>
						<SlidingIndicator containerRef={tabsRef} activeKey={category} />
						{(
							[
								{ id: "all", label: `All (${counts.all})` },
								{ id: "chunithm", label: `CHUNITHM (${counts.chunithm})` },
								{ id: "other", label: `Other Games & Tools (${counts.other})` }
							] as const
						).map(tab => {
							const active = category === tab.id
							return (
								<button
									key={tab.id}
									type="button"
									role="tab"
									aria-selected={active}
									onClick={() => setCategory(tab.id)}
									className={cn(
										"relative z-10 inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full px-3.5 text-xs font-semibold transition-colors select-none outline-none",
										active ? "text-on-primary" : "text-on-surface-variant hover:text-on-surface"
									)}
								>
									{tab.label}
								</button>
							)
						})}
					</div>
				</div>

				{filtered.length === 0 ? (
					<EmptyState
						icon={<PuzzlePieceIcon />}
						title="No patchers found"
						description="No patchers match this category."
						action={
							<Button type="button" variant="tonal" onClick={() => setCategory("all")}>
								Reset filters
							</Button>
						}
					/>
				) : (
					<div className="flex flex-col gap-6 pb-4">
						{chunithmItems.length > 0 && (
							<section className="space-y-3">
								<div className="flex items-center gap-2 px-0.5">
									<h2 className="text-on-surface-variant text-[11px] font-bold tracking-wider uppercase">
										CHUNITHM
									</h2>
									<span className="bg-surface-container-high text-on-surface-variant rounded-full px-2 py-0.5 text-[11px] font-semibold">
										{chunithmItems.length}
									</span>
								</div>
								<div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
									{chunithmItems.map(entry => (
										<CatalogCard key={entry.id} entry={entry} />
									))}
								</div>
							</section>
						)}

						{otherItems.length > 0 && (
							<section className="space-y-3">
								<div className="flex items-center gap-2 px-0.5">
									<h2 className="text-on-surface-variant text-[11px] font-bold tracking-wider uppercase">
										Other Games &amp; Tools
									</h2>
									<span className="bg-surface-container-high text-on-surface-variant rounded-full px-2 py-0.5 text-[11px] font-semibold">
										{otherItems.length}
									</span>
								</div>
								<div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
									{otherItems.map(entry => (
										<CatalogCard key={entry.id} entry={entry} />
									))}
								</div>
							</section>
						)}
					</div>
				)}
			</div>
		</Container>
	)
}

function PatcherWorkspaceView({ gameId }: { gameId: string }) {
	const navigate = useNavigate()
	const tabsRef = useRef<HTMLDivElement>(null)

	const [definition, setDefinition] = useState<PatcherGameDefinition | null>(null)
	const [isLoading, setIsLoading] = useState(true)
	const [activeContainerIdx, setActiveContainerIdx] = useState(0)
	const [sessions, setSessions] = useState<Record<number, ContainerSessionState | null>>({})

	useEffect(() => {
		let cancelled = false
		setIsLoading(true)
		setDefinition(null)
		setActiveContainerIdx(0)
		setSessions({})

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

	if (isLoading) {
		return (
			<Container className="flex flex-col lg:overflow-hidden">
				<Header
					title="Web Patcher"
					actions={
						<Button type="button" variant="tonal" size="sm" onClick={() => navigate("/tools/patcher")}>
							<ArrowLeftIcon className="size-4" />
							All Patchers
						</Button>
					}
				/>
				<div className="flex flex-1 items-center justify-center">
					<Spinner size={44} />
				</div>
			</Container>
		)
	}

	if (!definition) {
		return (
			<Container className="flex flex-col lg:overflow-hidden">
				<Header
					title="Web Patcher"
					actions={
						<Button type="button" variant="tonal" size="sm" onClick={() => navigate("/tools/patcher")}>
							<ArrowLeftIcon className="size-4" />
							All Patchers
						</Button>
					}
				/>
				<div className="flex flex-1 items-center justify-center p-6">
					<EmptyState
						icon={<PuzzlePieceIcon />}
						title="Patcher not found"
						description={`No patcher definition exists for "${gameId}".`}
						action={
							<Button asChild variant="tonal">
								<Link to="/tools/patcher">Back to Patcher Catalog</Link>
							</Button>
						}
					/>
				</div>
			</Container>
		)
	}

	const activeContainer = definition.containers[activeContainerIdx] ?? definition.containers[0]

	return (
		<Container className="flex flex-col lg:overflow-hidden">
			<Header
				title={definition.title}
				actions={
					<Button type="button" variant="tonal" size="sm" onClick={() => navigate("/tools/patcher")}>
						<ArrowLeftIcon className="size-4" />
						All Patchers
					</Button>
				}
			/>

			<div className="flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6 lg:px-8">
				{/* Optional game notes / warnings */}
				{definition.notes && definition.notes.length > 0 && (
					<div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
						{definition.notes.map(note => (
							<div
								key={note.title}
								className={cn(
									"flex items-start gap-3 rounded-[20px] px-4 py-3.5 text-xs leading-relaxed",
									note.tone === "warning"
										? "bg-error-container/85 text-on-error-container"
										: "bg-secondary-container/70 text-on-secondary-container"
								)}
							>
								{note.tone === "warning" ? (
									<WarningCircleIcon weight="fill" className="mt-0.5 size-4 shrink-0" />
								) : (
									<InfoIcon weight="fill" className="mt-0.5 size-4 shrink-0" />
								)}
								<div>
									<div className="font-display text-xs font-bold">{note.title}</div>
									<p className="mt-0.5 opacity-90">{note.body}</p>
								</div>
							</div>
						))}
					</div>
				)}

				{/* Target Binary Switcher when game has multiple files */}
				{definition.containers.length > 1 && (
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div
							ref={tabsRef}
							role="tablist"
							aria-label="Target binary"
							className="bg-surface-container-low relative inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1"
						>
							<SlidingIndicator containerRef={tabsRef} activeKey={activeContainerIdx} />
							{definition.containers.map((cont, idx) => {
								const active = activeContainerIdx === idx
								const hasLoaded = Boolean(sessions[idx]?.selectedPatcherIndex !== null && sessions[idx])
								return (
									<button
										key={`${cont.filenames.join(",")}-${idx}`}
										type="button"
										role="tab"
										aria-selected={active}
										onClick={() => setActiveContainerIdx(idx)}
										className={cn(
											"relative z-10 inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 font-mono text-xs font-semibold transition-colors select-none outline-none",
											active ? "text-on-primary" : "text-on-surface-variant hover:text-on-surface"
										)}
									>
										<FileCodeIcon className="size-3.5" />
										<span>{cont.filenames.join(", ")}</span>
										{hasLoaded && (
											<span
												className={cn(
													"size-1.5 rounded-full",
													active ? "bg-on-primary" : "bg-primary"
												)}
											/>
										)}
									</button>
								)
							})}
						</div>
					</div>
				)}

				{activeContainer && (
					<PatchContainerPanel
						container={activeContainer}
						session={sessions[activeContainerIdx] ?? null}
						onLoadFile={file => void handleLoadFile(activeContainerIdx, file)}
						onForceLoad={patcherIdx => handleForceLoad(activeContainerIdx, patcherIdx)}
						onUpdateValue={(modIdx, next) => handleUpdateValue(activeContainerIdx, modIdx, next)}
						onRevert={() => handleRevert(activeContainerIdx)}
						onClear={() => handleClear(activeContainerIdx)}
					/>
				)}
			</div>
		</Container>
	)
}

export default function PatcherPage() {
	const { gameId } = useParams<{ gameId?: string }>()
	if (gameId) {
		return <PatcherWorkspaceView gameId={gameId} />
	}
	return <PatcherCatalogView />
}
