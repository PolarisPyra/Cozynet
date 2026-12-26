import { useId } from "react"

import { ArrowCounterClockwiseIcon, InfoIcon, WarningCircleIcon } from "@/components/icons"

import { Button } from "@/components/primitives/button"
import { Input } from "@/components/primitives/input"
import { RadioIndicator } from "@/components/primitives/radio-indicator"
import { Switch } from "@/components/primitives/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/primitives/tabs"
import { cn } from "@/app/shared/utils"

import type {
	HexModDef,
	ModValidationResult,
	MultiNumberModDef,
	NumberModDef,
	PatchModDef,
	PatchModValue,
	StandardModDef,
	UnionModDef
} from "../types"
import { bytesToHex, validateNumberRange } from "../utils/engine"

interface PatchCardProps {
	mod: PatchModDef
	value: PatchModValue
	validation?: ModValidationResult
	modified: boolean
	onChange: (next: PatchModValue) => void
}

function tryDecodeAscii(bytes: number[]): string | null {
	if (bytes.length === 0) return null
	let out = ""
	for (const b of bytes) {
		if (b < 0x20 || b > 0x7e) return null
		out += String.fromCharCode(b)
	}
	return out
}

function PatchMetaCallouts({
	tooltip,
	danger,
	invalidError
}: {
	tooltip?: string
	danger?: string
	invalidError?: string
}) {
	if (!tooltip && !danger && !invalidError) return null

	return (
		<div className="mt-2 flex flex-col gap-1.5">
			{tooltip && (
				<div className="bg-tone-info text-on-tone-info inline-flex w-fit max-w-full items-center gap-1.5 rounded-[12px] px-2.5 py-1 text-xs leading-snug font-medium">
					<InfoIcon weight="bold" className="size-3.5 shrink-0" />
					<span>{tooltip}</span>
				</div>
			)}
			{danger && (
				<div className="bg-tone-warning text-on-tone-warning inline-flex w-fit max-w-full items-center gap-1.5 rounded-[12px] px-2.5 py-1 text-xs leading-snug font-medium">
					<WarningCircleIcon weight="bold" className="size-3.5 shrink-0" />
					<span>{danger}</span>
				</div>
			)}
			{invalidError && (
				<div className="bg-error-container text-on-error-container inline-flex w-fit max-w-full items-center gap-1.5 rounded-[12px] px-2.5 py-1 text-xs leading-snug font-semibold">
					<WarningCircleIcon weight="bold" className="size-3.5 shrink-0" />
					<span>{invalidError}</span>
				</div>
			)}
		</div>
	)
}

function ModifiedChip() {
	return (
		<span className="bg-tone-accent text-on-tone-accent inline-flex h-5 shrink-0 items-center justify-center rounded-full px-2 text-[10px] leading-none font-bold tracking-wide uppercase">
			Modified
		</span>
	)
}

function StandardPatchCard({
	mod,
	enabled,
	validation,
	modified,
	onChange
}: {
	mod: StandardModDef
	enabled: boolean
	validation?: ModValidationResult
	modified: boolean
	onChange: (enabled: boolean) => void
}) {
	const id = useId()
	const invalidError = validation && !validation.valid ? validation.error : undefined

	return (
		<label
			htmlFor={id}
			className={cn(
				"m3-state-layer m3-effects-fast flex cursor-pointer items-start justify-between gap-4 rounded-[16px] px-4 py-3.5 select-none",
				enabled
					? "bg-success-container text-on-success-container"
					: "bg-surface-container-low text-on-surface hover:bg-surface-container-high/70",
				modified && "ring-primary/50 ring-1",
				invalidError && "ring-error/70 ring-1"
			)}
		>
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-center gap-2">
					<span
						className={cn(
							"text-sm leading-snug font-semibold",
							enabled ? "text-on-success-container" : "text-on-surface"
						)}
					>
						{mod.name}
					</span>
					{modified && <ModifiedChip />}
				</div>
				<PatchMetaCallouts tooltip={mod.tooltip} danger={mod.danger} invalidError={invalidError} />
			</div>
			<div className="shrink-0 pt-0.5">
				<Switch id={id} checked={enabled} onCheckedChange={onChange} />
			</div>
		</label>
	)
}

