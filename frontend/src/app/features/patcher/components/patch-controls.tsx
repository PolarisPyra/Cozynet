import { useId, useRef } from "react"

import { ArrowCounterClockwiseIcon, InfoIcon, WarningCircleIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { Switch } from "@/app/shared/components/ui/switch"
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
				<p className="text-on-surface-variant flex items-start gap-1.5 text-xs leading-relaxed">
					<InfoIcon className="mt-0.5 size-3.5 shrink-0 opacity-80" />
					<span>{tooltip}</span>
				</p>
			)}
			{danger && (
				<div className="bg-error-container/80 text-on-error-container inline-flex w-fit max-w-full items-start gap-1.5 rounded-[12px] px-2.5 py-1 text-xs font-medium">
					<WarningCircleIcon weight="bold" className="mt-0.5 size-3.5 shrink-0" />
					<span>{danger}</span>
				</div>
			)}
			{invalidError && (
				<div className="bg-error-container text-on-error-container inline-flex w-fit max-w-full items-start gap-1.5 rounded-[12px] px-2.5 py-1 text-xs font-semibold">
					<WarningCircleIcon weight="bold" className="mt-0.5 size-3.5 shrink-0" />
					<span>{invalidError}</span>
				</div>
			)}
		</div>
	)
}

function ModifiedChip() {
	return (
		<span className="bg-primary/15 text-primary shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase">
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
				"m3-spring-fast flex cursor-pointer items-start justify-between gap-4 rounded-[20px] px-4 py-3.5 select-none",
				enabled
					? "bg-surface-container-high"
					: "bg-surface-container hover:bg-surface-container-high/80",
				modified && "ring-1 ring-primary/40",
				invalidError && "ring-1 ring-error/60"
			)}
		>
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-center gap-2">
					<span className="text-on-surface text-sm font-semibold leading-snug">{mod.name}</span>
					{modified && <ModifiedChip />}
				</div>
				<PatchMetaCallouts tooltip={mod.tooltip} danger={mod.danger} invalidError={invalidError} />
			</div>
			<div className="pt-0.5">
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

	return (
		<div
			className={cn(
				"m3-spring-fast bg-surface-container flex flex-col gap-3 rounded-[20px] p-4",
				selectedIndex !== 0 && "bg-surface-container-high",
				modified && "ring-1 ring-primary/40",
				invalidError && "ring-1 ring-error/60"
			)}
		>
			<div className="min-w-0">
				<div className="flex flex-wrap items-center gap-2">
					<span className="text-on-surface text-sm font-semibold">{mod.name}</span>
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
					return (
						<button
							key={`${option.name}-${idx}`}
							type="button"
							role="radio"
							aria-checked={selected}
							onClick={() => onChange(idx)}
							className={cn(
								"m3-spring-fast flex cursor-pointer flex-col items-start gap-1 rounded-[16px] px-3.5 py-2.5 text-left outline-none",
								selected
									? "bg-secondary-container text-on-secondary-container"
									: "bg-surface-container-low/80 text-on-surface hover:bg-surface-container-highest"
							)}
						>
							<div className="flex w-full items-center gap-2.5">
								<span
									className={cn(
										"flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
										selected ? "border-on-secondary-container" : "border-outline"
									)}
								>
									{selected && <span className="bg-on-secondary-container size-2 rounded-full" />}
								</span>
								<span className="min-w-0 flex-1 text-xs font-semibold leading-snug">{option.name}</span>
								{idx === 0 && (
									<span
										className={cn(
											"shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
											selected
												? "bg-on-secondary-container/15 text-on-secondary-container"
												: "bg-surface-container-high text-on-surface-variant"
										)}
									>
										Default
									</span>
								)}
							</div>
							{option.tooltip && (
								<span
									className={cn(
										"pl-6.5 text-[11px] leading-snug",
										selected ? "text-on-secondary-container/80" : "text-on-surface-variant"
									)}
								>
									{option.tooltip}
								</span>
							)}
							{option.danger && (
								<span className="bg-error-container text-on-error-container ml-6.5 rounded-md px-2 py-0.5 text-[11px] font-medium">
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
				"m3-spring-fast bg-surface-container flex flex-col gap-3 rounded-[20px] p-4 sm:flex-row sm:items-start sm:justify-between",
				modified && "bg-surface-container-high ring-1 ring-primary/40",
				(invalidError || rangeError) && "ring-1 ring-error/60"
			)}
		>
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-center gap-2">
					<label htmlFor={id} className="text-on-surface text-sm font-semibold">
						{mod.name}
					</label>
					{rangeLabel && (
						<span className="bg-surface-container-low text-on-surface-variant rounded-full px-2 py-0.5 font-mono text-[11px] font-medium">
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
						<ArrowCounterClockwiseIcon className="size-3.5" />
						Default ({defaultVal})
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
					className="h-9 w-28 rounded-[12px] text-right font-mono text-xs font-semibold"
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
	const tabsRef = useRef<HTMLDivElement>(null)
	const defaultHex = bytesToHex(mod.off)
	const defaultAscii = tryDecodeAscii(mod.off)
	const expectedHexLen = mod.off.length * 2
	const cleaned = hex.replace(/\s+/g, "")
	const hexValid = mode === "default" || (/^[0-9a-fA-F]+$/.test(cleaned) && cleaned.length === expectedHexLen)
	const invalidError = validation && !validation.valid ? validation.error : undefined

	return (
		<div
			className={cn(
				"m3-spring-fast bg-surface-container flex flex-col gap-3 rounded-[20px] p-4",
				mode === "custom" && "bg-surface-container-high",
				modified && "ring-1 ring-primary/40",
				(invalidError || !hexValid) && "ring-1 ring-error/60"
			)}
		>
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-on-surface text-sm font-semibold">{mod.name}</span>
						<span className="bg-surface-container-low text-on-surface-variant rounded-full px-2 py-0.5 font-mono text-[11px] font-medium">
							{mod.off.length} bytes
						</span>
						{modified && <ModifiedChip />}
					</div>
					<PatchMetaCallouts tooltip={mod.tooltip} danger={mod.danger} invalidError={invalidError} />
				</div>

				<div
					ref={tabsRef}
					role="tablist"
					aria-label={`${mod.name} mode`}
					className="bg-surface-container-low relative inline-flex shrink-0 items-center gap-1 rounded-full p-1"
				>
					<SlidingIndicator containerRef={tabsRef} activeKey={mode} />
					{(["default", "custom"] as const).map(tab => {
						const active = mode === tab
						return (
							<button
								key={tab}
								type="button"
								role="tab"
								aria-selected={active}
								onClick={() => onChange(tab, tab === "custom" && !hex ? defaultHex : hex)}
								className={cn(
									"relative z-10 inline-flex h-7 cursor-pointer items-center rounded-full px-3 text-xs font-semibold capitalize transition-colors select-none outline-none",
									active ? "text-on-primary" : "text-on-surface-variant hover:text-on-surface"
								)}
							>
								{tab}
							</button>
						)
					})}
				</div>
			</div>

			{mode === "default" ? (
				<div className="bg-surface-container-low/80 flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3.5 py-2.5 text-xs">
					<span className="text-on-surface-variant font-medium">Default bytes</span>
					<div className="flex flex-wrap items-center gap-2">
						{defaultAscii && (
							<span className="bg-surface-container-high text-on-surface rounded-md px-2 py-0.5 font-mono text-[11px]">
								&quot;{defaultAscii}&quot;
							</span>
						)}
						<code className="text-on-surface font-mono text-xs">{defaultHex}</code>
					</div>
				</div>
			) : (
				<div className="space-y-1.5">
					<div className="flex items-center justify-between gap-2">
						<label htmlFor={id} className="text-on-surface-variant text-xs font-semibold">
							Custom {mod.off.length}-byte hex value
						</label>
						<span
							className={cn(
								"font-mono text-[11px] font-semibold",
								cleaned.length === expectedHexLen && /^[0-9a-fA-F]*$/.test(cleaned)
									? "text-primary"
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
						className="h-9 rounded-[12px] font-mono text-xs uppercase"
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
					hex={value.type === "hex" ? value.hex : bytesToHex(mod.off)}
					validation={validation}
					modified={modified}
					onChange={(mode, hex) => onChange({ type: "hex", mode, hex })}
				/>
			)
	}
}
