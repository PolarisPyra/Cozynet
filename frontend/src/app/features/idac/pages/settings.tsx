import { useMemo, useState } from "react"

import { SlidersHorizontalIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import {
	type IdacConfigPayload,
	useIdacConfig,
	useIdacVersion,
	useIdacVersions,
	useUpdateIdacConfig,
	useUpdateIdacUsername,
	useUpdateIdacVersion
} from "@/app/features/idac/hooks"
import Header from "@/app/shared/components/common/header"
import { PageLoader } from "@/app/shared/components/common/page-loader"
import { VersionManagement } from "@/app/shared/components/common/version-management"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue
} from "@/app/shared/components/ui/select"
import { Switch } from "@/app/shared/components/ui/switch"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import {
	IDAC_TRANSMISSION_OPTIONS,
	IDAC_VIEWPOINT_OPTIONS,
	IdacVersions
} from "@/app/shared/utils"

const DEFAULT_CONFIG: IdacConfigPayload = {
	steering_intensity: 5,
	transmission_type: 0,
	default_viewpoint: 0,
	bgm_volume: 5,
	se_volume: 5,
	master_volume: 5,
	store_battle_policy: 0,
	battle_onomatope_display: 1,
	cornering_guide: 1,
	minimap: 1,
	line_guide: 1,
	ghost: 1,
	race_exit: 0,
	result_skip: 0,
	stamp_select_skip: 0,
	visible_my_stats: 1,
	visible_rival_stats: 1
}

const TOGGLE_FIELDS: { key: keyof IdacConfigPayload; label: string; description: string }[] = [
	{ key: "cornering_guide", label: "Cornering Guide", description: "Show corner entry arrows on screen" },
	{ key: "line_guide", label: "Racing Line Guide", description: "Display suggested racing line on road" },
	{ key: "minimap", label: "Course Minimap", description: "Show course radar while driving" },
	{ key: "ghost", label: "Time Trial Ghost", description: "Display ghost car during Time Trials" },
	{
		key: "battle_onomatope_display",
		label: "Manga Sound Effects",
		description: "Show manga-style onomatopoeia during races"
	},
	{ key: "visible_my_stats", label: "Show My Stats", description: "Display your personal stats on the match screen" },
	{
		key: "visible_rival_stats",
		label: "Show Rival Stats",
		description: "Display opponent stats during battles"
	},
	{ key: "race_exit", label: "Allow Race Retire", description: "Enable retiring early from solo runs" },
	{ key: "result_skip", label: "Quick Result Skip", description: "Allow skipping post-race result animations" },
	{
		key: "stamp_select_skip",
		label: "Skip Stamp Prompt",
		description: "Skip post-battle chat stamp selection"
	}
]

