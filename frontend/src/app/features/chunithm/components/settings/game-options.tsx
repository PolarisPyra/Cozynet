import { useEffect, useMemo, useRef, useState } from "react"

import {
	ArrowCounterClockwiseIcon,
	DownloadSimpleIcon,
	FloppyDiskIcon,
	GameControllerIcon,
	GridFourIcon,
	MonitorIcon,
	SpeakerHighIcon,
	SpeakerSlashIcon,
	UploadSimpleIcon
} from "@phosphor-icons/react"
import { toast } from "sonner"
import { z } from "zod"

import { useChunithmVersion, useGameOptions, useUpdateGameOptions } from "@/app/features/chunithm/hooks"
import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { Switch } from "@/app/shared/components/ui/switch"
import { cn } from "@/app/shared/utils"

type OptionsTab = "gameplay" | "audio" | "display" | "field"

const OPTIONS_TABS: { id: OptionsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
	{ id: "gameplay", label: "Gameplay", icon: GameControllerIcon },
	{ id: "audio", label: "Audio", icon: SpeakerHighIcon },
	{ id: "display", label: "Display", icon: MonitorIcon },
	{ id: "field", label: "Field", icon: GridFourIcon }
]

const SPEED_OPTIONS = (() => {
	const list: { value: number; label: string }[] = []
	for (let speed = 1; speed <= 15; speed += 0.25) {
		list.push({ value: Math.floor((speed - 1) / 0.25), label: speed.toFixed(2) })
	}
	for (let speed = 16; speed <= 20; speed++) {
		list.push({ value: 56 + (speed - 15), label: speed === 20 ? "SONIC" : speed.toFixed(2) })
	}
	return list
})()

const OFFSET_OPTIONS = Array.from({ length: 41 }, (_, i) => {
	const displayValue = i / 10 - 2
	return {
		value: i,
		label: displayValue > 0 ? `+${displayValue.toFixed(1)}` : displayValue.toFixed(1)
	}
})

const TAP_SOUNDS = [
	"Default",
	"Clap",
	"Rain",
	"Wood Block",
	"Bell",
	"Kick & Cymbal",
	"Short Clap",
	"Japanese Taiko",
	"maimai",
	"Ongeki"
]

const SOUND_CONDITIONS = ["Skill Trigger", "MISS", "ATTACK", "JUSTICE"]
const JUDGEMENT_POSITIONS = ["Bottom", "Middle", "Top", "Heaven"]
const DISPLAY_OPTIONS = ["Judgement Only", "Show All", "Fast/Late Only", "OFF"]
const TRACK_SKIP_OPTIONS = ["OFF", "S", "S+", "SS", "SS+", "SSS", "SSS+", "MY BEST"]
const GUIDE_LINE_OPTIONS = ["OFF", "2 Div", "4 Div", "8 Div", "16 Div"]
const FIELD_COLOR_OPTIONS = ["-5", "-4", "-3", "-2", "-1", "0"]
const FIELD_WALL_OPTIONS = Array.from({ length: 17 }, (_, i) => ({
	value: i.toString(),
	label: i === 0 ? "0 (OFF)" : i.toString()
}))
const FIELD_INFO_OPTIONS = [
	"OFF",
	"COMBO",
	"SCORE+",
	"SCORE-",
	"BORDER/S",
	"BORDER/S+",
	"BORDER/SS",
	"BORDER/SS+",
	"BORDER/SSS",
	"BORDER/SSS+",
	"BORDER/MY BEST"
]

const VOLUME_CHANNELS = [
	{ key: "guideSound", label: "Guide" },
	{ key: "successTap", label: "TAP" },
	{ key: "successExTap", label: "ExTAP" },
	{ key: "successSlideHold", label: "HOLD / SLIDE" },
	{ key: "successAir", label: "AIR / ACTION" },
	{ key: "successFlick", label: "FLICK" },
	{ key: "successSkill", label: "Skill / LIFE" }
] as const

