import { type ChangeEvent, type RefObject, useRef } from "react"

import {
	FileArrowUpIcon,
	FileLockIcon,
	HardDriveIcon,
	type Icon as PhosphorIcon,
	TerminalWindowIcon
} from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import { Card } from "@/app/shared/components/ui/card"
import { Progress } from "@/app/shared/components/ui/progress"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { cn } from "@/app/shared/utils"

import { CompletedResult, RunStats, ToolMode } from "../types"
import { BUILT_IN_KEY_IDS } from "../utils/fsdecrypt"
import { MODES, formatBytes, formatDuration, formatEta, formatThroughput, modeLabel } from "../utils/presentation"

export function ModeToggle({ mode, onChange }: { mode: ToolMode; onChange: (mode: ToolMode) => void }) {
	const containerRef = useRef<HTMLDivElement>(null)

	return (
		<div
			ref={containerRef}
			role="tablist"
			aria-label="Extraction mode"
			className="bg-surface-container-high relative inline-grid w-full max-w-md grid-cols-3 gap-1 rounded-full p-1"
		>
			<SlidingIndicator containerRef={containerRef} activeKey={mode} />
			{MODES.map(item => {
				const Icon = item.icon
				const isActive = mode === item.mode
				return (
					<button
						key={item.mode}
						type="button"
						role="tab"
						aria-selected={isActive}
						onClick={() => onChange(item.mode)}
						className={cn(
							"relative z-10 flex h-8 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap transition-colors duration-200 select-none focus-visible:outline-none",
							isActive
								? "text-on-primary"
								: "text-on-surface-variant hover:bg-surface-container-highest/55 hover:text-on-surface"
						)}
					>
						<Icon className="size-4 shrink-0" />
						<span className="truncate">{item.label}</span>
					</button>
				)
			})}
		</div>
	)
}

function FileAction({
	icon: Icon,
	label,
	disabled,
	onClick
}: {
	icon: PhosphorIcon
	label: string
	disabled: boolean
	onClick: () => void
}) {
	return (
		<Button
			type="button"
			variant="tonal"
			className="h-10 w-full justify-start"
			disabled={disabled}
			onClick={onClick}
		>
			<Icon className="size-[18px] shrink-0" />
			{label}
		</Button>
	)
}

function MetadataRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
	return (
		<div className="min-w-0">
			<div className="text-on-surface-variant text-xs">{label}</div>
			<div
				className={cn(
					"text-on-surface truncate text-sm font-semibold tabular-nums",
					muted && "text-on-surface-variant font-normal"
				)}
			>
				{value}
			</div>
		</div>
	)
}

export function ControlPanel({
	containerInputRef,
	keyInputRef,
	vhdInputRef,
	mode,
	isBusy,
	keyLabel,
	selectedFiles,
	onContainerChange,
	onKeyChange,
	onVhdChange
}: {
	containerInputRef: RefObject<HTMLInputElement | null>
	keyInputRef: RefObject<HTMLInputElement | null>
	vhdInputRef: RefObject<HTMLInputElement | null>
	mode: ToolMode
	isBusy: boolean
	keyLabel: string
	selectedFiles: File[]
	onContainerChange: (event: ChangeEvent<HTMLInputElement>) => void
	onKeyChange: (event: ChangeEvent<HTMLInputElement>) => void
	onVhdChange: (event: ChangeEvent<HTMLInputElement>) => void
}) {
	const isVhdMode = mode === "vhd"

	return (
		<div className="bg-surface-container-lowest space-y-3.5 rounded-[20px] p-4">
			<input
				ref={containerInputRef}
				className="hidden"
				type="file"
				accept={mode === "option" ? ".opt,application/octet-stream" : ".app,application/octet-stream"}
				onChange={onContainerChange}
			/>
			<input
				ref={keyInputRef}
				className="hidden"
				type="file"
				accept=".bin,application/octet-stream"
				onChange={onKeyChange}
			/>
			<input
				ref={vhdInputRef}
				className="hidden"
				type="file"
				accept=".app,.vhd,application/octet-stream"
				multiple
				onChange={onVhdChange}
			/>

			<div className="space-y-2">
				{isVhdMode ? (
					<FileAction
						icon={HardDriveIcon}
						label="Choose Apps / VHDs"
						disabled={isBusy}
						onClick={() => vhdInputRef.current?.click()}
					/>
				) : (
					<FileAction
						icon={mode === "option" ? FileLockIcon : FileArrowUpIcon}
						label={mode === "option" ? "Choose Option (.opt)" : "Choose Base (.app)"}
						disabled={isBusy}
						onClick={() => containerInputRef.current?.click()}
					/>
				)}
				<FileAction
					icon={FileLockIcon}
					label="Choose Custom Key"
					disabled={isBusy}
					onClick={() => keyInputRef.current?.click()}
				/>
			</div>

			<div className="bg-surface-container space-y-3 rounded-[16px] p-3.5">
				<MetadataRow
					label="Selected"
					value={
						selectedFiles.length === 0 ? "None" : `${selectedFiles.length} file${selectedFiles.length === 1 ? "" : "s"}`
					}
					muted={selectedFiles.length === 0}
				/>
				{selectedFiles.length > 0 && (
					<div className="space-y-1.5">
						{selectedFiles.map(file => (
							<div key={`${file.name}-${file.size}-${file.lastModified}`} className="min-w-0">
								<div className="text-on-surface truncate text-xs font-medium">{file.name}</div>
								<div className="text-on-surface-variant font-mono text-[11px] tabular-nums">
									{formatBytes(file.size)}
								</div>
							</div>
						))}
					</div>
				)}
				<div className="pt-1">
					<MetadataRow label="Key" value={keyLabel} />
				</div>
			</div>
		</div>
	)
}