export default function IdacSettingsPage() {
	const currentVersion = useIdacVersion()
	const { data: availableVersions } = useIdacVersions()
	const updateVersion = useUpdateIdacVersion()

	const { data, isLoading } = useIdacConfig()
	const updateUsername = useUpdateIdacUsername()
	const updateConfig = useUpdateIdacConfig()

	const [nameDraft, setNameDraft] = useState<string | null>(null)
	const [configDraft, setConfigDraft] = useState<IdacConfigPayload | null>(null)

	const serverConfig = useMemo<IdacConfigPayload>(() => {
		if (!data?.config) return DEFAULT_CONFIG
		return {
			steering_intensity: data.config.steering_intensity ?? 5,
			transmission_type: data.config.transmission_type ?? 0,
			default_viewpoint: data.config.default_viewpoint ?? 0,
			bgm_volume: data.config.bgm_volume ?? 5,
			se_volume: data.config.se_volume ?? 5,
			master_volume: data.config.master_volume ?? 5,
			store_battle_policy: data.config.store_battle_policy ?? 0,
			battle_onomatope_display: data.config.battle_onomatope_display ?? 1,
			cornering_guide: data.config.cornering_guide ?? 1,
			minimap: data.config.minimap ?? 1,
			line_guide: data.config.line_guide ?? 1,
			ghost: data.config.ghost ?? 1,
			race_exit: data.config.race_exit ?? 0,
			result_skip: data.config.result_skip ?? 0,
			stamp_select_skip: data.config.stamp_select_skip ?? 0,
			visible_my_stats: data.config.visible_my_stats ?? 1,
			visible_rival_stats: data.config.visible_rival_stats ?? 1
		}
	}, [data?.config])

	const driverName = nameDraft ?? data?.username ?? ""
	const config = configDraft ?? serverConfig
	const updateConfigDraft = (updater: (prev: IdacConfigPayload) => IdacConfigPayload) => {
		setConfigDraft(prev => updater(prev ?? serverConfig))
	}

	const handleSaveUsername = async (e: React.FormEvent) => {
		e.preventDefault()
		const trimmed = driverName.trim()
		if (!trimmed) {
			toast.error("Please enter a driver name")
			return
		}
		try {
			await updateUsername.mutateAsync(trimmed)
			setNameDraft(null)
			toast.success("Driver name updated")
		} catch {
			toast.error("Failed to update driver name")
		}
	}

	const handleSaveConfig = async () => {
		try {
			await updateConfig.mutateAsync(config)
			setConfigDraft(null)
			toast.success("Driving options saved")
		} catch {
			toast.error("Failed to save driving options")
		}
	}

	if (isLoading) {
		return (
			<Container>
				<Header title="Initial D Settings" />
				<Body>
					<PageLoader />
				</Body>
			</Container>
		)
	}

	return (
		<Container>
			<Header title="Initial D Settings" description="Driver name, active version, and cabinet driving options" />

			<Body className="gap-4 overflow-y-auto pb-8">
				{!data?.hasProfile ? (
					<EmptyState
						icon={<SlidersHorizontalIcon weight="duotone" />}
						title="No Initial D profile yet"
						description="Play a session on an Initial D THE ARCADE cabinet to unlock driver settings and driving options."
					/>
				) : (
					<>
						<section className="bg-surface-container-low flex w-full flex-col gap-2.5 rounded-[24px] p-5">
							<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
								Profile
							</div>
							<div className="bg-surface-container grid grid-cols-1 gap-4 rounded-[20px] p-4 md:grid-cols-2">
								<form onSubmit={handleSaveUsername} className="space-y-1.5">
									<label
										htmlFor="idac-driver-name"
										className="text-on-surface-variant block text-xs font-semibold"
									>
										Driver Name
									</label>
									<div className="flex items-center gap-2">
										<Input
											id="idac-driver-name"
											value={driverName}
											maxLength={16}
											onChange={e => setNameDraft(e.target.value)}
											placeholder="Enter driver name..."
											className="h-9 flex-1"
										/>
										<Button
											type="submit"
											size="sm"
											disabled={updateUsername.isPending || !driverName.trim()}
											className="h-9 shrink-0"
										>
											{updateUsername.isPending ? "Saving..." : "Save"}
										</Button>
									</div>
								</form>

								<VersionManagement
									embedded
									title="Game Version"
									currentVersion={currentVersion ?? data.userVersion ?? undefined}
									availableVersions={availableVersions}
									isUpdating={updateVersion.isPending}
									onUpdateVersion={version =>
										updateVersion.mutate(version, {
											onSuccess: () => toast.success("Initial D version updated"),
											onError: () => toast.error("Failed to update version")
										})
									}
									versions={IdacVersions}
								/>
							</div>
						</section>

						<section className="bg-surface-container-low flex w-full flex-col gap-4 rounded-[24px] p-5">
							<div className="flex items-center justify-between gap-2">
								<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
									Driving & Cabinet Options
								</div>
								<Button size="sm" onClick={handleSaveConfig} disabled={updateConfig.isPending}>
									{updateConfig.isPending ? "Saving..." : "Save Options"}
								</Button>
							</div>

							<div className="bg-surface-container grid grid-cols-1 gap-4 rounded-[20px] p-4 md:grid-cols-3">
								<div className="space-y-1.5">
									<label className="text-on-surface-variant block text-xs font-semibold">
										Transmission
									</label>
									<Select
										value={String(config.transmission_type)}
										onValueChange={v =>
											updateConfigDraft(prev => ({ ...prev, transmission_type: Number(v) }))
										}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{IDAC_TRANSMISSION_OPTIONS.map(opt => (
												<SelectItem key={opt.value} value={String(opt.value)}>
													{opt.label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>

								<div className="space-y-1.5">
									<label className="text-on-surface-variant block text-xs font-semibold">
										Default Viewpoint
									</label>
									<Select
										value={String(config.default_viewpoint)}
										onValueChange={v =>
											updateConfigDraft(prev => ({ ...prev, default_viewpoint: Number(v) }))
										}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{IDAC_VIEWPOINT_OPTIONS.map(opt => (
												<SelectItem key={opt.value} value={String(opt.value)}>
													{opt.label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>

								<div className="space-y-1.5">
									<label className="text-on-surface-variant block text-xs font-semibold">
										In-Store Battle Policy
									</label>
									<Select
										value={String(config.store_battle_policy)}
										onValueChange={v =>
											updateConfigDraft(prev => ({ ...prev, store_battle_policy: Number(v) }))
										}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{(data.storeBattlePolicies.length > 0
												? data.storeBattlePolicies
												: [{ itemId: 0, name: "Default" }]
											).map(opt => (
												<SelectItem key={opt.itemId} value={String(opt.itemId)}>
													{opt.name ?? `Policy #${opt.itemId}`}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							</div>

							{/* Sliders */}
							<div className="bg-surface-container grid grid-cols-1 gap-4 rounded-[20px] p-4 sm:grid-cols-2 lg:grid-cols-4">
								{(
									[
										{ key: "steering_intensity", label: "Steering Intensity" },
										{ key: "master_volume", label: "Master Volume" },
										{ key: "bgm_volume", label: "BGM Volume" },
										{ key: "se_volume", label: "SE Volume" }
									] as const
								).map(slider => (
									<div key={slider.key} className="space-y-2">
										<div className="flex items-center justify-between text-xs">
											<span className="text-on-surface-variant font-semibold">{slider.label}</span>
											<span className="text-on-surface font-mono font-bold tabular-nums">
												{config[slider.key]}
											</span>
										</div>
										<input
											type="range"
											min={0}
											max={10}
											value={config[slider.key]}
											onChange={e =>
												updateConfigDraft(prev => ({
													...prev,
													[slider.key]: Number(e.target.value)
												}))
											}
											className="accent-primary w-full cursor-pointer"
										/>
									</div>
								))}
							</div>

							{/* HUD & Assist Switches */}
							<div className="bg-surface-container grid grid-cols-1 gap-3 rounded-[20px] p-4 md:grid-cols-2">
								{TOGGLE_FIELDS.map(field => (
									<div
										key={field.key}
										className="bg-surface-container-low flex items-center justify-between gap-3 rounded-2xl px-4 py-3"
									>
										<div className="min-w-0">
											<div className="text-on-surface text-sm font-semibold">{field.label}</div>
											<div className="text-on-surface-variant text-xs">{field.description}</div>
										</div>
										<Switch
											checked={config[field.key] === 1}
											onCheckedChange={checked =>
												updateConfigDraft(prev => ({ ...prev, [field.key]: checked ? 1 : 0 }))
											}
										/>
									</div>
								))}
							</div>
						</section>
					</>
				)}
			</Body>
		</Container>
	)
}