const GAMEPLAY_TOGGLES = [
	{ key: "mirrorFumen", label: "Mirror Track" },
	{ key: "matching", label: "Cab-to-Cab Matching" },
	{ key: "playerLevel", label: "Level Display" },
	{ key: "rating", label: "Rating Display" },
	{ key: "categoryDetail", label: "Overpower Display" }
] as const

const importedGameOptionsSchema = z.object({
	speed: z.number().int().min(0).max(61).optional(),
	speed_120: z.number().int().min(0).max(61).optional(),
	mirrorFumen: z.number().int().min(0).max(1).optional(),
	trackSkip: z.number().int().min(0).max(7).optional(),
	judgeTimingOffset: z.number().int().min(0).max(40).optional(),
	judgeTimingOffset_120: z.number().int().min(0).max(40).optional(),
	playTimingOffset: z.number().int().min(0).max(40).optional(),
	playTimingOffset_120: z.number().int().min(0).max(40).optional(),
	matching: z.number().int().min(0).max(1).optional(),
	playerLevel: z.number().int().min(0).max(1).optional(),
	rating: z.number().int().min(0).max(1).optional(),
	categoryDetail: z.number().int().min(0).max(1).optional(),
	guideSound: z.number().int().min(0).max(10).optional(),
	successTapTimbre: z.number().int().min(0).max(9).optional(),
	successTap: z.number().int().min(0).max(10).optional(),
	successExTap: z.number().int().min(0).max(10).optional(),
	successSlideHold: z.number().int().min(0).max(10).optional(),
	successAir: z.number().int().min(0).max(10).optional(),
	successFlick: z.number().int().min(0).max(10).optional(),
	successSkill: z.number().int().min(0).max(10).optional(),
	judgeAppendSe: z.number().int().min(0).max(3).optional(),
	judgePos: z.number().int().min(0).max(3).optional(),
	judgeCritical: z.number().int().min(0).max(3).optional(),
	judgeJustice: z.number().int().min(0).max(3).optional(),
	judgeAttack: z.number().int().min(0).max(3).optional(),
	guideLine: z.number().int().min(0).max(4).optional(),
	fieldColor: z.number().int().min(0).max(5).optional(),
	fieldWallPosition: z.number().int().min(0).max(16).optional(),
	fieldWallPosition_120: z.number().int().min(0).max(16).optional(),
	bgInfo: z.number().int().min(0).max(10).optional()
})