function UnionPatchCard({
	mod,
	selectedIndex,
	validation,
	modified,
	onChange
}: {
	mod: UnionModDef
	selectedIndex: number
	validation?: ModValidationResult
	modified: boolean
	onChange: (index: number) => void
}) {
	const invalidError = validation && !validation.valid ? validation.error : undefined
	const isActive = selectedIndex !== 0

	return (
		<div
			className={cn(
				"m3-effects-fast flex flex-col gap-3 rounded-[16px] p-4",
				isActive ? "bg-success-container text-on-success-container" : "bg-surface-container-low text-on-surface",
				modified && "ring-primary/50 ring-1",
				invalidError && "ring-error/70 ring-1"
			)}
		>
			<div className="min-w-0">
				<div className="flex flex-wrap items-center gap-2">
					<span
						className={cn(
							"text-sm leading-snug font-semibold",
							isActive ? "text-on-success-container" : "text-on-surface"
						)}
					>
						{mod.name}
					</span>
					{modified && <ModifiedChip />}
				</div>
				<PatchMetaCallouts tooltip={mod.tooltip} danger={mod.danger} invalidError={invalidError} />
			</div>

			<div
				role="radiogroup"
				aria-label={mod.name}
				className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
			>
				{mod.patches.map((option, idx) => {
					const selected = selectedIndex === idx
					const selectedActive = selected && idx !== 0
					return (
						<button
							key={`${option.name}-${idx}`}
							type="button"
							role="radio"
							aria-checked={selected}
							onClick={() => onChange(idx)}
							className={cn(
								"group/menu-item m3-state-layer m3-effects-fast focus-visible:ring-primary/60 flex cursor-pointer flex-col items-start gap-1.5 rounded-[14px] px-3.5 py-2.5 text-left outline-none focus-visible:ring-2",
								selectedActive
									? "bg-tone-success text-on-tone-success"
									: selected
										? "bg-secondary-container text-on-secondary-container"
										: "bg-surface-container text-on-surface hover:bg-surface-container-highest"
							)}
						>
							<div className="flex w-full items-center gap-2.5">
								<RadioIndicator
									selected={selected}
									className={
										selectedActive
											? "text-on-tone-success"
											: selected
												? "text-on-secondary-container"
												: undefined
									}
								/>
								<span className="min-w-0 flex-1 text-xs leading-snug font-semibold">{option.name}</span>
								{idx === 0 && (
									<span
										className={cn(
											"inline-flex h-5 shrink-0 items-center justify-center rounded-full px-2 text-[10px] leading-none font-semibold",
											selected
												? "bg-primary-container text-on-primary-container"
												: "bg-surface-container-highest text-on-surface-variant"
										)}
									>
										Default
									</span>
								)}
							</div>
							{option.tooltip && (
								<span
									className={cn(
										"pl-7 text-[11px] leading-snug",
										selectedActive
											? "text-on-tone-success/85"
											: selected
												? "text-on-secondary-container/85"
												: "text-on-surface-variant"
									)}
								>
									{option.tooltip}
								</span>
							)}
							{option.danger && (
								<span className="bg-tone-warning text-on-tone-warning ml-7 rounded-[8px] px-2 py-0.5 text-[11px] leading-snug font-medium">
									{option.danger}
								</span>
							)}
						</button>
					)
				})}
			</div>
		</div>
	)
}

