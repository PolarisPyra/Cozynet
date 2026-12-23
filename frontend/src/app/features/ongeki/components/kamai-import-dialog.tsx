import { useRef, useState } from "react"

import { useVirtualizer } from "@tanstack/react-virtual"
import { CircleNotchIcon, DownloadSimpleIcon, FileArrowUpIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { KamaiImportTrigger } from "@/app/shared/components/common/kamai-sync-buttons"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Checkbox } from "@/app/shared/components/ui/checkbox"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger
} from "@/app/shared/components/ui/dialog"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { cn } from "@/app/shared/utils"
import { formatMillisYmdHm } from "@/app/shared/utils/datetime"
import { formatLevel } from "@/app/shared/utils/format-level"
import { getDifficultyFromOngekiChart } from "@/app/shared/utils/ongeki"

import { isImportableStatus, type OngekiExistingScore, useKamaiImport } from "../hooks/use-kamai-import"

export function OngekiKamaiImportDialog({ existingScores }: { existingScores: OngekiExistingScore[] }) {
	const [open, setOpen] = useState(false)
	const kamaiImport = useKamaiImport(existingScores)

	return <OngekiKamaiImportDialogView open={open} setOpen={setOpen} {...kamaiImport} />
}

function OngekiKamaiImportDialogView({
	open,
	setOpen,
	fileName,
	inputRef,
	selectedKeys,
	setSelectedKeys,
	onlyShowReadyRows,
	setOnlyShowReadyRows,
	sortOrder,
	setSortOrder,
	toggleSelectAll,
	kamaiUsername,
	setKamaiUsername,
	isFetchingKamai,
	shouldFetchFromKamai,
	previewRows,
	selectedRows,
	visiblePreviewRows,
	summary,
	importMutation,
	getPreviewTextClassName,
	getPreviewMetaClassName,
	resetState,
	processKamaiFile,
	uploadKamaiFile,
	fetchRemoteScores
}: any) {
	const closeDialog = () => {
		setOpen(false)
	}

	const syncKamaiScores = async () => {
		if (selectedRows.length === 0) {
			toast.error("Select at least one score to import")
			return
		}

		try {
			const result = await importMutation.mutateAsync(
				selectedRows.map((row: any) => ({
					songId: row.songId,
					level: row.level,
					score: row.score,
					noteLamp: row.noteLamp,
					bellLamp: row.bellLamp,
					platinumScore: row.platinumScore,
					platinumScoreMax: row.platinumScoreMax,
					platinumStars: row.platinumStars,
					timeAchieved: row.timeAchieved,
					judgements: row.judgements,
					maxCombo: row.maxCombo,
					damage: row.damage,
					bellCount: row.bellCount,
					totalBellCount: row.totalBellCount
				}))
			)

			const bestUpdatedCount = result.bestUpdatedCount ?? 0

			if ((result.importedCount > 0 || bestUpdatedCount > 0) && result.skippedCount === 0) {
				toast.success(
					`Imported ${result.importedCount} score${result.importedCount === 1 ? "" : "s"} and updated ${bestUpdatedCount} best record${bestUpdatedCount === 1 ? "" : "s"}`
				)
			} else if (result.importedCount > 0) {
				toast.success(
					`Imported ${result.importedCount} score${result.importedCount === 1 ? "" : "s"}, updated ${bestUpdatedCount} best record${bestUpdatedCount === 1 ? "" : "s"}, and skipped ${result.skippedCount}`
				)
			} else if (bestUpdatedCount > 0) {
				toast.success(`Updated ${bestUpdatedCount} best record${bestUpdatedCount === 1 ? "" : "s"}`)
			} else if (result.duplicateCount > 0 || result.missingSongCount > 0) {
				toast.error(
					`No scores imported. ${result.duplicateCount} duplicate${result.duplicateCount === 1 ? "" : "s"}, ${result.missingSongCount} missing song${result.missingSongCount === 1 ? "" : "s"}.`
				)
			} else {
				toast.error("No scores were imported")
			}

			setOpen(false)
			resetState()
		} catch (error) {
			console.error("Import error:", error)
			toast.error("Failed to import scores")
		}
	}

	const primaryButtonDisabled = selectedRows.length === 0 || importMutation.isPending || isFetchingKamai

	return (
		<Dialog
			open={open}
			onOpenChange={nextOpen => {
				setOpen(nextOpen)
				if (!nextOpen) resetState()
			}}
		>
			<DialogTrigger asChild>
				<KamaiImportTrigger />
			</DialogTrigger>

			<DialogContent
				className="flex max-h-[86vh] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[740px]"
				onOpenAutoFocus={e => e.preventDefault()}
			>
				<DialogHeader className="px-6 pt-6 pb-4">
					<DialogTitle>Import Kamaitachi Records</DialogTitle>
					<DialogDescription>Upload a Kamaitachi JSON export or fetch public scores from a username.</DialogDescription>
				</DialogHeader>

				<div className="custom-scrollbar flex-1 space-y-5 overflow-y-auto px-6 pb-5">
					<ImportSources
						fileName={fileName}
						inputRef={inputRef}
						kamaiUsername={kamaiUsername}
						setKamaiUsername={setKamaiUsername}
						isFetchingKamai={isFetchingKamai}
						shouldFetchFromKamai={shouldFetchFromKamai}
						processKamaiFile={processKamaiFile}
						uploadKamaiFile={uploadKamaiFile}
						fetchRemoteScores={fetchRemoteScores}
					/>

					{previewRows.length > 0 && (
						<div className="space-y-4">
							<ImportSummary summary={summary} selectedCount={selectedRows.length} />

							<div className="bg-surface-container-low overflow-hidden rounded-[24px]">
								<PreviewToolbar
									selectedCount={selectedRows.length}
									selectedKeys={selectedKeys}
									visiblePreviewRows={visiblePreviewRows}
									onlyShowReadyRows={onlyShowReadyRows}
									setOnlyShowReadyRows={setOnlyShowReadyRows}
									sortOrder={sortOrder}
									setSortOrder={setSortOrder}
									toggleSelectAll={toggleSelectAll}
								/>

								<ImportPreview
									visiblePreviewRows={visiblePreviewRows}
									selectedKeys={selectedKeys}
									setSelectedKeys={setSelectedKeys}
									getPreviewTextClassName={getPreviewTextClassName}
									getPreviewMetaClassName={getPreviewMetaClassName}
								/>
							</div>
						</div>
					)}
				</div>

				<DialogFooter className="bg-surface-container px-6 py-4">
					<Button
						variant="tonal"
						size="sm"
						onClick={closeDialog}
						disabled={importMutation.isPending || isFetchingKamai}
					>
						Cancel
					</Button>
					<Button onClick={syncKamaiScores} disabled={primaryButtonDisabled} size="sm" className="min-w-[108px]">
						<PrimaryButtonContent
							isFetchingKamai={isFetchingKamai}
							isImporting={importMutation.isPending}
							selectedCount={selectedRows.length}
						/>
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

function ImportSources({
	fileName,
	inputRef,
	kamaiUsername,
	setKamaiUsername,
	isFetchingKamai,
	shouldFetchFromKamai,
	processKamaiFile,
	uploadKamaiFile,
	fetchRemoteScores
}: any) {
	const [isDragging, setIsDragging] = useState(false)

	const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
		event.preventDefault()
		setIsDragging(false)
		const file = event.dataTransfer.files?.[0]
		if (file) void processKamaiFile(file)
	}

	return (
		<div className="space-y-5">
			<div
				className={cn(
					"bg-surface-container-low hover:bg-surface-container m3-effects-fast flex min-h-40 flex-col items-center justify-center rounded-[24px] p-6 text-center transition-colors",
					isDragging && "bg-primary-container/25"
				)}
				onDragEnter={event => {
					event.preventDefault()
					setIsDragging(true)
				}}
				onDragOver={event => event.preventDefault()}
				onDragLeave={event => {
					if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false)
				}}
				onDrop={handleDrop}
			>
				<Input
					ref={inputRef}
					type="file"
					accept=".json,application/json"
					className="hidden"
					onChange={uploadKamaiFile}
				/>
				<div className="bg-primary-container text-on-primary-container mb-3 flex h-11 w-11 items-center justify-center rounded-full">
					<FileArrowUpIcon className="size-5" />
				</div>
				<p className="text-on-surface text-sm font-medium">
					Drag and drop or{" "}
					<button
						type="button"
						className="text-primary cursor-pointer font-semibold underline-offset-4 hover:underline"
						onClick={() => inputRef.current?.click()}
					>
						choose a file
					</button>
				</p>
				<p className="text-on-surface-variant mt-1.5 text-xs">{fileName ?? "Kamaitachi JSON export"}</p>
			</div>

			<div className="flex items-center gap-4">
				<div className="bg-outline-variant/50 h-px flex-1" />
				<span className="text-on-surface-variant text-[11px] font-semibold tracking-wider uppercase">or</span>
				<div className="bg-outline-variant/50 h-px flex-1" />
			</div>

			<div className="space-y-2">
				<Label htmlFor="ongeki-kamai-username">Import from Kamaitachi user</Label>
				<div className="flex items-stretch gap-2">
					<Input
						id="ongeki-kamai-username"
						value={kamaiUsername}
						onChange={event => setKamaiUsername(event.target.value)}
						onKeyDown={event => {
							if (event.key !== "Enter" || event.nativeEvent.isComposing || !shouldFetchFromKamai || isFetchingKamai)
								return
							event.preventDefault()
							void fetchRemoteScores()
						}}
						placeholder="Kamaitachi username"
						name="ongeki-kamai-player"
						autoComplete="new-password"
						disabled={isFetchingKamai}
					/>
					<Button
						type="button"
						variant="tonal"
						onClick={fetchRemoteScores}
						disabled={!shouldFetchFromKamai || isFetchingKamai}
						className="min-w-[96px] shrink-0"
					>
						{isFetchingKamai ? <CircleNotchIcon className="size-[18px] animate-spin" /> : "Fetch"}
					</Button>
				</div>
				<p className="text-on-surface-variant text-xs">Fetch public O.N.G.E.K.I. records from a Kamaitachi profile.</p>
			</div>
		</div>
	)
}