export function WorkspacePanel({
	mode,
	isBusy,
	progress,
	runStats,
	result,
	selectedFileCount
}: {
	mode: ToolMode
	isBusy: boolean
	progress: number
	runStats: RunStats
	result: CompletedResult | null
	selectedFileCount: number
}) {
	return (
		<div className="bg-surface-container-lowest flex min-h-52 flex-col rounded-[20px] p-4">
			<div className="bg-surface-container grid gap-3 rounded-[16px] p-3.5 sm:grid-cols-3">
				<MetadataRow label="Mode" value={modeLabel(mode)} />
				<MetadataRow label="Files" value={selectedFileCount.toString()} />
				<MetadataRow label="Output" value={result?.outputFolder ?? "Pending"} muted={!result} />
			</div>

			<div className="flex flex-1 flex-col justify-between gap-4 pt-4">
				{(isBusy || progress > 0) && (
					<div className="space-y-2.5">
						<div className="flex items-center justify-between text-xs">
							<span className="text-on-surface-variant font-medium">Progress</span>
							<span className="text-on-surface font-mono font-semibold tabular-nums">{progress}%</span>
						</div>
						<Progress value={progress} />
						<div className="grid gap-3 pt-1 sm:grid-cols-3">
							<MetadataRow label="Elapsed" value={formatDuration(runStats.elapsedMs)} />
							<MetadataRow label="Throughput" value={formatThroughput(runStats.bytesWritten, runStats.elapsedMs)} />
							<MetadataRow label="ETA" value={formatEta(runStats)} />
						</div>
					</div>
				)}

				{result ? (
					<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						{result.details.map(item => (
							<MetadataRow key={item.label} label={item.label} value={item.value} />
						))}
						<MetadataRow label="Size" value={formatBytes(result.outputSize)} />
					</div>
				) : (
					<div className="text-on-surface-variant flex flex-1 items-center justify-center text-sm">
						Select input files and click Extract to begin.
					</div>
				)}
			</div>
		</div>
	)
}

export function BuiltInKeysPanel() {
	return (
		<div className="bg-surface-container-lowest flex flex-col rounded-[20px] p-4">
			<div className="font-display text-on-surface mb-2.5 text-xs font-semibold">Built-in Keys</div>
			<div className="grid max-h-52 grid-cols-4 gap-1.5 overflow-auto xl:grid-cols-3">
				{BUILT_IN_KEY_IDS.map(keyId => (
					<div
						key={keyId}
						className="bg-surface-container text-on-surface rounded-[10px] px-2 py-1.5 text-center font-mono text-[11px] font-medium"
					>
						{keyId}
					</div>
				))}
			</div>
		</div>
	)
}

export function LogPanel({ logs, terminalRef }: { logs: string[]; terminalRef: RefObject<HTMLDivElement | null> }) {
	return (
		<Card className="flex min-h-0 flex-1 flex-col gap-0 overflow-hidden p-4">
			<div className="mb-2.5 flex shrink-0 items-center gap-2 px-1 text-xs font-semibold">
				<TerminalWindowIcon className="text-primary size-[18px]" />
				<span className="font-display text-on-surface">Activity Log</span>
			</div>
			<div
				ref={terminalRef}
				className="bg-surface-container-lowest text-on-surface min-h-36 flex-1 overflow-auto rounded-[20px] p-4 font-mono text-xs leading-relaxed"
			>
				{logs.map((line, index) => (
					<div
						key={`${line}-${index}`}
						className={cn("whitespace-pre-wrap", line.includes("ERROR:") && "text-error font-medium")}
					>
						{line}
					</div>
				))}
			</div>
		</Card>
	)
}
