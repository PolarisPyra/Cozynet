import { type ChangeEvent, type DragEvent, useMemo, useRef, useState } from "react"

import {
	ArrowCounterClockwiseIcon,
	CaretDownIcon,
	CheckCircleIcon,
	DownloadSimpleIcon,
	FileCodeIcon,
	MagnifyingGlassIcon,
	UploadSimpleIcon,
	WarningCircleIcon,
	XIcon
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { cn } from "@/app/shared/utils"

import type { PatchModValue, PatcherContainerDef, PatcherValidationResult } from "../types"
import {
	applyPatchValues,
	downloadPatchedBinary,
	formatBytes,
	isModActive,
	isModValueModified,
	readPatchValues
} from "../utils/engine"
import { PatchCard } from "./patch-controls"

export interface ContainerSessionState {
	fileName: string
	fileSize: number
	buffer: Uint8Array
	crackProofError?: string
	validations: PatcherValidationResult[]
	selectedPatcherIndex: number | null
	forcedLoad: boolean
	values: PatchModValue[]
	initialValues: PatchModValue[]
}

type PatchFilter = "all" | "active" | "modified"

interface PatchContainerPanelProps {
	container: PatcherContainerDef
	session: ContainerSessionState | null
	onLoadFile: (file: File) => void
	onForceLoad: (patcherIndex: number) => void
	onUpdateValue: (modIndex: number, next: PatchModValue) => void
	onRevert: () => void
	onClear: () => void
}

export function PatchContainerPanel({
	container,
	session,
	onLoadFile,
	onForceLoad,
	onUpdateValue,
	onRevert,
	onClear
}: PatchContainerPanelProps) {
	const fileInputRef = useRef<HTMLInputElement>(null)
	const filterTabsRef = useRef<HTMLDivElement>(null)

	const [isDragging, setIsDragging] = useState(false)
	const [expandedVersions, setExpandedVersions] = useState<Set<number>>(() => new Set())
	const [patchSearch, setPatchSearch] = useState("")
	const [patchFilter, setPatchFilter] = useState<PatchFilter>("all")

	const activePatcher =
		session && session.selectedPatcherIndex !== null ? container.patchers[session.selectedPatcherIndex] : null
	const activeValidation =
		session && session.selectedPatcherIndex !== null ? session.validations[session.selectedPatcherIndex] : null

	const togglePreview = (idx: number) => {
		setExpandedVersions(prev => {
			const next = new Set(prev)
			if (next.has(idx)) next.delete(idx)
			else next.add(idx)
			return next
		})
	}

	const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0]
		if (file) onLoadFile(file)
		e.target.value = ""
	}

	const handleDragOver = (e: DragEvent) => {
		e.preventDefault()
		e.stopPropagation()
		if (!isDragging) setIsDragging(true)
	}

	const handleDragLeave = (e: DragEvent) => {
		e.preventDefault()
		e.stopPropagation()
		if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
		setIsDragging(false)
	}

	const handleDrop = (e: DragEvent) => {
		e.preventDefault()
		e.stopPropagation()
		setIsDragging(false)
		const file = e.dataTransfer.files?.[0]
		if (file) onLoadFile(file)
	}

	const stats = useMemo(() => {
		if (!activePatcher || !session) return { activeCount: 0, modifiedCount: 0 }
		let activeCount = 0
		let modifiedCount = 0
		for (let i = 0; i < activePatcher.mods.length; i++) {
			const mod = activePatcher.mods[i]
			const val = session.values[i]
			const init = session.initialValues[i]
			if (val && isModActive(mod, val)) activeCount++
			if (val && init && isModValueModified(val, init)) modifiedCount++
		}
		return { activeCount, modifiedCount }
	}, [activePatcher, session])

	const filteredModIndices = useMemo(() => {
		if (!activePatcher || !session) return []
		const q = patchSearch.trim().toLowerCase()
		const indices: number[] = []
		for (let i = 0; i < activePatcher.mods.length; i++) {
			const mod = activePatcher.mods[i]
			const val = session.values[i]
			const init = session.initialValues[i]
			if (patchFilter === "active" && (!val || !isModActive(mod, val))) continue
			if (patchFilter === "modified" && (!val || !init || !isModValueModified(val, init))) continue
			if (q) {
				const haystack = `${mod.name} ${mod.tooltip ?? ""} ${mod.danger ?? ""}`.toLowerCase()
				if (!haystack.includes(q)) continue
			}
			indices.push(i)
		}
		return indices
	}, [activePatcher, session, patchFilter, patchSearch])

	const handleSave = () => {
		if (!activePatcher || !session) return
		const result = applyPatchValues(activePatcher, session.buffer, session.values)
		if (!result.ok) {
			toast.error(result.errors[0] ?? "Failed to apply patches")
			return
		}
		downloadPatchedBinary(result.patched, activePatcher.filename)
		toast.success(`Saved patched ${activePatcher.filename}`)
	}

	const targetTitle = container.filenames.join(", ")
	const hasNoFullMatch =
		session !== null && !session.crackProofError && session.selectedPatcherIndex === null

	return (
		<div className="flex w-full flex-col gap-4">
			{/* Top Section: File Loader + Supported Versions */}
			<section className="bg-surface-container-low flex w-full flex-col gap-4 rounded-[24px] p-5">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
							Target File
						</span>
						<span className="bg-surface-container-high text-on-surface rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold">
							{targetTitle}
						</span>
					</div>
					{session && (
						<div className="flex items-center gap-2">
							<Button
								type="button"
								variant="tonal"
								size="sm"
								onClick={() => fileInputRef.current?.click()}
								className="h-8 px-3 text-xs"
							>
								<UploadSimpleIcon className="size-3.5" />
								Replace File
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={onClear}
								className="h-8 px-2.5 text-xs"
							>
								<XIcon className="size-3.5" />
								Clear
							</Button>
						</div>
					)}
				</div>

				<input
					ref={fileInputRef}
					type="file"
					onChange={handleFileChange}
					className="hidden"
				/>

				{!session ? (
					<div
						role="button"
						tabIndex={0}
						onClick={() => fileInputRef.current?.click()}
						onKeyDown={e => {
							if (e.key === "Enter" || e.key === " ") {
								e.preventDefault()
								fileInputRef.current?.click()
							}
						}}
						onDragOver={handleDragOver}
						onDragLeave={handleDragLeave}
						onDrop={handleDrop}
						className={cn(
							"m3-spring-fast flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[20px] border-2 border-dashed px-6 py-10 text-center outline-none",
							isDragging
								? "border-primary bg-primary-container/25 scale-[1.005]"
								: "border-outline-variant/60 bg-surface-container hover:border-primary/50 hover:bg-surface-container-high/80"
						)}
					>
						<div
							className={cn(
								"m3-spring-fast flex size-12 items-center justify-center rounded-[16px]",
								isDragging
									? "bg-primary text-on-primary"
									: "bg-primary-container text-on-primary-container"
							)}
						>
							<UploadSimpleIcon className="size-6" />
						</div>
						<div className="space-y-1">
							<p className="font-display text-on-surface text-sm font-bold">
								Drop <span className="font-mono">{targetTitle}</span> here or click to browse
							</p>
							<p className="text-on-surface-variant text-xs">
								Patching runs locally in your browser. Files are never uploaded to a server.
							</p>
						</div>
					</div>
				) : (
					<div
						onDragOver={handleDragOver}
						onDragLeave={handleDragLeave}
						onDrop={handleDrop}
						className={cn(
							"m3-spring-fast bg-surface-container flex flex-wrap items-center justify-between gap-3 rounded-[20px] px-4 py-3.5",
							isDragging && "ring-2 ring-primary bg-primary-container/20"
						)}
					>
						<div className="flex min-w-0 items-center gap-3">
							<div
								className={cn(
									"flex size-10 shrink-0 items-center justify-center rounded-[14px]",
									session.crackProofError || hasNoFullMatch
										? "bg-error-container text-on-error-container"
										: "bg-secondary-container text-on-secondary-container"
								)}
							>
								{session.crackProofError || hasNoFullMatch ? (
									<WarningCircleIcon className="size-5" />
								) : (
									<FileCodeIcon className="size-5" />
								)}
							</div>
							<div className="min-w-0">
								<div className="flex flex-wrap items-center gap-2">
									<span className="text-on-surface truncate font-mono text-sm font-bold">
										{session.fileName}
									</span>
									<span className="text-on-surface-variant font-mono text-xs">
										{formatBytes(session.fileSize)}
									</span>
								</div>
								{activePatcher && activeValidation && (
									<p className="text-on-surface-variant mt-0.5 text-xs">
										Loaded version <span className="text-on-surface font-semibold">{activePatcher.description}</span>
										{" · "}
										{activeValidation.validCount}/{activeValidation.totalCount} patches matched (
										{activeValidation.matchPercent.toFixed(activeValidation.isFullMatch ? 0 : 1)}%)
										{session.forcedLoad && " (forced)"}
									</p>
								)}
							</div>
						</div>

						{activePatcher && activeValidation && (
							<span
								className={cn(
									"inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold",
									activeValidation.isFullMatch
										? "bg-secondary-container text-on-secondary-container"
										: "bg-error-container text-on-error-container"
								)}
							>
								{activeValidation.isFullMatch ? (
									<CheckCircleIcon weight="bold" className="size-4" />
								) : (
									<WarningCircleIcon weight="bold" className="size-4" />
								)}
								{activeValidation.isFullMatch ? "Verified 100% match" : "Partial match"}
							</span>
						)}
					</div>
				)}

				{session?.crackProofError && (
					<div className="bg-error-container text-on-error-container flex items-start gap-2.5 rounded-[18px] px-4 py-3 text-sm font-medium">
						<WarningCircleIcon weight="bold" className="mt-0.5 size-5 shrink-0" />
						<span>{session.crackProofError}</span>
					</div>
				)}

				{hasNoFullMatch && (
					<div className="bg-error-container text-on-error-container flex items-start gap-2.5 rounded-[18px] px-4 py-3 text-sm font-medium">
						<WarningCircleIcon weight="bold" className="mt-0.5 size-5 shrink-0" />
						<span>
							No version definition was a 100% match for this file. Check the match percentages below and use Force
							Load if you still want to inspect or patch it.
						</span>
					</div>
				)}

				{/* Supported Versions list */}
				<div className="space-y-2">
					<div className="flex items-center justify-between gap-2 px-0.5">
						<span className="text-on-surface-variant text-[11px] font-bold tracking-wider uppercase">
							Supported Versions ({container.patchers.length})
						</span>
						<span className="text-on-surface-variant text-[11px]">Click a version to preview patches</span>
					</div>

					<div className="grid grid-cols-1 gap-2 md:grid-cols-2">
						{container.patchers.map((patcher, idx) => {
							const expanded = expandedVersions.has(idx)
							const validation = session && !session.crackProofError ? session.validations[idx] : undefined
							const isSelected = session?.selectedPatcherIndex === idx

							return (
								<div
									key={`${patcher.filename}-${patcher.description}-${idx}`}
									className={cn(
										"m3-spring-fast bg-surface-container rounded-[18px] p-3",
										isSelected && "ring-1 ring-primary/45"
									)}
								>
									<div className="flex flex-wrap items-center justify-between gap-2">
										<button
											type="button"
											onClick={() => togglePreview(idx)}
											className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-none"
										>
											<CaretDownIcon
												weight="bold"
												className={cn(
													"text-on-surface-variant size-3.5 shrink-0 transition-transform duration-200",
													!expanded && "-rotate-90"
												)}
											/>
											<span className="text-on-surface truncate text-xs font-bold">{patcher.description}</span>
											<span className="bg-surface-container-low text-on-surface-variant shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium">
												{patcher.mods.length} {patcher.mods.length === 1 ? "patch" : "patches"}
											</span>
										</button>

										<div className="flex shrink-0 items-center gap-2">
											{validation && (
												<span
													className={cn(
														"rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold",
														validation.isFullMatch
															? "bg-secondary-container text-on-secondary-container"
															: "bg-surface-container-high text-on-surface-variant"
													)}
												>
													{validation.validCount}/{validation.totalCount} ({validation.matchPercent.toFixed(0)}%)
												</span>
											)}

											{hasNoFullMatch && (
												<Button
													type="button"
													variant="tonal"
													size="sm"
													onClick={() => onForceLoad(idx)}
													className="h-7 px-2.5 text-[11px]"
												>
													Force Load
												</Button>
											)}
										</div>
									</div>

									{expanded && (
										<ul className="border-outline-variant/30 mt-2.5 space-y-1 border-t pt-2.5 pl-5 text-xs">
											{patcher.mods.map((mod, mIdx) => (
												<li key={`${mod.name}-${mIdx}`} className="text-on-surface-variant list-disc leading-snug">
													{mod.name}
												</li>
											))}
										</ul>
									)}
								</div>
							)
						})}
					</div>
				</div>
			</section>

			{/* Bottom Section: Active Patch Controls */}
			{activePatcher && session && (
				<section className="bg-surface-container-low flex w-full flex-col gap-4 rounded-[24px] p-5">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div className="flex flex-wrap items-center gap-2">
							<span className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
								Patches
							</span>
							<span className="bg-surface-container text-on-surface-variant rounded-full px-2.5 py-0.5 text-xs font-semibold">
								{stats.activeCount} active
							</span>
							{stats.modifiedCount > 0 && (
								<span className="bg-primary/15 text-primary rounded-full px-2.5 py-0.5 text-xs font-semibold">
									{stats.modifiedCount} unsaved {stats.modifiedCount === 1 ? "change" : "changes"}
								</span>
							)}
						</div>

						<div className="flex flex-wrap items-center gap-2.5">
							<div
								ref={filterTabsRef}
								role="tablist"
								aria-label="Filter patches"
								className="bg-surface-container relative inline-flex items-center gap-1 rounded-full p-1"
							>
								<SlidingIndicator containerRef={filterTabsRef} activeKey={patchFilter} />
								{(
									[
										{ id: "all", label: `All (${activePatcher.mods.length})` },
										{ id: "active", label: `Active (${stats.activeCount})` },
										{ id: "modified", label: `Modified (${stats.modifiedCount})` }
									] as const
								).map(tab => {
									const active = patchFilter === tab.id
									return (
										<button
											key={tab.id}
											type="button"
											role="tab"
											aria-selected={active}
											onClick={() => setPatchFilter(tab.id)}
											className={cn(
												"relative z-10 inline-flex h-7 cursor-pointer items-center rounded-full px-3 text-xs font-semibold transition-colors select-none outline-none",
												active ? "text-on-primary" : "text-on-surface-variant hover:text-on-surface"
											)}
										>
											{tab.label}
										</button>
									)
								})}
							</div>

							{activePatcher.mods.length > 5 && (
								<div className="relative w-full sm:w-56">
									<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
									<Input
										type="search"
										value={patchSearch}
										onChange={e => setPatchSearch(e.target.value)}
										placeholder="Filter patches..."
										className="h-9 rounded-full pl-9 text-xs"
									/>
								</div>
							)}
						</div>
					</div>

					{filteredModIndices.length === 0 ? (
						<div className="bg-surface-container text-on-surface-variant rounded-[20px] px-4 py-8 text-center text-sm">
							No patches match your current filter.
						</div>
					) : (
						<div className="flex flex-col gap-2.5">
							{filteredModIndices.map(modIdx => {
								const mod = activePatcher.mods[modIdx]
								const val = session.values[modIdx]
								const init = session.initialValues[modIdx]
								if (!val) return null
								return (
									<PatchCard
										key={`${mod.name}-${modIdx}`}
										mod={mod}
										value={val}
										validation={activeValidation?.modResults[modIdx]}
										modified={Boolean(init && isModValueModified(val, init))}
										onChange={next => onUpdateValue(modIdx, next)}
									/>
								)
							})}
						</div>
					)}

					{/* Action Dock */}
					<div className="bg-surface-container sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-[22px] px-4 py-3 shadow-md">
						<div className="min-w-0 text-xs">
							<span className="text-on-surface font-mono font-semibold">{activePatcher.filename}</span>
							<span className="text-on-surface-variant ml-2">
								{stats.modifiedCount > 0
									? `${stats.modifiedCount} unsaved ${stats.modifiedCount === 1 ? "change" : "changes"}`
									: "Ready to download"}
							</span>
						</div>

						<div className="flex flex-wrap items-center gap-2">
							{stats.modifiedCount > 0 && (
								<Button type="button" variant="tonal" size="sm" onClick={onRevert} className="h-9 px-3.5 text-xs">
									<ArrowCounterClockwiseIcon className="size-4" />
									Revert
								</Button>
							)}
							<Button type="button" size="sm" onClick={handleSave} className="h-9 px-4 text-xs">
								<DownloadSimpleIcon className="size-4" />
								Save Patched File
							</Button>
						</div>
					</div>
				</section>
			)}
		</div>
	)
}

export function buildSessionForContainer(
	container: PatcherContainerDef,
	fileName: string,
	buffer: Uint8Array,
	validations: PatcherValidationResult[],
	crackProofError?: string
): ContainerSessionState {
	if (crackProofError) {
		return {
			fileName,
			fileSize: buffer.length,
			buffer,
			crackProofError,
			validations: [],
			selectedPatcherIndex: null,
			forcedLoad: false,
			values: [],
			initialValues: []
		}
	}

	const matchedIdx = validations.findIndex(v => v.isFullMatch)
	if (matchedIdx >= 0) {
		const initial = readPatchValues(container.patchers[matchedIdx], buffer)
		return {
			fileName,
			fileSize: buffer.length,
			buffer,
			validations,
			selectedPatcherIndex: matchedIdx,
			forcedLoad: false,
			values: initial.map(v => ({ ...v })),
			initialValues: initial
		}
	}

	return {
		fileName,
		fileSize: buffer.length,
		buffer,
		validations,
		selectedPatcherIndex: null,
		forcedLoad: false,
		values: [],
		initialValues: []
	}
}