function NumberPatchCard({
	mod,
	value,
	validation,
	modified,
	onChange
}: {
	mod: NumberModDef | MultiNumberModDef
	value: string
	validation?: ModValidationResult
	modified: boolean
	onChange: (value: string) => void
}) {
	const id = useId()
	const invalidError = validation && !validation.valid ? validation.error : undefined
	const rangeError = validateNumberRange(mod, value)
	const defaultVal = mod.type === "multiNumber" ? mod.defaultValue : undefined
	const isAtDefault = defaultVal !== undefined && value.trim() === String(defaultVal)
	const isActive = (defaultVal !== undefined && !isAtDefault) || modified

	const rangeLabel =
		mod.min !== undefined && mod.max !== undefined
			? `${mod.min} to ${mod.max}`
			: mod.min !== undefined
				? `Min ${mod.min}`
				: mod.max !== undefined
					? `Max ${mod.max}`
					: null

	return (
		<div
			className={cn(
				"m3-effects-fast flex flex-col gap-3 rounded-[16px] p-4 sm:flex-row sm:items-start sm:justify-between",
				isActive ? "bg-success-container text-on-success-container" : "bg-surface-container-low text-on-surface",
				modified && "ring-primary/50 ring-1",
				(invalidError || rangeError) && "ring-error/70 ring-1"
			)}
		>
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-center gap-2">
					<label
						htmlFor={id}
						className={cn(
							"text-sm leading-snug font-semibold",
							isActive ? "text-on-success-container" : "text-on-surface"
						)}
					>
						{mod.name}
					</label>
					{rangeLabel && (
						<span className="bg-surface-container-highest text-on-surface-variant inline-flex h-5 items-center justify-center rounded-full px-2.5 font-mono text-[11px] leading-none font-medium tabular-nums">
							{rangeLabel}
						</span>
					)}
					{modified && <ModifiedChip />}
				</div>
				<PatchMetaCallouts tooltip={mod.tooltip} danger={mod.danger} invalidError={invalidError} />
				{rangeError && <p className="text-error mt-1.5 text-xs font-medium">{rangeError}</p>}
			</div>

			<div className="flex shrink-0 items-center gap-2 sm:pt-0.5">
				{defaultVal !== undefined && !isAtDefault && (
					<Button
						type="button"
						variant="tonal"
						size="sm"
						onClick={() => onChange(String(defaultVal))}
						className="h-9 px-3 text-xs"
					>
						<ArrowCounterClockwiseIcon className="size-3.5 shrink-0" />
						<span className="leading-none">Default ({defaultVal})</span>
					</Button>
				)}
				<Input
					id={id}
					type="number"
					step={1}
					min={mod.min}
					max={mod.max}
					value={value}
					onChange={e => onChange(e.target.value)}
					className="h-9 w-28 rounded-[14px] text-right font-mono text-xs font-semibold tabular-nums"
				/>
			</div>
		</div>
	)
}

