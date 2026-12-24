import { useMemo } from "react"

import { ImageIcon, MapTrifoldIcon, MicrophoneStageIcon, SparkleIcon, SpeakerHighIcon } from "@phosphor-icons/react"

import { TrophyBanner } from "@/app/features/chunithm/components/userbox/trophy-banner"
import { useUserboxPending } from "@/app/features/chunithm/components/userbox/userbox-pending-context"
import { useCurrentCharacter, useSearchCharacters } from "@/app/features/chunithm/hooks/userbox/character"
import { useCurrentMapicon, useSearchMapicons } from "@/app/features/chunithm/hooks/userbox/mapicon"
import { useCurrentNameplate, useSearchNameplates } from "@/app/features/chunithm/hooks/userbox/nameplate"
import { useCurrentStage, useSearchStages } from "@/app/features/chunithm/hooks/userbox/stage"
import { useCurrentSystemvoice, useSearchSystemvoices } from "@/app/features/chunithm/hooks/userbox/systemvoice"
import { useCurrentTrophies, useSearchTrophies } from "@/app/features/chunithm/hooks/userbox/trophy"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"

export type ChunithmUserboxTab = "avatar" | "nameplate" | "trophy" | "voice" | "mapicon" | "character" | "stage"

interface UserboxLoadoutStripProps {
	activeTab: ChunithmUserboxTab
	onSelectTab: (tab: ChunithmUserboxTab) => void
	showStage: boolean
}

function StageLoadoutTile({ active, onClick }: { active: boolean; onClick: () => void }) {
	const { stage: pendingStage } = useUserboxPending()
	const { data: currentStage } = useCurrentStage()
	const { data: allStages } = useSearchStages({ locked: null })

	const item = useMemo(() => {
		if (pendingStage !== null) {
			return allStages?.items?.find(s => s.stageId === pendingStage) ?? currentStage
		}
		return currentStage
	}, [pendingStage, allStages, currentStage])

	return (
		<MiniLoadoutTile
			label="Stage"
			value={item?.label || "None"}
			imageUrl={item?.imagePath ? `${ASSETS.chunithm}/stage/${item.imagePath}` : null}
			fallback={<MicrophoneStageIcon className="size-[18px] opacity-40" />}
			active={active}
			modified={pendingStage !== null}
			cover
			onClick={onClick}
		/>
	)
}

interface MiniLoadoutTileProps {
	label: string
	value: string
	imageUrl?: string | null
	fallback: React.ReactNode
	active: boolean
	modified: boolean
	cover?: boolean
	onClick: () => void
}

function MiniLoadoutTile({
	label,
	value,
	imageUrl,
	fallback,
	active,
	modified,
	cover = false,
	onClick
}: MiniLoadoutTileProps) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={cn(
				"group m3-spring-fast flex min-h-0 min-w-0 cursor-pointer flex-col gap-1.5 rounded-[18px] p-2.5 text-left outline-none",
				active
					? "bg-secondary-container text-on-secondary-container"
					: "bg-surface-container text-on-surface hover:bg-surface-container-high"
			)}
		>
			<div className="flex shrink-0 items-center justify-between gap-1.5 px-0.5">
				<span
					className={cn(
						"text-[10px] font-bold tracking-wider uppercase transition-colors",
						active ? "text-on-secondary-container" : "text-on-surface-variant group-hover:text-on-surface"
					)}
				>
					{label}
				</span>
				{modified && <span className="bg-primary size-1.5 shrink-0 rounded-full" />}
			</div>
			<div
				className={cn(
					"flex min-h-10 w-full flex-1 items-center justify-center overflow-hidden rounded-[12px] p-1.5 transition-colors",
					active
						? "bg-surface-container-lowest dark:bg-surface-container-high"
						: "bg-surface-container-lowest dark:bg-surface-container-highest/65 dark:group-hover:bg-surface-container-highest/85"
				)}
			>
				{imageUrl ? (
					<img
						src={imageUrl}
						alt={label}
						className={cn(
							"max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.05]",
							cover && "rounded-[8px]"
						)}
					/>
				) : (
					fallback
				)}
			</div>
			<p className="shrink-0 truncate px-0.5 text-xs font-semibold leading-tight" title={value}>
				{value}
			</p>
		</button>
	)
}