function ImportSummary({ summary, selectedCount }: any) {
	const stats = [
		{ label: "Ready", value: summary.ready, sub: "New scores" },
		{ label: "Selected", value: selectedCount, sub: "To import" },
		{ label: "Synced", value: summary.duplicate + summary.duplicateInFile, sub: "Already saved" },
		{ label: "Missing", value: summary.unknownSong, sub: "Not found" }
	]

	return (
		<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
			{stats.map(stat => (
				<div key={stat.label} className="bg-surface-container-low min-w-0 rounded-[20px] px-4 py-3">
					<p className="text-on-surface-variant text-xs font-medium">{stat.label}</p>
					<div className="mt-1.5 flex items-baseline gap-2">
						<p className="font-display text-on-surface text-xl leading-none font-bold tabular-nums">{stat.value}</p>
						<p className="text-on-surface-variant text-[11px] leading-tight">{stat.sub}</p>
					</div>
				</div>
			))}
		</div>
	)
}

function PreviewToolbar({
	selectedCount,
	selectedKeys,
	visiblePreviewRows,
	onlyShowReadyRows,
	setOnlyShowReadyRows,
	sortOrder,
	setSortOrder,
	toggleSelectAll
}: any) {
	const importableRows = visiblePreviewRows.filter((row: any) => isImportableStatus(row.status))
	const allVisibleRowsSelected =
		importableRows.length > 0 && importableRows.every((row: any) => selectedKeys[row.id])

	return (
		<div className="bg-surface-container flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
			<div className="flex items-center gap-4">
				<label
					htmlFor="ongeki-select-all"
					className="flex cursor-pointer items-center gap-2 select-none"
				>
					<Checkbox
						id="ongeki-select-all"
						checked={allVisibleRowsSelected}
						onCheckedChange={checked => toggleSelectAll(checked === true)}
					/>
					<span className="text-on-surface text-xs font-semibold">Select all</span>
				</label>

				<div className="bg-outline-variant/50 h-5 w-px" />

				<p className="text-on-surface-variant text-xs">
					<span className="text-on-surface font-semibold tabular-nums">{selectedCount}</span> selected
				</p>
			</div>

			<div className="flex flex-wrap items-center gap-2.5">
				<Select value={sortOrder} onValueChange={setSortOrder}>
					<SelectTrigger className="h-9 w-40 text-xs">
						<SelectValue placeholder="Sort by" />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="date-desc">Newest First</SelectItem>
						<SelectItem value="date-asc">Oldest First</SelectItem>
						<SelectItem value="title-asc">Title (A-Z)</SelectItem>
					</SelectContent>
				</Select>

				<label
					htmlFor="ongeki-only-ready"
					className="bg-surface-container-lowest hover:bg-surface-container-high m3-effects-fast flex h-9 cursor-pointer items-center gap-2 rounded-full px-3.5 transition-colors select-none"
				>
					<Checkbox
						id="ongeki-only-ready"
						checked={onlyShowReadyRows}
						onCheckedChange={checked => setOnlyShowReadyRows(checked === true)}
					/>
					<span className="text-on-surface text-xs font-medium">Ready only</span>
				</label>
			</div>
		</div>
	)
}

