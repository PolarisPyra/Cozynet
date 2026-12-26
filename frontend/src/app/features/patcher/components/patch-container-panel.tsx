import { type ChangeEvent, type DragEvent, useMemo, useRef, useState } from "react"

import {
	ArrowCounterClockwiseIcon,
	CaretDownIcon,
	DownloadSimpleIcon,
	FileCodeIcon,
	MagnifyingGlassIcon,
	UploadSimpleIcon,
	WarningCircleIcon,
	XIcon
} from "@/components/icons"
import { toast } from "sonner"

import { Button } from "@/components/primitives/button"
import { Input } from "@/components/primitives/input"
import { Tabs, TabsList, TabsTrigger } from "@/components/primitives/tabs"
import { cn } from "@/app/shared/utils"

import type { PatchModValue, PatcherContainerDef } from "../types"
import {
	type ContainerSessionState,
	applyPatchValues,
	downloadPatchedBinary,
	formatBytes,
	isModActive,
	isModValueModified
} from "../utils/engine"
import { PatchCard } from "./patch-controls"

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

	const [isDragging, setIsDragging] = useState(false)
	const [expandedVersions, setExpandedVersions] = useState<Set<number>>(() => new Set())
	const [showVersionsWhenLoaded, setShowVersionsWhenLoaded] = useState(false)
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
	const hasActiveFilters = patchFilter !== "all" || patchSearch.trim().length > 0

	const versionsList = (
		<div className="grid grid-cols-1 gap-2 md:grid-cols-2">
			{container.patchers.map((patcher, idx) => {
				const expanded = expandedVersions.has(idx)
				const validation = session && !session.crackProofError ? session.validations[idx] : undefined
				const isSelected = session?.selectedPatcherIndex === idx

				return (
					<div
						key={`${patcher.filename}-${patcher.description}-${idx}`}
						className={cn(
							"m3-effects-fast rounded-[22px] p-2",
							isSelected
								? "bg-surface-container-high ring-primary/50 ring-1"
								: "bg-surface-container-low"
						)}
					>
						<div className="flex items-center justify-between gap-2">
							<button
								type="button"
								onClick={() => togglePreview(idx)}
								aria-expanded={expanded}
								className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1 pl-2.5 text-left outline-none"
							>
								<CaretDownIcon
									weight="bold"
									className={cn(
										"text-on-surface-variant size-3.5 shrink-0 transition-transform duration-200",
										!expanded && "-rotate-90"
									)}
								/>
								<span className="text-on-surface truncate text-xs leading-snug font-semibold">
									{patcher.description}
								</span>
							</button>

							<div className="flex shrink-0 items-center gap-1.5">
								{validation && (
									<span
										className={cn(
											"inline-flex h-7 items-center justify-center rounded-full px-3 font-mono text-[11px] leading-none font-semibold tabular-nums",
											validation.isFullMatch
												? "bg-tone-success text-on-tone-success"
												: "bg-surface-container-highest text-on-surface-variant"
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
										className="h-7 rounded-full px-3 text-[11px]"
									>
										<span className="leading-none">Force Load</span>
									</Button>
								)}

								<span className="bg-surface-container-highest text-on-surface-variant inline-flex h-7 shrink-0 items-center justify-center rounded-full px-3.5 font-mono text-[11px] leading-none font-semibold tabular-nums">
									{patcher.mods.length} {patcher.mods.length === 1 ? "patch" : "patches"}
								</span>
							</div>
						</div>

						<div
							className={cn(
								"grid transition-[grid-template-rows] duration-200 ease-out",
								expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
							)}
						>
							<div className="overflow-hidden">
								<ul className="border-outline-variant/40 mt-2 space-y-1 border-t px-2.5 pt-2.5 pb-1.5 pl-7 text-xs">
									{patcher.mods.map((mod, mIdx) => (
										<li
											key={`${mod.name}-${mIdx}`}
											className="text-on-surface-variant list-disc leading-snug"
										>
											{mod.name}
										</li>
									))}
								</ul>
							</div>
						</div>
					</div>
				)
			})}
		</div>
	)

	// Stage 1: No active patcher loaded yet -> centered dropzone + supported versions below
	if (!activePatcher || !session) {
		return (
			<div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-3.5">
				<input ref={fileInputRef} type="file" onChange={handleFileChange} className="hidden" />

				<section className="bg-surface-container flex shrink-0 flex-col gap-3.5 rounded-[24px] p-5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex min-w-0 flex-wrap items-center gap-2">
							<h2 className="font-display text-on-surface text-base leading-tight font-semibold">
								Target File
							</h2>
							<span className="bg-surface-container-highest text-on-surface inline-flex h-6 max-w-full items-center justify-center rounded-full px-2.5 font-mono text-[11px] font-semibold">
								<span className="truncate leading-snug">{targetTitle}</span>
							</span>
						</div>
						{session && (
							<div className="flex shrink-0 items-center gap-1.5">
								<Button
									type="button"
									variant="tonal"
									size="sm"
									onClick={() => fileInputRef.current?.click()}
									className="h-8 px-3 text-xs"
								>
									<UploadSimpleIcon className="size-3.5 shrink-0" />
									<span className="leading-none">Replace</span>
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onClick={onClear}
									className="h-8 px-2.5 text-xs"
								>
									<XIcon className="size-3.5 shrink-0" />
									<span className="leading-none">Clear</span>
								</Button>
							</div>
						)}
					</div>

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
								"m3-state-layer m3-effects-fast focus-visible:ring-primary/60 flex cursor-pointer flex-col items-center justify-center gap-3.5 rounded-[20px] border-2 border-dashed px-6 py-10 text-center outline-none focus-visible:ring-2",
								isDragging
									? "border-primary bg-primary-container text-on-primary-container"
									: "border-outline-variant/80 bg-surface-container-low hover:border-primary/60 hover:bg-surface-container-high"
							)}
						>
							<div
								className={cn(
									"m3-effects-fast flex size-14 items-center justify-center rounded-[18px]",
									isDragging
										? "bg-primary text-on-primary"
										: "bg-primary-container text-on-primary-container"
								)}
							>
								<UploadSimpleIcon className="size-7 shrink-0" />
							</div>
							<div className="space-y-1">
								<p className="font-display text-base leading-snug font-semibold">
									Drop <span className="font-mono">{targetTitle}</span> here
								</p>
								<p
									className={cn(
										"text-xs leading-relaxed",
										isDragging ? "text-on-primary-container/85" : "text-on-surface-variant"
									)}
								>
									Patching runs locally in your browser. Files never leave your device.
								</p>
							</div>
							<Button
								type="button"
								variant="tonal"
								size="sm"
								onClick={e => {
									e.stopPropagation()
									fileInputRef.current?.click()
								}}
								className="h-9 px-4 text-xs"
							>
								<UploadSimpleIcon className="size-4 shrink-0" />
								<span className="leading-none">Choose File</span>
							</Button>
						</div>
					) : (
						<div
							onDragOver={handleDragOver}
							onDragLeave={handleDragLeave}
							onDrop={handleDrop}
							className={cn(
								"m3-effects-fast flex flex-wrap items-center justify-between gap-3 rounded-[16px] px-4 py-3.5",
								isDragging
									? "bg-primary-container text-on-primary-container ring-primary ring-2"
									: "bg-surface-container-low"
							)}
						>
							<div className="flex min-w-0 items-center gap-3">
								<div
									className={cn(
										"flex size-10 shrink-0 items-center justify-center rounded-[14px]",
										session.crackProofError
											? "bg-error-container text-on-error-container"
											: "bg-tone-warning text-on-tone-warning"
									)}
								>
									<WarningCircleIcon className="size-5 shrink-0" />
								</div>
								<div className="min-w-0">
									<div className="flex flex-wrap items-baseline gap-2">
										<span className="text-on-surface truncate font-mono text-sm leading-snug font-bold">
											{session.fileName}
										</span>
										<span className="text-on-surface-variant font-mono text-xs leading-none tabular-nums">
											{formatBytes(session.fileSize)}
										</span>
									</div>
								</div>
							</div>
						</div>
					)}

					{session?.crackProofError && (
						<div className="bg-error-container text-on-error-container flex items-center gap-2.5 rounded-[16px] px-4 py-3 text-xs leading-snug font-medium">
							<WarningCircleIcon weight="bold" className="size-4 shrink-0" />
							<span>{session.crackProofError}</span>
						</div>
					)}

					{hasNoFullMatch && (
						<div className="bg-tone-warning text-on-tone-warning flex items-center gap-2.5 rounded-[16px] px-4 py-3 text-xs leading-snug font-medium">
							<WarningCircleIcon weight="bold" className="size-4 shrink-0" />
							<span>
								No version definition was a 100% match for this file. Check the match percentages below and use
								Force Load if you still want to inspect or patch it.
							</span>
						</div>
					)}
				</section>

				<section className="bg-surface-container flex min-h-0 flex-1 flex-col overflow-hidden rounded-[24px]">
					<div className="border-outline-variant/50 flex shrink-0 items-center justify-between gap-2 border-b px-5 py-3.5">
						<div className="flex items-center gap-2">
							<h2 className="font-display text-on-surface text-sm leading-tight font-semibold">
								Supported Versions
							</h2>
							<span className="bg-surface-container-highest text-on-surface-variant inline-flex h-5 min-w-5 items-center justify-center rounded-full px-2 font-mono text-[11px] leading-none font-semibold tabular-nums">
								{container.patchers.length}
							</span>
						</div>
						<span className="text-on-surface-variant text-[11px]">Click a version to preview patches</span>
					</div>

					<div className="min-h-0 flex-1 overflow-y-auto p-4">{versionsList}</div>
				</section>
			</div>
		)
	}

	// Stage 2: Loaded file -> compact header bar + centered scrollable patches list + anchored dock
	return (
		<div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-3.5">
			<input ref={fileInputRef} type="file" onChange={handleFileChange} className="hidden" />

			{/* Compact Loaded File Bar (also accepts drag-and-drop to replace) */}
			<section
				onDragOver={handleDragOver}
				onDragLeave={handleDragLeave}
				onDrop={handleDrop}
				className={cn(
					"m3-effects-fast flex shrink-0 flex-col gap-3 rounded-[24px] px-5 py-3.5",
					isDragging
						? "bg-primary-container text-on-primary-container ring-primary ring-2"
						: "bg-surface-container"
				)}
			>
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex min-w-0 items-center gap-3">
						<div
							className={cn(
								"flex size-10 shrink-0 items-center justify-center rounded-[14px]",
								activeValidation?.isFullMatch
									? "bg-tone-success text-on-tone-success"
									: "bg-tone-warning text-on-tone-warning"
							)}
						>
							{activeValidation?.isFullMatch ? (
								<FileCodeIcon className="size-5 shrink-0" />
							) : (
								<WarningCircleIcon className="size-5 shrink-0" />
							)}
						</div>

						<div className="min-w-0">
							<div className="flex flex-wrap items-baseline gap-2">
								<span className="text-on-surface truncate font-mono text-sm leading-snug font-bold">
									{session.fileName}
								</span>
								<span className="text-on-surface-variant font-mono text-xs leading-none tabular-nums">
									{formatBytes(session.fileSize)}
								</span>
								{session.forcedLoad && (
									<span className="bg-surface-container-highest text-on-surface-variant inline-flex h-5 self-center items-center justify-center rounded-full px-2.5 text-[11px] leading-none font-semibold">
										Forced Load
									</span>
								)}
							</div>
							{activeValidation && (
								<p className="text-on-surface-variant mt-0.5 text-xs leading-snug tabular-nums">
									<span className="text-on-surface font-semibold">{activePatcher.description}</span>
									{" · "}
									{activeValidation.validCount}/{activeValidation.totalCount} patches matched (
									{activeValidation.matchPercent.toFixed(activeValidation.isFullMatch ? 0 : 1)}%)
								</p>
							)}
						</div>
					</div>

					<div className="flex shrink-0 flex-wrap items-center gap-1.5">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={() => setShowVersionsWhenLoaded(prev => !prev)}
							className="h-8 px-3 text-xs"
						>
							<CaretDownIcon
								weight="bold"
								className={cn(
									"size-3.5 shrink-0 transition-transform duration-200",
									!showVersionsWhenLoaded && "-rotate-90"
								)}
							/>
							<span className="leading-none">Versions ({container.patchers.length})</span>
						</Button>
						<Button
							type="button"
							variant="tonal"
							size="sm"
							onClick={() => fileInputRef.current?.click()}
							className="h-8 px-3 text-xs"
						>
							<UploadSimpleIcon className="size-3.5 shrink-0" />
							<span className="leading-none">Replace</span>
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={onClear}
							className="h-8 px-2.5 text-xs"
						>
							<XIcon className="size-3.5 shrink-0" />
							<span className="leading-none">Clear</span>
						</Button>
					</div>
				</div>

				{showVersionsWhenLoaded && (
					<div className="border-outline-variant/50 max-h-56 overflow-y-auto border-t pt-3">
						{versionsList}
					</div>
				)}
			</section>

			{/* Centered Patches List + Anchored Action Dock */}
			<section className="bg-surface-container flex min-h-0 flex-1 flex-col overflow-hidden rounded-[24px]">
				<div className="border-outline-variant/50 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
					<div className="flex flex-wrap items-center gap-2">
						<h2 className="font-display text-on-surface text-base leading-tight font-semibold">Patches</h2>
						<span
							className={cn(
								"inline-flex h-6 items-center justify-center rounded-full px-2.5 text-[11px] leading-none font-semibold tabular-nums",
								stats.activeCount > 0
									? "bg-tone-success text-on-tone-success"
									: "bg-surface-container-highest text-on-surface-variant"
							)}
						>
							{stats.activeCount} / {activePatcher.mods.length} active
						</span>
						{stats.modifiedCount > 0 && (
							<span className="bg-tone-accent text-on-tone-accent inline-flex h-6 items-center justify-center rounded-full px-2.5 text-[11px] leading-none font-semibold tabular-nums">
								{stats.modifiedCount} unsaved
							</span>
						)}
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<Tabs
							value={patchFilter}
							onValueChange={next => setPatchFilter(next as PatchFilter)}
							className="shrink-0 gap-0"
						>
							<TabsList
								aria-label="Filter patches"
								className="bg-surface-container-low inline-grid h-9 grid-cols-3"
							>
								<TabsTrigger value="all" className="w-full px-3 text-xs">
									All
								</TabsTrigger>
								<TabsTrigger value="active" className="w-full px-3 text-xs">
									Active
								</TabsTrigger>
								<TabsTrigger value="modified" className="w-full px-3 text-xs">
									Modified
								</TabsTrigger>
							</TabsList>
						</Tabs>

						{activePatcher.mods.length > 5 && (
							<div className="relative w-full sm:w-52">
								<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-4 shrink-0 -translate-y-1/2" />
								<Input
									type="search"
									value={patchSearch}
									onChange={e => setPatchSearch(e.target.value)}
									placeholder="Filter patches..."
									className="h-9 rounded-full pl-9 text-xs"
								/>
							</div>
						)}

						{hasActiveFilters && (
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => {
									setPatchFilter("all")
									setPatchSearch("")
								}}
								className="h-9 px-3 text-xs"
							>
								<span className="leading-none">Clear</span>
							</Button>
						)}
					</div>
				</div>

				<div className="min-h-0 flex-1 overflow-y-auto p-4">
					{filteredModIndices.length === 0 ? (
						<div className="bg-surface-container-low flex h-full min-h-44 flex-col items-center justify-center gap-3 rounded-[20px] px-6 py-10 text-center">
							<p className="text-on-surface-variant text-sm">No patches match your current filter.</p>
							{hasActiveFilters && (
								<Button
									type="button"
									variant="tonal"
									size="sm"
									onClick={() => {
										setPatchFilter("all")
										setPatchSearch("")
									}}
									className="h-8 px-3 text-xs"
								>
									<span className="leading-none">Clear filters</span>
								</Button>
							)}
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
				</div>

				<div className="bg-surface-container-high border-outline-variant/50 flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-3">
					<div className="flex min-w-0 items-center gap-2.5 text-xs">
						<span className="text-on-surface truncate font-mono leading-snug font-semibold">
							{activePatcher.filename}
						</span>
						<span className="text-on-surface-variant shrink-0 tabular-nums">
							{stats.modifiedCount > 0
								? `${stats.modifiedCount} unsaved ${stats.modifiedCount === 1 ? "change" : "changes"}`
								: "Ready to download"}
						</span>
					</div>

					<div className="flex shrink-0 flex-wrap items-center gap-2">
						{stats.modifiedCount > 0 && (
							<Button
								type="button"
								variant="tonal"
								size="sm"
								onClick={onRevert}
								className="h-9 px-3.5 text-xs"
							>
								<ArrowCounterClockwiseIcon className="size-4 shrink-0" />
								<span className="leading-none">Revert</span>
							</Button>
						)}
						<Button type="button" size="sm" onClick={handleSave} className="h-9 px-4 text-xs">
							<DownloadSimpleIcon className="size-4 shrink-0" />
							<span className="leading-none">Save Patched File</span>
						</Button>
					</div>
				</div>
			</section>
		</div>
	)
}