export function UserboxLoadoutStrip({ activeTab, onSelectTab, showStage }: UserboxLoadoutStripProps) {
	const { nameplate, trophy, systemVoice, mapIcon, character } = useUserboxPending()

	const { data: currentNameplate } = useCurrentNameplate()
	const { data: allNameplates } = useSearchNameplates({ locked: null })
	const { data: currentTrophies = [] } = useCurrentTrophies()
	const { data: allTrophies } = useSearchTrophies({ locked: null })
	const { data: currentCharacter } = useCurrentCharacter()
	const { data: allCharacters } = useSearchCharacters({ locked: null })
	const { data: currentMapicon } = useCurrentMapicon()
	const { data: allMapicons } = useSearchMapicons({ locked: null })
	const { data: currentVoice } = useCurrentSystemvoice()
	const { data: allVoices } = useSearchSystemvoices({ locked: null })

	const displayNameplate = useMemo(() => {
		if (nameplate !== null) {
			return allNameplates?.items?.find(i => i.nameplateId === nameplate) ?? currentNameplate
		}
		return currentNameplate
	}, [nameplate, allNameplates, currentNameplate])

	const displayMainTrophy = useMemo(() => {
		const pendingMain = trophy.main
		if (pendingMain !== undefined) {
			return allTrophies?.items?.find(i => i.trophyId === pendingMain) ?? currentTrophies.find(t => t.slot === "main")
		}
		return currentTrophies.find(t => t.slot === "main")
	}, [trophy.main, allTrophies, currentTrophies])

	const displayCharacter = useMemo(() => {
		if (character !== null) {
			return allCharacters?.items?.find(i => i.characterId === character) ?? currentCharacter
		}
		return currentCharacter
	}, [character, allCharacters, currentCharacter])

	const displayMapicon = useMemo(() => {
		if (mapIcon !== null) {
			return allMapicons?.items?.find(i => i.mapiconId === mapIcon) ?? currentMapicon
		}
		return currentMapicon
	}, [mapIcon, allMapicons, currentMapicon])

	const displayVoice = useMemo(() => {
		if (systemVoice !== null) {
			return allVoices?.items?.find(i => i.systemVoiceId === systemVoice) ?? currentVoice
		}
		return currentVoice
	}, [systemVoice, allVoices, currentVoice])

	const hasPendingTrophy = Object.keys(trophy).length > 0

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-2.5">
			<div className="text-on-surface-variant shrink-0 px-1 text-[11px] font-bold tracking-wider uppercase">
				Equipped Loadout
			</div>

			{/* Nameplate Banner Tile */}
			<button
				type="button"
				onClick={() => onSelectTab("nameplate")}
				className={cn(
					"group m3-spring-fast flex min-h-[3.5rem] w-full flex-1 max-h-[9rem] cursor-pointer flex-col gap-1.5 rounded-[18px] p-2.5 text-left outline-none",
					activeTab === "nameplate"
						? "bg-secondary-container text-on-secondary-container"
						: "bg-surface-container text-on-surface hover:bg-surface-container-high"
				)}
			>
				<div className="flex shrink-0 items-center justify-between gap-2 px-0.5">
					<span
						className={cn(
							"text-[10px] font-bold tracking-wider uppercase transition-colors",
							activeTab === "nameplate" ? "text-on-secondary-container" : "text-on-surface-variant group-hover:text-on-surface"
						)}
					>
						Nameplate
					</span>
					<div className="flex min-w-0 items-center gap-1.5">
						{nameplate !== null && <span className="bg-primary size-1.5 shrink-0 rounded-full" />}
						<span className="truncate text-xs font-semibold">{displayNameplate?.label || "None"}</span>
					</div>
				</div>
				<div
					className={cn(
						"flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-[12px] px-2.5 py-1.5 transition-colors",
						activeTab === "nameplate"
							? "bg-surface-container-lowest dark:bg-surface-container-high"
							: "bg-surface-container-lowest dark:bg-surface-container-highest/65 dark:group-hover:bg-surface-container-highest/85"
					)}
				>
					{displayNameplate?.imagePath ? (
						<img
							src={`${ASSETS.chunithm}/nameplate/${displayNameplate.imagePath}`}
							alt={displayNameplate.label}
							className="max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
						/>
					) : (
						<ImageIcon className="text-on-surface-variant size-[18px] opacity-35" />
					)}
				</div>
			</button>

			{/* Main Trophy Banner Tile */}
			<button
				type="button"
				onClick={() => onSelectTab("trophy")}
				className={cn(
					"group m3-spring-fast flex min-h-[3.25rem] w-full flex-1 max-h-[8rem] cursor-pointer flex-col gap-1.5 rounded-[18px] p-2.5 text-left outline-none",
					activeTab === "trophy"
						? "bg-secondary-container text-on-secondary-container"
						: "bg-surface-container text-on-surface hover:bg-surface-container-high"
				)}
			>
				<div className="flex shrink-0 items-center justify-between gap-2 px-0.5">
					<span
						className={cn(
							"text-[10px] font-bold tracking-wider uppercase transition-colors",
							activeTab === "trophy" ? "text-on-secondary-container" : "text-on-surface-variant group-hover:text-on-surface"
						)}
					>
						Main Trophy
					</span>
					<div className="flex min-w-0 items-center gap-1.5">
						{hasPendingTrophy && <span className="bg-primary size-1.5 shrink-0 rounded-full" />}
						<span className="truncate text-xs font-semibold">{displayMainTrophy?.label || "None"}</span>
					</div>
				</div>
				<div
					className={cn(
						"flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-[12px] px-2.5 py-1.5 transition-colors",
						activeTab === "trophy"
							? "bg-surface-container-lowest dark:bg-surface-container-high"
							: "bg-surface-container-lowest dark:bg-surface-container-highest/65 dark:group-hover:bg-surface-container-highest/85"
					)}
				>
					<TrophyBanner
						label={displayMainTrophy?.label}
						imagePath={displayMainTrophy?.imagePath}
						rareType={displayMainTrophy?.trophyRareType}
					/>
				</div>
			</button>

			{/* Structured Showcase Grid (2x2 on phone/desktop, 4-across on tablet) */}
			<div className="grid min-h-[8.5rem] flex-[2] grid-cols-2 grid-rows-2 gap-2.5 sm:min-h-[6.75rem] sm:grid-cols-4 sm:grid-rows-1 lg:min-h-[8.5rem] lg:max-h-[30rem] lg:grid-cols-2 lg:grid-rows-2">
				<MiniLoadoutTile
					label="Character"
					value={displayCharacter?.label || "None"}
					imageUrl={displayCharacter?.imagePath ? `${ASSETS.chunithm}/characters/${displayCharacter.imagePath}` : null}
					fallback={<SparkleIcon className="size-[18px] opacity-40" />}
					active={activeTab === "character"}
					modified={character !== null}
					onClick={() => onSelectTab("character")}
				/>
				<MiniLoadoutTile
					label="Map Icon"
					value={displayMapicon?.label || "None"}
					imageUrl={displayMapicon?.imagePath ? `${ASSETS.chunithm}/map_icon/${displayMapicon.imagePath}` : null}
					fallback={<MapTrifoldIcon className="size-[18px] opacity-40" />}
					active={activeTab === "mapicon"}
					modified={mapIcon !== null}
					onClick={() => onSelectTab("mapicon")}
				/>
				<MiniLoadoutTile
					label="Voice"
					value={displayVoice?.label || "None"}
					imageUrl={
						displayVoice?.imagePath ? `${ASSETS.chunithm}/system_voice_thumbnails/${displayVoice.imagePath}` : null
					}
					fallback={<SpeakerHighIcon className="size-[18px] opacity-40" />}
					active={activeTab === "voice"}
					modified={systemVoice !== null}
					onClick={() => onSelectTab("voice")}
				/>
				{showStage && <StageLoadoutTile active={activeTab === "stage"} onClick={() => onSelectTab("stage")} />}
			</div>
		</div>
	)
}