function HexPatchCard({
	mod,
	mode,
	hex,
	validation,
	modified,
	onChange
}: {
	mod: HexModDef
	mode: "default" | "custom"
	hex: string
	validation?: ModValidationResult
	modified: boolean
	onChange: (mode: "default" | "custom", hex: string) => void
}) {
	const id = useId()
	const defaultHex = bytesToHex(mod.off)
	const defaultAscii = tryDecodeAscii(mod.off)
	const expectedHexLen = mod.off.length * 2
	const cleaned = hex.replace(/\s+/g, "")
	const hexValid = mode === "default" || (/^[0-9a-fA-F]+$/.test(cleaned) && cleaned.length === expectedHexLen)
	const invalidError = validation && !validation.valid ? validation.error : undefined

	const isActive = mode === "custom"

	return (
		<div
			className={cn(
				"m3-effects-fast flex flex-col gap-3 rounded-[16px] p-4",
				isActive ? "bg-success-container text-on-success-container" : "bg-surface-container-low text-on-surface",
				modified && "ring-primary/50 ring-1",
				(invalidError || !hexValid) && "ring-error/70 ring-1"
			)}
		>
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-2">
						<span
							className={cn(
								"text-sm leading-snug font-semibold",
								isActive ? "text-on-success-container" : "text-on-surface"
							)}
						>
							{mod.name}
						</span>
						<span className="bg-surface-container-highest text-on-surface-variant inline-flex h-5 items-center justify-center rounded-full px-2.5 font-mono text-[11px] leading-none font-medium tabular-nums">
							{mod.off.length} bytes
						</span>
						{modified && <ModifiedChip />}
					</div>
					<PatchMetaCallouts tooltip={mod.tooltip} danger={mod.danger} invalidError={invalidError} />
				</div>

				<Tabs
					value={mode}
					onValueChange={next => {
						const nextMode = next === "custom" ? "custom" : "default"
						onChange(nextMode, nextMode === "custom" && !hex ? defaultHex : hex)
					}}
					className="shrink-0 gap-0"
				>
					<TabsList
						aria-label={`${mod.name} mode`}
						className="bg-surface-container inline-grid h-9 grid-cols-2"
					>
						<TabsTrigger value="default" className="w-full px-3 text-xs">
							Default
						</TabsTrigger>
						<TabsTrigger value="custom" className="w-full px-3 text-xs">
							Custom
						</TabsTrigger>
					</TabsList>
				</Tabs>
			</div>

			{mode === "default" ? (
				<div className="bg-surface-container flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3.5 py-2.5 text-xs">
					<span className="text-on-surface-variant font-medium">Default bytes</span>
					<div className="flex flex-wrap items-center gap-2">
						{defaultAscii && (
							<span className="bg-surface-container-highest text-on-surface inline-flex h-5 items-center justify-center rounded-full px-2.5 font-mono text-[11px] leading-none">
								&quot;{defaultAscii}&quot;
							</span>
						)}
						<code className="text-on-surface font-mono text-xs tabular-nums">{defaultHex}</code>
					</div>
				</div>
			) : (
				<div className="space-y-1.5">
					<div className="flex items-center justify-between gap-2">
						<label htmlFor={id} className="text-on-success-container/85 text-xs font-medium">
							Custom {mod.off.length}-byte hex value
						</label>
						<span
							className={cn(
								"font-mono text-[11px] font-semibold tabular-nums",
								cleaned.length === expectedHexLen && /^[0-9a-fA-F]*$/.test(cleaned)
									? "text-on-success-container/85"
									: "text-error"
							)}
						>
							{cleaned.length}/{expectedHexLen} hex chars
						</span>
					</div>
					<Input
						id={id}
						type="text"
						value={hex}
						onChange={e => onChange("custom", e.target.value.toUpperCase())}
						placeholder={defaultHex}
						spellCheck={false}
						className="h-9 rounded-[14px] font-mono text-xs uppercase tabular-nums"
					/>
					{!hexValid && (
						<p className="text-error text-xs font-medium">
							Enter exactly {expectedHexLen} hexadecimal characters (0-9, A-F).
						</p>
					)}
				</div>
			)}
		</div>
	)
}

export function PatchCard({ mod, value, validation, modified, onChange }: PatchCardProps) {
	switch (mod.type) {
		case "standard":
			return (
				<StandardPatchCard
					mod={mod}
					enabled={value.type === "standard" ? value.enabled : false}
					validation={validation}
					modified={modified}
					onChange={enabled => onChange({ type: "standard", enabled })}
				/>
			)
		case "union":
			return (
				<UnionPatchCard
					mod={mod}
					selectedIndex={value.type === "union" ? value.selectedIndex : 0}
					validation={validation}
					modified={modified}
					onChange={selectedIndex => onChange({ type: "union", selectedIndex })}
				/>
			)
		case "number":
			return (
				<NumberPatchCard
					mod={mod}
					value={value.type === "number" ? value.value : ""}
					validation={validation}
					modified={modified}
					onChange={val => onChange({ type: "number", value: val })}
				/>
			)
		case "multiNumber":
			return (
				<NumberPatchCard
					mod={mod}
					value={value.type === "multiNumber" ? value.value : String(mod.defaultValue)}
					validation={validation}
					modified={modified}
					onChange={val => onChange({ type: "multiNumber", value: val })}
				/>
			)
		case "hex":
			return (
				<HexPatchCard
					mod={mod}
					mode={value.type === "hex" ? value.mode : "default"}
					hex={value.type === "hex" ? value.hex : ""}
					validation={validation}
					modified={modified}
					onChange={(mode, hex) => onChange({ type: "hex", mode, hex })}
				/>
			)
	}
}
