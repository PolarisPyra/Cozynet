import { useMemo, useRef, useState } from "react"

import {
	type Icon as PhosphorIcon,
	ImageIcon,
	MapTrifoldIcon,
	MicrophoneStageIcon,
	SparkleIcon,
	SpeakerHighIcon,
	TrophyIcon,
	UserCircleIcon
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { AvatarAccessories } from "@/app/features/chunithm/components/userbox/avatar-accessories"
import { AvatarPendingProvider, useAvatarPending } from "@/app/features/chunithm/components/userbox/avatar-pending-context"
import { AvatarPreview } from "@/app/features/chunithm/components/userbox/avatar-preview"
import { Character } from "@/app/features/chunithm/components/userbox/character"
import { MapIcon } from "@/app/features/chunithm/components/userbox/map-icon"
import { Nameplate } from "@/app/features/chunithm/components/userbox/nameplate"
import { Stage } from "@/app/features/chunithm/components/userbox/stage"
import { SystemVoice } from "@/app/features/chunithm/components/userbox/system-voice"
import { Trophy } from "@/app/features/chunithm/components/userbox/trophy"
import {
	UserboxLoadoutStrip,
	type ChunithmUserboxTab
} from "@/app/features/chunithm/components/userbox/userbox-loadout-strip"
import {
	UserboxPendingProvider,
	useUserboxPending
} from "@/app/features/chunithm/components/userbox/userbox-pending-context"
import { useChunithmVersion } from "@/app/features/chunithm/hooks"
import { AvatarSlot, useEquipAvatarItem } from "@/app/features/chunithm/hooks/userbox/avatar"
import { useEquipCharacter } from "@/app/features/chunithm/hooks/userbox/character"
import { useEquipMapicon } from "@/app/features/chunithm/hooks/userbox/mapicon"
import { useEquipNameplate } from "@/app/features/chunithm/hooks/userbox/nameplate"
import { useEquipStage } from "@/app/features/chunithm/hooks/userbox/stage"
import { useEquipSystemvoice } from "@/app/features/chunithm/hooks/userbox/systemvoice"
import { useEquipTrophy } from "@/app/features/chunithm/hooks/userbox/trophy"
import Header from "@/app/shared/components/common/header"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { UserboxPageShell, UserboxSetupRequired } from "@/app/shared/components/userbox/userbox-page-shell"
import { UserboxSaveDock } from "@/app/shared/components/userbox/userbox-save-dock"
import { Container } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"

const BASE_TABS: Array<{ value: ChunithmUserboxTab; label: string; Icon: PhosphorIcon }> = [
	{ value: "avatar", label: "Avatar", Icon: UserCircleIcon },
	{ value: "nameplate", label: "Nameplate", Icon: ImageIcon },
	{ value: "trophy", label: "Trophy", Icon: TrophyIcon },
	{ value: "voice", label: "Voice", Icon: SpeakerHighIcon },
	{ value: "mapicon", label: "Map Icon", Icon: MapTrifoldIcon },
	{ value: "character", label: "Character", Icon: SparkleIcon }
]

function ChunithmUserboxStudio({ isVerseOrAbove }: { isVerseOrAbove: boolean }) {
	const [activeTab, setActiveTab] = useState<ChunithmUserboxTab>("avatar")
	const [isSaving, setIsSaving] = useState(false)
	const tabListRef = useRef<HTMLDivElement>(null)

	const { pendingSelections, setPendingSelections } = useAvatarPending()
	const {
		nameplate,
		setNameplate,
		trophy,
		setTrophy,
		systemVoice,
		setSystemVoice,
		mapIcon,
		setMapIcon,
		character,
		setCharacter,
		stage,
		setStage
	} = useUserboxPending()

	const equipAvatar = useEquipAvatarItem()
	const equipNameplate = useEquipNameplate()
	const equipTrophy = useEquipTrophy()
	const equipVoice = useEquipSystemvoice()
	const equipMapicon = useEquipMapicon()
	const equipCharacter = useEquipCharacter()
	const equipStage = useEquipStage()

	const tabs = useMemo(
		() => (isVerseOrAbove ? [...BASE_TABS, { value: "stage" as const, label: "Stage", Icon: MicrophoneStageIcon }] : BASE_TABS),
		[isVerseOrAbove]
	)

	const pendingCountByTab: Record<ChunithmUserboxTab, number> = {
		avatar: Object.keys(pendingSelections).length,
		nameplate: nameplate !== null ? 1 : 0,
		trophy: Object.keys(trophy).length,
		voice: systemVoice !== null ? 1 : 0,
		mapicon: mapIcon !== null ? 1 : 0,
		character: character !== null ? 1 : 0,
		stage: isVerseOrAbove && stage !== null ? 1 : 0
	}

	const totalPendingCount = Object.values(pendingCountByTab).reduce((sum, count) => sum + count, 0)

	const handleDiscardAll = () => {
		setPendingSelections({})
		setNameplate(null)
		setTrophy({})
		setSystemVoice(null)
		setMapIcon(null)
		setCharacter(null)
		setStage(null)
	}

	const handleSaveAll = async () => {
		if (totalPendingCount === 0 || isSaving) return

		setIsSaving(true)
		const tasks: Array<{ run: () => Promise<unknown>; clear: () => void }> = []

		for (const [slot, id] of Object.entries(pendingSelections)) {
			if (id == null) continue
			const typedSlot = slot as AvatarSlot
			tasks.push({
				run: () => equipAvatar.mutateAsync({ avatarAccessoryId: id, slot: typedSlot }),
				clear: () =>
					setPendingSelections(prev => {
						const next = { ...prev }
						delete next[typedSlot]
						return next
					})
			})
		}

		if (nameplate !== null) {
			const id = nameplate
			tasks.push({
				run: () => equipNameplate.mutateAsync(id),
				clear: () => setNameplate(null)
			})
		}

		for (const [slot, id] of Object.entries(trophy)) {
			if (id == null) continue
			const typedSlot = slot as "main" | "sub1" | "sub2"
			tasks.push({
				run: () => equipTrophy.mutateAsync({ trophyId: id, slot: typedSlot }),
				clear: () =>
					setTrophy(prev => {
						const next = { ...prev }
						delete next[typedSlot]
						return next
					})
			})
		}

		if (systemVoice !== null) {
			const id = systemVoice
			tasks.push({
				run: () => equipVoice.mutateAsync(id),
				clear: () => setSystemVoice(null)
			})
		}

		if (mapIcon !== null) {
			const id = mapIcon
			tasks.push({
				run: () => equipMapicon.mutateAsync(id),
				clear: () => setMapIcon(null)
			})
		}

		if (character !== null) {
			const id = character
			tasks.push({
				run: () => equipCharacter.mutateAsync(id),
				clear: () => setCharacter(null)
			})
		}

		if (isVerseOrAbove && stage !== null) {
			const id = stage
			tasks.push({
				run: () => equipStage.mutateAsync(id),
				clear: () => setStage(null)
			})
		}

		try {
			const results = await Promise.allSettled(
				tasks.map(async task => {
					await task.run()
					task.clear()
				})
			)

			const failedCount = results.filter(r => r.status === "rejected").length
			const succeededCount = results.length - failedCount

			if (failedCount === 0) {
				toast.success(
					succeededCount === 1 ? "Userbox change saved" : `Saved ${succeededCount} userbox changes`
				)
			} else if (succeededCount > 0) {
				toast.warning(`Saved ${succeededCount} changes, but ${failedCount} failed`)
			} else {
				toast.error("Failed to save userbox changes")
			}
		} finally {
			setIsSaving(false)
		}
	}

	return (
		<>
			<UserboxPageShell
				asideTitle="Live Preview"
				asideBadge={
					totalPendingCount > 0 ? (
						<span className="bg-primary text-on-primary inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums">
							{totalPendingCount} unsaved
						</span>
					) : null
				}
				aside={
					<div className="flex min-h-0 flex-1 flex-col gap-3.5 sm:flex-row sm:items-stretch lg:flex-col lg:overflow-y-auto">
						<AvatarPreview />
						<UserboxLoadoutStrip
							activeTab={activeTab}
							onSelectTab={setActiveTab}
							showStage={isVerseOrAbove}
						/>
					</div>
				}
				toolbar={
					<div
						ref={tabListRef}
						role="tablist"
						aria-label="Userbox categories"
						className="bg-surface-container-low relative flex w-full flex-nowrap items-center gap-1.5 overflow-x-auto rounded-[28px] p-1.5 sm:flex-wrap sm:overflow-visible"
					>
						<SlidingIndicator containerRef={tabListRef} activeKey={`${activeTab}-${isVerseOrAbove}`} />
						{tabs.map(({ value, label, Icon }) => {
							const active = activeTab === value
							const pendingCount = pendingCountByTab[value]

							return (
								<button
									key={value}
									role="tab"
									type="button"
									aria-selected={active}
									onClick={() => setActiveTab(value)}
									className={cn(
										"relative z-10 inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-xs font-semibold transition-colors duration-200 outline-none select-none sm:flex-1 sm:basis-[7.5rem] sm:text-sm",
										active
											? "text-on-primary"
											: "text-on-surface-variant hover:bg-surface-container-high/65 hover:text-on-surface"
									)}
								>
									<Icon className="size-[18px] shrink-0" />
									<span className="truncate">{label}</span>
									{pendingCount > 0 && (
										<span
											className={cn(
												"inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums transition-colors duration-200",
												active
													? "bg-on-primary/20 text-on-primary"
													: "bg-primary-container text-on-primary-container"
											)}
										>
											{pendingCount}
										</span>
									)}
								</button>
							)
						})}
					</div>
				}
			>
				<div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
					{activeTab === "avatar" && <AvatarAccessories />}
					{activeTab === "nameplate" && <Nameplate />}
					{activeTab === "trophy" && <Trophy />}
					{activeTab === "voice" && <SystemVoice />}
					{activeTab === "mapicon" && <MapIcon />}
					{activeTab === "character" && <Character />}
					{isVerseOrAbove && activeTab === "stage" && <Stage />}
				</div>
			</UserboxPageShell>

			<UserboxSaveDock
				pendingCount={totalPendingCount}
				isSaving={isSaving}
				onSave={handleSaveAll}
				onDiscard={handleDiscardAll}
			/>
		</>
	)
}

const ChunithmUserbox = () => {
	const version = useChunithmVersion()
	const isVerseOrAbove = version >= 17

	if (!version) {
		return (
			<Container>
				<Header title="Userbox" />
				<UserboxSetupRequired>Please set your CHUNITHM version in settings first.</UserboxSetupRequired>
			</Container>
		)
	}

	return (
		<Container className="flex flex-col lg:overflow-hidden">
			<Header title="Userbox" />
			<AvatarPendingProvider>
				<UserboxPendingProvider>
					<ChunithmUserboxStudio isVerseOrAbove={isVerseOrAbove} />
				</UserboxPendingProvider>
			</AvatarPendingProvider>
		</Container>
	)
}

export default ChunithmUserbox