function SelectTile({
	id,
	label,
	value,
	options,
	onChange
}: {
	id: string
	label: string
	value: string
	options: { value: string; label: string }[]
	onChange: (value: string) => void
}) {
	return (
		<div className="bg-surface-container flex flex-col gap-1.5 rounded-[16px] p-3">
			<Label htmlFor={id} className="text-on-surface-variant text-xs font-semibold">
				{label}
			</Label>
			<Select value={value} onValueChange={onChange}>
				<SelectTrigger id={id} size="sm" className="w-full rounded-[12px] text-xs">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{options.map(option => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	)
}

function ToggleTile({
	id,
	label,
	checked,
	onChange
}: {
	id: string
	label: string
	checked: boolean
	onChange: (checked: boolean) => void
}) {
	return (
		<label
			htmlFor={id}
			className={cn(
				"m3-spring-fast flex cursor-pointer items-center justify-between gap-3 rounded-[16px] px-3.5 py-3 select-none",
				checked
					? "bg-surface-container-high"
					: "bg-surface-container hover:bg-surface-container-high"
			)}
		>
			<span className="text-on-surface text-xs font-semibold">{label}</span>
			<Switch id={id} checked={checked} onCheckedChange={onChange} />
		</label>
	)
}

function VolumeTile({
	label,
	value,
	onChange
}: {
	label: string
	value: number
	onChange: (value: number) => void
}) {
	return (
		<div className="bg-surface-container flex flex-col gap-2.5 rounded-[16px] p-3.5">
			<div className="flex items-center justify-between gap-2">
				<span className="text-on-surface text-xs font-semibold">{label}</span>
				<span
					className={cn(
						"rounded-full px-2 py-0.5 font-mono text-[11px] font-bold",
						value === 0
							? "bg-surface-container-high text-on-surface-variant"
							: "bg-primary/15 text-primary"
					)}
				>
					{value === 0 ? "OFF" : value}
				</span>
			</div>

			<div className="flex items-center gap-1">
				<button
					type="button"
					onClick={() => onChange(0)}
					aria-label={`Mute ${label}`}
					className={cn(
						"m3-spring-fast flex h-6 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[10px] font-bold transition-colors",
						value === 0
							? "bg-surface-container-highest text-on-surface"
							: "bg-surface-container-low/80 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
					)}
				>
					<SpeakerSlashIcon className="size-3.5" />
				</button>

				<div className="grid flex-1 grid-cols-10 gap-1">
					{Array.from({ length: 10 }, (_, idx) => {
						const level = idx + 1
						const active = value >= level
						return (
							<button
								key={level}
								type="button"
								onClick={() => onChange(level)}
								aria-label={`${label} volume ${level}`}
								className={cn(
									"m3-spring-fast h-6 cursor-pointer rounded-[6px] transition-colors",
									active
										? "bg-primary hover:brightness-110"
										: "bg-surface-container-low/90 hover:bg-surface-container-highest dark:bg-surface-container-high/80"
								)}
							/>
						)
					})}
				</div>
			</div>
		</div>
	)
}

const SEGMENTED_GRID_CLASS: Record<number, string> = {
	2: "grid-cols-2",
	3: "grid-cols-3",
	4: "grid-cols-2 sm:grid-cols-4",
	5: "grid-cols-3 sm:grid-cols-5",
	6: "grid-cols-3 sm:grid-cols-6"
}

function SegmentedTile({
	label,
	value,
	options,
	columns = 4,
	onChange
}: {
	label: string
	value: number
	options: string[]
	columns?: number
	onChange: (value: number) => void
}) {
	const trackRef = useRef<HTMLDivElement>(null)

	return (
		<div className="bg-surface-container flex flex-col gap-3 rounded-[18px] p-4">
			<span className="text-on-surface text-xs font-semibold">{label}</span>
			<div
				ref={trackRef}
				role="radiogroup"
				aria-label={label}
				className={cn(
					"relative grid gap-2.5",
					SEGMENTED_GRID_CLASS[columns] ?? "grid-cols-2 sm:grid-cols-4"
				)}
			>
				<SlidingIndicator
					containerRef={trackRef}
					activeKey={value}
					activeSelector=':scope > [aria-checked="true"]'
					className="rounded-full"
				/>
				{options.map((option, index) => {
					const selected = value === index
					return (
						<button
							key={option}
							type="button"
							role="radio"
							aria-checked={selected}
							onClick={() => onChange(index)}
							className={cn(
								"relative z-10 cursor-pointer truncate rounded-full px-3.5 py-2.5 text-xs font-semibold transition-colors duration-200 select-none focus-visible:outline-none",
								selected
									? "bg-transparent text-on-primary"
									: "bg-surface-container-high/85 text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface"
							)}
						>
							{option}
						</button>
					)
				})}
			</div>
		</div>
	)
}

const ChunithmGameOptions = () => {
	const version = useChunithmVersion()
	const { data: options, isLoading } = useGameOptions()
	const { mutate: updateOptions, isPending } = useUpdateGameOptions()
	const fileInputRef = useRef<HTMLInputElement>(null)
	const tabsRef = useRef<HTMLDivElement>(null)

	const [activeTab, setActiveTab] = useState<OptionsTab>("gameplay")
	const [formData, setFormData] = useState<Record<string, number>>({})
	const [initialData, setInitialData] = useState<Record<string, number>>({})

	useEffect(() => {
		if (options) {
			const loaded: Record<string, number> = {}
			Object.entries(options).forEach(([key, value]) => {
				if (typeof value === "number") {
					loaded[key] = value
				}
			})
			setFormData(loaded)
			setInitialData(loaded)
		}
	}, [options])

	const isDirty = useMemo(() => {
		const keys = new Set([...Object.keys(initialData), ...Object.keys(formData)])
		for (const key of keys) {
			if (formData[key] !== initialData[key]) return true
		}
		return false
	}, [formData, initialData])

	const setNumericOption = (key: string, value: number) => {
		setFormData(prev => ({ ...prev, [key]: value }))
	}

	const handleSubmit = () => {
		updateOptions(formData, {
			onSuccess: () => {
				setInitialData(formData)
				toast.success("Game options updated successfully!")
			},
			onError: () => {
				toast.error("Failed to update game options")
			}
		})
	}

	const handleExport = () => {
		const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(formData))
		const downloadAnchorNode = document.createElement("a")
		downloadAnchorNode.setAttribute("href", dataStr)
		downloadAnchorNode.setAttribute("download", "chunithm_game_options.json")
		document.body.appendChild(downloadAnchorNode)
		downloadAnchorNode.click()
		downloadAnchorNode.remove()
		toast.success("Options exported successfully!")
	}

	const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0]
		if (file) {
			const reader = new FileReader()
			reader.onload = e => {
				try {
					const parsed = importedGameOptionsSchema.safeParse(JSON.parse(e.target?.result as string))
					if (!parsed.success || Object.keys(parsed.data).length === 0) {
						toast.error("Invalid game options file format")
						return
					}
					setFormData(prev => ({ ...prev, ...parsed.data }))
					toast.success("Options imported successfully!")
				} catch {
					toast.error("Failed to parse imported file")
				}
			}
			reader.readAsText(file)
		}
		event.target.value = ""
	}

	if (!version || version < 12) {
		return (
			<section className="bg-surface-container-low flex w-full flex-col items-center justify-center rounded-[24px] p-8 text-center">
				<h2 className="font-display text-on-surface text-base font-bold">Game Options</h2>
				<p className="text-on-surface-variant mt-2 max-w-sm text-sm">
					Available for CHUNITHM NEW (version 12) and above. Switch your active version above to configure options.
				</p>
			</section>
		)
	}

	if (isLoading) {
		return (
			<section className="bg-surface-container-low text-on-surface-variant flex w-full items-center justify-center gap-3 rounded-[24px] p-8 text-sm">
				<Spinner size={20} />
				<span>Loading game options...</span>
			</section>
		)
	}

	return (
		<section className="bg-surface-container-low flex w-full flex-col gap-4 rounded-[24px] p-5">
			{/* Top Toolbar: Tabs + Import/Export/Save */}
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
				<div
					ref={tabsRef}
					role="tablist"
					aria-label="Game options category"
					className="bg-surface-container relative flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1"
				>
					<SlidingIndicator containerRef={tabsRef} activeKey={activeTab} />
					{OPTIONS_TABS.map(tab => {
						const Icon = tab.icon
						const active = activeTab === tab.id
						return (
							<button
								key={tab.id}
								type="button"
								role="tab"
								aria-selected={active}
								onClick={() => setActiveTab(tab.id)}
								className={cn(
									"relative z-10 inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors duration-200 select-none focus-visible:outline-none",
									active
										? "text-on-primary"
										: "text-on-surface-variant hover:bg-surface-container-high/65 hover:text-on-surface"
								)}
							>
								<Icon className="size-4" />
								{tab.label}
							</button>
						)
					})}
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<Button onClick={handleExport} variant="tonal" size="sm" className="h-8 px-3 text-xs">
						<DownloadSimpleIcon className="size-4" />
						Export
					</Button>
					<Button onClick={() => fileInputRef.current?.click()} variant="tonal" size="sm" className="h-8 px-3 text-xs">
						<UploadSimpleIcon className="size-4" />
						Import
					</Button>
					<input ref={fileInputRef} type="file" accept=".json" onChange={handleImport} className="hidden" />

					{isDirty && (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={() => setFormData(initialData)}
							className="h-8 px-3 text-xs"
						>
							<ArrowCounterClockwiseIcon className="size-4" />
							Reset
						</Button>
					)}

					<Button onClick={handleSubmit} disabled={isPending} size="sm" className="h-8 px-4 text-xs">
						<FloppyDiskIcon className="size-4" />
						{isPending ? "Saving..." : isDirty ? "Save Changes" : "Save Options"}
					</Button>
				</div>
			</div>

			{/* Active Category Body */}
			<div className="flex flex-col gap-4">
				{activeTab === "gameplay" && (
					<>
						<div className="space-y-2.5">
							<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
								Speed &amp; Timing
							</div>
							<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
								<SelectTile
									id="speed_120"
									label="Speed (120Hz)"
									value={(formData.speed_120 ?? 0).toString()}
									options={SPEED_OPTIONS.map(o => ({ value: o.value.toString(), label: o.label }))}
									onChange={v => setNumericOption("speed_120", parseInt(v, 10))}
								/>
								<SelectTile
									id="speed"
									label="Speed (60Hz)"
									value={(formData.speed ?? 0).toString()}
									options={SPEED_OPTIONS.map(o => ({ value: o.value.toString(), label: o.label }))}
									onChange={v => setNumericOption("speed", parseInt(v, 10))}
								/>
								<SelectTile
									id="trackSkip"
									label="Track Skip"
									value={(formData.trackSkip ?? 0).toString()}
									options={TRACK_SKIP_OPTIONS.map((label, idx) => ({ value: idx.toString(), label }))}
									onChange={v => setNumericOption("trackSkip", parseInt(v, 10))}
								/>
							</div>

							<div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
								<SelectTile
									id="playTimingOffset_120"
									label="Offset A (120Hz)"
									value={(formData.playTimingOffset_120 ?? 20).toString()}
									options={OFFSET_OPTIONS.map(o => ({ value: o.value.toString(), label: o.label }))}
									onChange={v => setNumericOption("playTimingOffset_120", parseInt(v, 10))}
								/>
								<SelectTile
									id="playTimingOffset"
									label="Offset A (60Hz)"
									value={(formData.playTimingOffset ?? 20).toString()}
									options={OFFSET_OPTIONS.map(o => ({ value: o.value.toString(), label: o.label }))}
									onChange={v => setNumericOption("playTimingOffset", parseInt(v, 10))}
								/>
								<SelectTile
									id="judgeTimingOffset_120"
									label="Offset B (120Hz)"
									value={(formData.judgeTimingOffset_120 ?? 20).toString()}
									options={OFFSET_OPTIONS.map(o => ({ value: o.value.toString(), label: o.label }))}
									onChange={v => setNumericOption("judgeTimingOffset_120", parseInt(v, 10))}
								/>
								<SelectTile
									id="judgeTimingOffset"
									label="Offset B (60Hz)"
									value={(formData.judgeTimingOffset ?? 20).toString()}
									options={OFFSET_OPTIONS.map(o => ({ value: o.value.toString(), label: o.label }))}
									onChange={v => setNumericOption("judgeTimingOffset", parseInt(v, 10))}
								/>
							</div>
						</div>

						<div className="space-y-2.5">
							<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
								Toggles
							</div>
							<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
								{GAMEPLAY_TOGGLES.map(item => (
									<ToggleTile
										key={item.key}
										id={item.key}
										label={item.label}
										checked={(formData[item.key] ?? 0) === 1}
										onChange={checked => setNumericOption(item.key, checked ? 1 : 0)}
									/>
								))}
							</div>
						</div>
					</>
				)}

				{activeTab === "audio" && (
					<>
						<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
							<SelectTile
								id="successTapTimbre"
								label="TAP Sound"
								value={(formData.successTapTimbre ?? 0).toString()}
								options={TAP_SOUNDS.map((label, idx) => ({ value: idx.toString(), label }))}
								onChange={v => setNumericOption("successTapTimbre", parseInt(v, 10))}
							/>
							<SelectTile
								id="judgeAppendSe"
								label="Sound Conditions"
								value={(formData.judgeAppendSe ?? 0).toString()}
								options={SOUND_CONDITIONS.map((label, idx) => ({ value: idx.toString(), label }))}
								onChange={v => setNumericOption("judgeAppendSe", parseInt(v, 10))}
							/>
						</div>

						<div className="space-y-2.5">
							<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
								Volume Mixer
							</div>
							<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
								{VOLUME_CHANNELS.map(channel => (
									<VolumeTile
										key={channel.key}
										label={channel.label}
										value={formData[channel.key] ?? 0}
										onChange={v => setNumericOption(channel.key, v)}
									/>
								))}
							</div>
						</div>
					</>
				)}

				{activeTab === "display" && (
					<div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
						<SegmentedTile
							label="Judgement Position"
							value={formData.judgePos ?? 0}
							options={JUDGEMENT_POSITIONS}
							columns={2}
							onChange={v => setNumericOption("judgePos", v)}
						/>
						<SegmentedTile
							label='Display "JUSTICE CRITICAL"'
							value={formData.judgeCritical ?? 0}
							options={DISPLAY_OPTIONS}
							columns={2}
							onChange={v => setNumericOption("judgeCritical", v)}
						/>
						<SegmentedTile
							label='Display "JUSTICE"'
							value={formData.judgeJustice ?? 0}
							options={DISPLAY_OPTIONS}
							columns={2}
							onChange={v => setNumericOption("judgeJustice", v)}
						/>
						<SegmentedTile
							label='Display "ATTACK"'
							value={formData.judgeAttack ?? 0}
							options={DISPLAY_OPTIONS}
							columns={2}
							onChange={v => setNumericOption("judgeAttack", v)}
						/>
					</div>
				)}

				{activeTab === "field" && (
					<div className="flex flex-col gap-3">
						<div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
							<SegmentedTile
								label="Guide Lines"
								value={formData.guideLine ?? 0}
								options={GUIDE_LINE_OPTIONS}
								columns={5}
								onChange={v => setNumericOption("guideLine", v)}
							/>
							<SegmentedTile
								label="Field Color Dampening"
								value={formData.fieldColor ?? 5}
								options={FIELD_COLOR_OPTIONS}
								columns={6}
								onChange={v => setNumericOption("fieldColor", v)}
							/>
						</div>

						<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
							<SelectTile
								id="fieldWallPosition_120"
								label="Field Wall (120Hz)"
								value={(formData.fieldWallPosition_120 ?? 0).toString()}
								options={FIELD_WALL_OPTIONS}
								onChange={v => setNumericOption("fieldWallPosition_120", parseInt(v, 10))}
							/>
							<SelectTile
								id="fieldWallPosition"
								label="Field Wall (60Hz)"
								value={(formData.fieldWallPosition ?? 0).toString()}
								options={FIELD_WALL_OPTIONS}
								onChange={v => setNumericOption("fieldWallPosition", parseInt(v, 10))}
							/>
							<SelectTile
								id="bgInfo"
								label="Field Info"
								value={(formData.bgInfo ?? 0).toString()}
								options={FIELD_INFO_OPTIONS.map((label, idx) => ({ value: idx.toString(), label }))}
								onChange={v => setNumericOption("bgInfo", parseInt(v, 10))}
							/>
						</div>
					</div>
				)}
			</div>
		</section>
	)
}

export default ChunithmGameOptions