function ImportPreview({
	visiblePreviewRows,
	selectedKeys,
	setSelectedKeys,
	getPreviewTextClassName,
	getPreviewMetaClassName
}: any) {
	const parentRef = useRef<HTMLDivElement>(null)

	const rowVirtualizer = useVirtualizer({
		count: visiblePreviewRows.length,
		getScrollElement: () => parentRef.current,
		estimateSize: () => 88,
		getItemKey: index => visiblePreviewRows[index].id,
		overscan: 10
	})

	return (
		<div className="flex flex-col">
			<div className="bg-surface-container-low px-4 py-2.5">
				<p className="text-on-surface-variant text-xs font-semibold">Import preview</p>
			</div>

			<div ref={parentRef} className="custom-scrollbar h-[340px] overflow-y-auto">
				<div
					style={{
						height: `${rowVirtualizer.getTotalSize()}px`,
						position: "relative",
						width: "100%"
					}}
				>
					{rowVirtualizer.getVirtualItems().map(virtualItem => {
						const row = visiblePreviewRows[virtualItem.index]

						return (
							<PreviewRow
								key={virtualItem.key}
								virtualItem={virtualItem}
								rowVirtualizer={rowVirtualizer}
								row={row}
								selectedKeys={selectedKeys}
								setSelectedKeys={setSelectedKeys}
								getPreviewTextClassName={getPreviewTextClassName}
								getPreviewMetaClassName={getPreviewMetaClassName}
							/>
						)
					})}
				</div>
			</div>
		</div>
	)
}

