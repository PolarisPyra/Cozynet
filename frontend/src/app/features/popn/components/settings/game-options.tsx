import { useEffect, useState } from "react"

import { FloppyDiskIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { type PopnSettings, usePopnSettings, useUpdatePopnSettings } from "@/app/features/popn/hooks/use-settings"
import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { Switch } from "@/app/shared/components/ui/switch"
import { cn } from "@/app/shared/utils"

const defaultSettings: PopnSettings = {
	musicPhase: 7,
	extraStagePhase: 0,
	tataitePonponPhase: 0,
	forceUnlockSongs: true,
	forceUnlockDeco: true,
	enableTimePlayMode: true,
	enableLicenses: true
}

const musicPhaseOptions = ["No music unlocks", ...Array.from({ length: 7 }, (_, index) => `Phase ${index + 1}`)]
const extraStagePhaseOptions = ["Disabled", "Phase 1", "Phase 2", "Phase 3"]
const tataitePonponPhaseOptions = [
	"No music unlocks",
	"告げてみことや かのもとに",
	"フラフラ",
	"心転々",
	"BRAND NEW STARS!!/FUSIONIC STARS!!",
	"BRIGHTEST STARS!!/One with One!",
	"音戯探偵ひなビタ♫ songs",
	"TWINKLING/ラピストリアの約束/終末の序曲～オワリノハジマリ～ Upper",
	"不知火フレア Covers",
	"Fate No.23/透明はまだらに世界を告げて Uppers",
	"HYPER LUV/ÜBER BLANKENESE",
	"Signs and Wonders"
]

function ToggleTile({
	id,
	label,
	value,
	disabled,
	onChange
}: {
	id: string
	label: string
	value: boolean
	disabled: boolean
	onChange: (value: boolean) => void
}) {
	return (
		<label
			htmlFor={id}
			className={cn(
				"m3-spring-fast flex cursor-pointer items-center justify-between gap-4 rounded-[16px] px-4 py-3.5 select-none",
				value
					? "bg-surface-container-high"
					: "bg-surface-container hover:bg-surface-container-high"
			)}
		>
			<span className="text-on-surface text-sm font-semibold">{label}</span>
			<Switch id={id} checked={value} disabled={disabled} onCheckedChange={onChange} />
		</label>
	)
}

export default function PopnGameOptions() {
	const { data, isLoading } = usePopnSettings()
	const { mutate: updateSettings, isPending } = useUpdatePopnSettings()
	const [formData, setFormData] = useState<PopnSettings>(defaultSettings)

	useEffect(() => {
		if (data) setFormData(data)
	}, [data])

	const updateValue = <K extends keyof PopnSettings>(key: K, value: PopnSettings[K]) => {
		setFormData(previous => ({ ...previous, [key]: value }))
	}

	const handleSubmit = () => {
		updateSettings(formData, {
			onSuccess: () => toast.success("Pop'n settings updated"),
			onError: () => toast.error("Failed to update Pop'n settings")
		})
	}

	if (isLoading) {
		return (
			<section className="bg-surface-container-low text-on-surface-variant flex w-full items-center justify-center gap-3 rounded-[24px] p-8 text-sm">
				<Spinner size={20} />
				<span>Loading Pop&apos;n settings...</span>
			</section>
		)
	}

	return (
		<>
			<section className="bg-surface-container-low flex w-full flex-col gap-3 rounded-[24px] p-5">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
					<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
						Event &amp; Music Phases
					</div>
					<Button onClick={handleSubmit} disabled={isPending} size="sm" className="h-9 px-4">
						{isPending ? <Spinner size={14} color="currentColor" /> : <FloppyDiskIcon className="size-4" />}
						{isPending ? "Saving..." : "Save Settings"}
					</Button>
				</div>

				<div className="bg-surface-container grid grid-cols-1 gap-4 rounded-[20px] p-4 lg:grid-cols-3">
					<div className="space-y-1.5">
						<Label htmlFor="musicPhase" className="text-on-surface-variant text-xs font-semibold">
							Music Open Phase
						</Label>
						<Select
							value={formData.musicPhase.toString()}
							onValueChange={value => updateValue("musicPhase", Number(value))}
						>
							<SelectTrigger id="musicPhase" size="sm" className="w-full rounded-[12px]">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{musicPhaseOptions.map((label, value) => (
									<SelectItem key={value} value={value.toString()}>
										{label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="extraStagePhase" className="text-on-surface-variant text-xs font-semibold">
							Extra Stage Phase
						</Label>
						<Select
							value={formData.extraStagePhase.toString()}
							onValueChange={value => updateValue("extraStagePhase", Number(value))}
						>
							<SelectTrigger id="extraStagePhase" size="sm" className="w-full rounded-[12px]">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{extraStagePhaseOptions.map((label, value) => (
									<SelectItem key={value} value={value.toString()}>
										{label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="tataitePonponPhase" className="text-on-surface-variant text-xs font-semibold">
							Tataite ponpon! pop-kun taikai Event Phase
						</Label>
						<Select
							value={formData.tataitePonponPhase.toString()}
							onValueChange={value => updateValue("tataitePonponPhase", Number(value))}
						>
							<SelectTrigger id="tataitePonponPhase" size="sm" className="w-full rounded-[12px]">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{tataitePonponPhaseOptions.map((label, value) => (
									<SelectItem key={value} value={value.toString()}>
										{label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				</div>
			</section>

			<section className="bg-surface-container-low flex w-full flex-col gap-3 rounded-[24px] p-5">
				<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
					Feature Toggles
				</div>
				<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
					<ToggleTile
						id="popn-force-unlock-songs"
						label="Force Song Unlock"
						value={formData.forceUnlockSongs}
						disabled={isPending}
						onChange={value => updateValue("forceUnlockSongs", value)}
					/>
					<ToggleTile
						id="popn-force-unlock-deco"
						label="Force Deco Unlock"
						value={formData.forceUnlockDeco}
						disabled={isPending}
						onChange={value => updateValue("forceUnlockDeco", value)}
					/>
					<ToggleTile
						id="popn-time-play"
						label="Enable Time Play Mode"
						value={formData.enableTimePlayMode}
						disabled={isPending}
						onChange={value => updateValue("enableTimePlayMode", value)}
					/>
					<ToggleTile
						id="popn-licenses"
						label="Enable Licenses"
						value={formData.enableLicenses}
						disabled={isPending}
						onChange={value => updateValue("enableLicenses", value)}
					/>
				</div>
			</section>
		</>
	)
}