function PreviewRow({
	virtualItem,
	rowVirtualizer,
	row,
	selectedKeys,
	setSelectedKeys,
	getPreviewTextClassName,
	getPreviewMetaClassName
}: any) {
	const importable = isImportableStatus(row.status)

	return (
		<label
			data-index={virtualItem.index}
			ref={rowVirtualizer.measureElement}
			style={{
				left: 0,
				position: "absolute",
				top: 0,
				transform: `translateY(${virtualItem.start}px)`,
				width: "100%"
			}}
			className={cn(
				"hover:bg-surface-container m3-effects-fast grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 px-4 py-3 transition-colors",
				importable && "bg-surface-container-lowest/60"
			)}
		>
			<div className="pt-0.5">
				{row.status === "unknown-song" || row.status === "duplicate-in-file" ? (
					<div className="size-4 shrink-0" />
				) : (
					<Checkbox
						checked={Boolean(selectedKeys[row.id])}
						disabled={!importable}
						onCheckedChange={checked =>
							setSelectedKeys((prev: any) => ({
								...prev,
								[row.id]: checked === true
							}))
						}
					/>
				)}
			</div>

			<div className="min-w-0">
				<div className="flex min-w-0 flex-wrap items-center gap-2">
					<p
						className={cn(
							"min-w-0 truncate text-sm leading-tight font-semibold",
							getPreviewTextClassName(row.status)
						)}
					>
						{row.title ?? `Song ${row.musicId}`}
					</p>
					<Badge variant="outline" className="h-5 shrink-0 px-2 text-[11px] font-medium">
						{getDifficultyFromOngekiChart(row.level)}
						{row.chartLevel != null ? ` ${formatLevel(row.chartLevel)}` : ""}
					</Badge>
				</div>

				<div
					className={cn(
						"mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums",
						getPreviewMetaClassName(row.status)
					)}
				>
					<span className="font-semibold">{row.score.toLocaleString()}</span>
					<MetaDot />
					<span>{row.noteLamp}</span>
					<MetaDot />
					<span>{row.bellLamp}</span>
					<MetaDot />
					{row.timeAchieved ? (
						<span>{formatMillisYmdHm(row.timeAchieved)}</span>
					) : (
						<span className="italic opacity-60">No timestamp</span>
					)}
				</div>
			</div>

			<div className="pt-0.5">
				<StatusBadge status={row.status} />
			</div>
		</label>
	)
}

function MetaDot() {
	return <span className="opacity-35">•</span>
}

function StatusBadge({ status }: { status: string }) {
	if (status === "ready") return <Badge variant="secondary">Ready</Badge>
	if (status === "best-update") return <Badge variant="default">PB</Badge>
	if (status === "duplicate") return <Badge variant="outline">Synced</Badge>
	if (status === "duplicate-in-file") return <Badge variant="secondary">Duplicate</Badge>
	if (status === "unknown-song") return <Badge variant="destructive">Missing</Badge>

	return null
}

function PrimaryButtonContent({
	isFetchingKamai,
	isImporting,
	selectedCount
}: {
	isFetchingKamai: boolean
	isImporting: boolean
	selectedCount: number
}) {
	if (isFetchingKamai) {
		return (
			<>
				<CircleNotchIcon className="size-[18px] animate-spin" />
				Fetching...
			</>
		)
	}

	if (isImporting) {
		return (
			<>
				<CircleNotchIcon className="size-[18px] animate-spin" />
				Importing...
			</>
		)
	}

	return (
		<>
			<DownloadSimpleIcon className="size-[18px]" />
			Import{selectedCount > 0 ? ` ${selectedCount}` : ""}
		</>
	)
}
