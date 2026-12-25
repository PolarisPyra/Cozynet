import { useMemo, useRef, useState } from "react"

import {
	CheckCircleIcon,
	MusicNoteIcon,
	SparkleIcon,
	UserCircleIcon
} from "@phosphor-icons/react"
import { toast } from "sonner"

import { IdacImage } from "@/app/features/idac/components/idac-image"
import { IdacSearchInput } from "@/app/features/idac/components/idac-search-input"
import { type IdacEquipPayload, useEquipIdacUserbox, useIdacUserbox } from "@/app/features/idac/hooks"
import Header from "@/app/shared/components/common/header"
import { PageLoader } from "@/app/shared/components/common/page-loader"
import { Pagination } from "@/app/shared/components/common/pagination"
import { Badge } from "@/app/shared/components/ui/badge"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { UserboxPageShell } from "@/app/shared/components/userbox/userbox-page-shell"
import { UserboxSaveDock } from "@/app/shared/components/userbox/userbox-save-dock"
import { Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn, IDAC_AVATAR_SLOTS, type IdacAvatarSlotKey, parseCsvIds } from "@/app/shared/utils"

type UserboxTab =
	| "title"
	| "avatar"
	| "papercup"
	| "tachometer"
	| "aura"
	| "start_menu_bg"
	| "keyholder"
	| "bgm"
	| "stamp"

type AvatarDraft = NonNullable<IdacEquipPayload["avatar"]>

interface DraftState {
	mytitle_id: number
	papercup_id: number
	tachometer_id: number
	aura_id: number
	aura_color_id: number
	aura_line_id: number
	bgm_id: number
	keyholder_id: number
	start_menu_bg_id: number
	stamp_key_assign_0: number | null
	stamp_key_assign_1: number | null
	stamp_key_assign_2: number | null
	stamp_key_assign_3: number | null
	avatar: AvatarDraft
}

const EMPTY_AVATAR: AvatarDraft = {
	sex: 0,
	face: null,
	eye: null,
	mouth: null,
	hair: null,
	glasses: null,
	face_accessory: null,
	body: null,
	body_accessory: null,
	behind: null,
	bg: null,
	effect: null,
	special: null
}

const DEFAULT_DRAFT: DraftState = {
	mytitle_id: 0,
	papercup_id: 0,
	tachometer_id: 0,
	aura_id: 0,
	aura_color_id: 0,
	aura_line_id: 0,
	bgm_id: 0,
	keyholder_id: 0,
	start_menu_bg_id: 0,
	stamp_key_assign_0: null,
	stamp_key_assign_1: null,
	stamp_key_assign_2: null,
	stamp_key_assign_3: null,
	avatar: EMPTY_AVATAR
}

const PAGE_SIZE = 32

const USERBOX_TABS: { key: UserboxTab; label: string }[] = [
	{ key: "title", label: "Title" },
	{ key: "avatar", label: "Avatar" },
	{ key: "papercup", label: "Paper Cup" },
	{ key: "tachometer", label: "Tachometer" },
	{ key: "aura", label: "Aura" },
	{ key: "start_menu_bg", label: "Menu BG" },
	{ key: "keyholder", label: "Keyholder" },
	{ key: "bgm", label: "BGM" },
	{ key: "stamp", label: "Stamps" }
]

export default function IdacUserboxPage() {
	const { data, isLoading } = useIdacUserbox()
	const equipMutation = useEquipIdacUserbox()

	const [tab, setTab] = useState<UserboxTab>("title")
	const [avatarSlot, setAvatarSlot] = useState<IdacAvatarSlotKey>("face")
	const [stampSlot, setStampSlot] = useState<0 | 1 | 2 | 3>(0)
	const [ownedOnly, setOwnedOnly] = useState(false)
	const [searchQuery, setSearchQuery] = useState("")
	const [page, setPage] = useState(1)
	const [draftOverride, setDraftOverride] = useState<DraftState | null>(null)

	const tabContainerRef = useRef<HTMLDivElement>(null)

	const serverState = useMemo<DraftState>(() => {
		if (!data?.equipped) return DEFAULT_DRAFT
		return {
			mytitle_id: data.equipped.mytitle_id ?? 0,
			papercup_id: data.equipped.papercup_id ?? 0,
			tachometer_id: data.equipped.tachometer_id ?? 0,
			aura_id: data.equipped.aura_id ?? 0,
			aura_color_id: data.equipped.aura_color_id ?? 0,
			aura_line_id: data.equipped.aura_line_id ?? 0,
			bgm_id: data.equipped.bgm_id ?? 0,
			keyholder_id: data.equipped.keyholder_id ?? 0,
			start_menu_bg_id: data.equipped.start_menu_bg_id ?? 0,
			stamp_key_assign_0: data.equipped.stamp_key_assign_0 ?? null,
			stamp_key_assign_1: data.equipped.stamp_key_assign_1 ?? null,
			stamp_key_assign_2: data.equipped.stamp_key_assign_2 ?? null,
			stamp_key_assign_3: data.equipped.stamp_key_assign_3 ?? null,
			avatar: data.avatar ? { ...EMPTY_AVATAR, ...data.avatar } : EMPTY_AVATAR
		}
	}, [data])

	const draft = draftOverride ?? serverState
	const updateDraft = (updater: (prev: DraftState) => DraftState) => {
		setDraftOverride(prev => updater(prev ?? serverState))
	}

	const pendingCount = useMemo(() => {
		if (!data?.hasProfile) return 0
		let count = 0
		const scalarKeys: (keyof Omit<DraftState, "avatar">)[] = [
			"mytitle_id",
			"papercup_id",
			"tachometer_id",
			"aura_id",
			"aura_color_id",
			"aura_line_id",
			"bgm_id",
			"keyholder_id",
			"start_menu_bg_id",
			"stamp_key_assign_0",
			"stamp_key_assign_1",
			"stamp_key_assign_2",
			"stamp_key_assign_3"
		]
		for (const key of scalarKeys) {
			if (draft[key] !== serverState[key]) count++
		}
		for (const slot of IDAC_AVATAR_SLOTS) {
			if (draft.avatar[slot.key] !== serverState.avatar[slot.key]) count++
		}
		return count
	}, [data?.hasProfile, draft, serverState])

	const stockSets = useMemo(() => {
		const stock = data?.stock
		return {
			title: parseCsvIds(stock?.mytitle_list),
			papercup: parseCsvIds(stock?.papercup_list),
			tachometer: parseCsvIds(stock?.tachometer_list),
			aura: parseCsvIds(stock?.aura_list),
			aura_color: parseCsvIds(stock?.aura_color_list),
			start_menu_bg: parseCsvIds(stock?.start_menu_bg_list),
			keyholder: parseCsvIds(stock?.keyholder_list),
			bgm: parseCsvIds(stock?.bgm_list),
			stamp: parseCsvIds(stock?.stamp_list),
			avatar: Object.fromEntries(
				IDAC_AVATAR_SLOTS.map(slot => [slot.key, parseCsvIds(stock?.[slot.stockColumn])])
			) as Record<IdacAvatarSlotKey, Set<number>>
		}
	}, [data?.stock])

	const catalog = data?.catalog
	const q = searchQuery.trim().toLowerCase()

	const filteredEntries = useMemo(() => {
		if (!catalog) return []
		if (tab === "title") {
			return catalog.titles.filter(t => {
				if (ownedOnly && !stockSets.title.has(t.titleId)) return false
				if (!q) return true
				return t.name.toLowerCase().includes(q) || t.explainText.toLowerCase().includes(q)
			})
		}
		if (tab === "bgm") {
			return catalog.music.filter(m => {
				if (ownedOnly && !stockSets.bgm.has(m.musicId) && !(m.rewardId && stockSets.bgm.has(m.rewardId))) {
					return false
				}
				if (!q) return true
				return m.title.toLowerCase().includes(q) || m.artist.toLowerCase().includes(q)
			})
		}
		if (tab === "avatar") {
			const list = catalog.avatars[avatarSlot] ?? []
			return list.filter(a => {
				if (ownedOnly && !stockSets.avatar[avatarSlot].has(a.itemId)) return false
				if (!q) return true
				return a.name.toLowerCase().includes(q) || String(a.itemId).includes(q)
			})
		}
		if (tab === "aura") {
			const list = catalog.items.aura ?? []
			return list.filter(item => {
				if (ownedOnly && !stockSets.aura.has(item.itemId)) return false
				if (!q) return true
				return (item.name ?? "").toLowerCase().includes(q) || String(item.itemId).includes(q)
			})
		}
		const catKey = tab
		const list = catalog.items[catKey] ?? []
		const ownedSet = stockSets[catKey]
		return list.filter(item => {
			if (ownedOnly && !ownedSet.has(item.itemId)) return false
			if (!q) return true
			return (item.name ?? "").toLowerCase().includes(q) || String(item.itemId).includes(q)
		})
	}, [catalog, tab, avatarSlot, ownedOnly, q, stockSets])

	const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE))
	const safePage = Math.min(page, totalPages)
	const pageEntries = useMemo(
		() => filteredEntries.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
		[filteredEntries, safePage]
	)

	const findItem = (category: string, id: number | null | undefined) => {
		if (id === null || id === undefined) return null
		return catalog?.items[category]?.find(i => i.itemId === id) ?? null
	}

	const currentTitle = catalog?.titles.find(t => t.titleId === draft.mytitle_id) ?? null
	const currentBgm =
		catalog?.music.find(m => m.musicId === draft.bgm_id || m.rewardId === draft.bgm_id) ?? null
	const currentPapercup = findItem("papercup", draft.papercup_id)
	const currentTachometer = findItem("tachometer", draft.tachometer_id)
	const currentAura = findItem("aura", draft.aura_id)
	const currentAuraColor = findItem("aura_color", draft.aura_color_id)
	const currentMenuBg = findItem("start_menu_bg", draft.start_menu_bg_id)
	const currentKeyholder = findItem("keyholder", draft.keyholder_id)

	const handleSave = async () => {
		if (!data?.hasProfile) {
			toast.error("Create an Initial D profile on a cabinet first to save changes")
			return
		}
		try {
			await equipMutation.mutateAsync(draft)
			setDraftOverride(null)
			toast.success("Customization saved")
		} catch {
			toast.error("Failed to save customization")
		}
	}

	if (isLoading) {
		return (
			<Container>
				<Header title="Initial D Userbox" />
				<div className="flex flex-1 items-center justify-center">
					<PageLoader />
				</div>
			</Container>
		)
	}

	const aside = (
		<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
			{!data?.hasProfile && (
				<div className="bg-secondary-container/50 text-on-secondary-container rounded-2xl p-3 text-xs leading-relaxed">
					Preview mode: play one session on a cabinet to create your Initial D profile and save loadouts.
				</div>
			)}

			<div className="bg-surface-container rounded-2xl p-3.5">
				<div className="text-on-surface-variant text-[10px] font-bold tracking-wider uppercase">Title</div>
				{currentTitle?.imagePath && (
					<IdacImage
						folder="title"
						imagePath={currentTitle.imagePath}
						alt={currentTitle.name}
						className="mt-1.5 h-10 w-full rounded-lg bg-transparent"
					/>
				)}
				<div className="text-on-surface mt-1 truncate text-sm font-bold">
					{currentTitle?.name ?? (draft.mytitle_id ? `Title #${draft.mytitle_id}` : "Default")}
				</div>
			</div>

			<div className="grid grid-cols-2 gap-2.5">
				{[
					{ label: "Paper Cup", folder: "papercup", item: currentPapercup, id: draft.papercup_id },
					{ label: "Tachometer", folder: "tachometer", item: currentTachometer, id: draft.tachometer_id },
					{ label: "Aura", folder: "aura", item: currentAura, id: draft.aura_id },
					{ label: "Aura Color", folder: "aura_color", item: currentAuraColor, id: draft.aura_color_id },
					{ label: "Menu BG", folder: "start_menu_bg", item: currentMenuBg, id: draft.start_menu_bg_id },
					{ label: "Keyholder", folder: "keyholder", item: currentKeyholder, id: draft.keyholder_id }
				].map(slot => (
					<div key={slot.label} className="bg-surface-container flex flex-col items-center gap-1.5 rounded-2xl p-2.5 text-center">
						<IdacImage
							folder={slot.folder}
							imagePath={slot.item?.imagePath}
							alt={slot.item?.name ?? slot.label}
							className="bg-surface-container-low h-12 w-full rounded-xl p-1"
							fallback={<SparkleIcon weight="duotone" className="size-5" />}
						/>
						<div className="w-full min-w-0">
							<div className="text-on-surface-variant text-[10px] font-semibold uppercase">{slot.label}</div>
							<div className="text-on-surface truncate text-[11px] font-semibold">
								{slot.item?.name ?? (slot.id ? `#${slot.id}` : "None")}
							</div>
						</div>
					</div>
				))}
			</div>

			<div className="bg-surface-container flex items-center gap-2.5 rounded-2xl p-3">
				<IdacImage
					folder="music"
					imagePath={currentBgm?.imagePath}
					alt={currentBgm?.title ?? "BGM"}
					className="bg-surface-container-low size-11 shrink-0 rounded-xl"
					imgClassName="object-cover"
					fallback={<MusicNoteIcon weight="duotone" className="size-5" />}
				/>
				<div className="min-w-0 flex-1">
					<div className="text-on-surface-variant text-[10px] font-semibold uppercase">Equipped BGM</div>
					<div className="text-on-surface truncate text-xs font-bold">
						{currentBgm?.title ?? (draft.bgm_id ? `Track #${draft.bgm_id}` : "Default")}
					</div>
				</div>
			</div>

			<div className="bg-surface-container rounded-2xl p-3">
				<div className="text-on-surface-variant mb-2 text-[10px] font-bold tracking-wider uppercase">
					Assigned Stamps (1-4)
				</div>
				<div className="grid grid-cols-4 gap-2">
					{([0, 1, 2, 3] as const).map(idx => {
						const stampId = draft[`stamp_key_assign_${idx}`]
						const stamp = findItem("stamp", stampId)
						return (
							<button
								key={idx}
								type="button"
								onClick={() => {
									setTab("stamp")
									setStampSlot(idx)
								}}
								className={cn(
									"bg-surface-container-low flex cursor-pointer flex-col items-center gap-1 rounded-xl p-1.5",
									tab === "stamp" && stampSlot === idx && "ring-primary ring-2"
								)}
							>
								<IdacImage
									folder="stamp"
									imagePath={stamp?.imagePath}
									alt={stamp?.name ?? `Slot ${idx + 1}`}
									className="size-10 bg-transparent"
									fallback={<span className="text-xs font-bold">{idx + 1}</span>}
								/>
							</button>
						)
					})}
				</div>
			</div>
		</div>
	)

	return (
		<Container>
			<Header
				title="Initial D Userbox"
				description="Customize title, avatar, cosmetics, aura, BGM, and chat stamps"
				actions={
					<div className="flex flex-wrap items-center gap-2">
						{data?.hasProfile && (
							<button
								type="button"
								onClick={() => {
									setOwnedOnly(v => !v)
									setPage(1)
								}}
								className={cn(
									"cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
									ownedOnly
										? "bg-primary text-on-primary"
										: "bg-surface-container-high text-on-surface-variant hover:text-on-surface"
								)}
							>
								{ownedOnly ? "Showing Owned Only" : "Show Owned Only"}
							</button>
						)}
						<IdacSearchInput
							value={searchQuery}
							onChange={value => {
								setSearchQuery(value)
								setPage(1)
							}}
							placeholder="Search items..."
						/>
					</div>
				}
			/>

			<UserboxPageShell
				aside={aside}
				asideTitle="Current Loadout"
				asideBadge={
					data?.equipped?.username ? (
						<Badge variant="secondary">{data.equipped.username}</Badge>
					) : undefined
				}
				toolbar={
					<div
						ref={tabContainerRef}
						className="bg-surface-container-low relative inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-full p-1"
					>
						<SlidingIndicator containerRef={tabContainerRef} activeKey={tab} />
						{USERBOX_TABS.map(item => (
							<button
								key={item.key}
								type="button"
								data-active={tab === item.key}
								onClick={() => {
									setTab(item.key)
									setPage(1)
								}}
								className={cn(
									"relative z-10 cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
									tab === item.key
										? "text-on-primary"
										: "text-on-surface-variant hover:text-on-surface"
								)}
							>
								{item.label}
							</button>
						))}
					</div>
				}
			>
				<div className="bg-surface-container-low flex min-h-0 flex-1 flex-col gap-4 rounded-[28px] p-4 lg:overflow-hidden xl:p-5">
					{/* Sub-controls for Avatar, Aura, or Stamp slots */}
					{tab === "avatar" && (
						<div className="flex shrink-0 flex-wrap items-center gap-1.5">
							{IDAC_AVATAR_SLOTS.map(slot => (
								<button
									key={slot.key}
									type="button"
									onClick={() => {
										setAvatarSlot(slot.key)
										setPage(1)
									}}
									className={cn(
										"cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors",
										avatarSlot === slot.key
											? "bg-secondary-container text-on-secondary-container"
											: "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
									)}
								>
									{slot.label}
								</button>
							))}
						</div>
					)}

					{tab === "aura" && (
						<div className="bg-surface-container flex shrink-0 flex-col gap-3 rounded-2xl p-3.5">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-on-surface text-xs font-bold">
									Aura Line Strength: {draft.aura_line_id}
								</span>
								<input
									type="range"
									min={0}
									max={10}
									value={draft.aura_line_id}
									onChange={e =>
										updateDraft(prev => ({ ...prev, aura_line_id: Number(e.target.value) }))
									}
									className="accent-primary w-44 cursor-pointer"
								/>
							</div>

							{(catalog?.items.aura_color ?? []).length > 0 && (
								<div className="flex flex-col gap-1.5">
									<span className="text-on-surface-variant text-[11px] font-semibold uppercase">
										Aura Color
									</span>
									<div className="flex flex-wrap gap-1.5">
										{(catalog?.items.aura_color ?? []).map(col => {
											const selected = draft.aura_color_id === col.itemId
											return (
												<button
													key={col.itemId}
													type="button"
													onClick={() =>
														updateDraft(prev => ({ ...prev, aura_color_id: col.itemId }))
													}
													className={cn(
														"flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors",
														selected
															? "bg-primary text-on-primary"
															: "bg-surface-container-high text-on-surface-variant hover:text-on-surface"
													)}
												>
													{col.imagePath && (
														<IdacImage
															folder="aura_color"
															imagePath={col.imagePath}
															alt={col.name ?? `#${col.itemId}`}
															className="size-4 shrink-0 bg-transparent"
														/>
													)}
													<span>{col.name ?? `#${col.itemId}`}</span>
												</button>
											)
										})}
									</div>
								</div>
							)}
						</div>
					)}

					{tab === "stamp" && (
						<div className="flex shrink-0 items-center gap-2">
							<span className="text-on-surface-variant text-xs font-semibold">Assign to slot:</span>
							{([0, 1, 2, 3] as const).map(idx => (
								<button
									key={idx}
									type="button"
									onClick={() => setStampSlot(idx)}
									className={cn(
										"cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors",
										stampSlot === idx
											? "bg-primary text-on-primary"
											: "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
									)}
								>
									Slot {idx + 1}
								</button>
							))}
						</div>
					)}

					{/* Grid */}
					<div className="min-h-0 flex-1 overflow-y-auto pr-1">
						{pageEntries.length === 0 ? (
							<EmptyState
								icon={<SparkleIcon weight="duotone" />}
								title="No items found"
								description={
									ownedOnly
										? "No owned items in this category yet. Toggle off Owned Only to browse the full catalog."
										: "Try adjusting your search query."
								}
							/>
						) : tab === "title" ? (
							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
								{(pageEntries as NonNullable<typeof catalog>["titles"]).map(item => {
									const isSelected = draft.mytitle_id === item.titleId
									return (
										<button
											key={item.titleId}
											type="button"
											onClick={() => updateDraft(prev => ({ ...prev, mytitle_id: item.titleId }))}
											className={cn(
												"bg-surface-container hover:bg-surface-container-high relative flex cursor-pointer flex-col gap-2 rounded-2xl p-3.5 text-left transition-colors",
												isSelected && "ring-primary ring-2"
											)}
										>
											{item.imagePath && (
												<IdacImage
													folder="title"
													imagePath={item.imagePath}
													alt={item.name}
													className="bg-surface-container-low h-10 w-full rounded-xl p-1"
												/>
											)}
											<div className="flex items-center justify-between gap-2">
												<span className="text-on-surface truncate text-xs font-bold">
													{item.name}
												</span>
												{isSelected && (
													<CheckCircleIcon weight="fill" className="text-primary size-4 shrink-0" />
												)}
											</div>
											{item.explainText && (
												<span className="text-on-surface-variant line-clamp-2 text-[11px]">
													{item.explainText}
												</span>
											)}
										</button>
									)
								})}
							</div>
						) : tab === "bgm" ? (
							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
								{(pageEntries as NonNullable<typeof catalog>["music"]).map(track => {
									const isSelected =
										draft.bgm_id === track.musicId ||
										(track.rewardId !== null && draft.bgm_id === track.rewardId)
									return (
										<button
											key={track.musicId}
											type="button"
											onClick={() => updateDraft(prev => ({ ...prev, bgm_id: track.musicId }))}
											className={cn(
												"bg-surface-container hover:bg-surface-container-high flex cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition-colors",
												isSelected && "ring-primary ring-2"
											)}
										>
											<IdacImage
												folder="music"
												imagePath={track.imagePath}
												alt={track.title}
												className="bg-surface-container-low size-12 shrink-0 rounded-xl"
												imgClassName="object-cover"
												fallback={<MusicNoteIcon weight="duotone" className="size-5" />}
											/>
											<div className="min-w-0 flex-1">
												<div className="text-on-surface truncate text-xs font-bold">
													{track.title}
												</div>
												<div className="text-on-surface-variant truncate text-[11px]">
													{track.artist}
												</div>
											</div>
											{isSelected && (
												<CheckCircleIcon weight="fill" className="text-primary size-4 shrink-0" />
											)}
										</button>
									)
								})}
							</div>
						) : tab === "avatar" ? (
							<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
								{(
									pageEntries as {
										itemId: number
										name: string
										rarity: string
										imagePath: string | null
									}[]
								).map(item => {
									const isSelected = draft.avatar[avatarSlot] === item.itemId
									return (
										<button
											key={item.itemId}
											type="button"
											onClick={() =>
												updateDraft(prev => ({
													...prev,
													avatar: { ...prev.avatar, [avatarSlot]: item.itemId }
												}))
											}
											className={cn(
												"bg-surface-container hover:bg-surface-container-high relative flex cursor-pointer flex-col items-center gap-2 rounded-2xl p-3 text-center transition-colors",
												isSelected && "ring-primary ring-2"
											)}
										>
											<IdacImage
												folder="avatar"
												imagePath={item.imagePath}
												alt={item.name}
												className="bg-surface-container-low h-16 w-full rounded-xl p-1"
												fallback={<UserCircleIcon weight="duotone" className="size-7" />}
											/>
											<div className="text-on-surface line-clamp-2 text-xs font-semibold">
												{item.name}
											</div>
											{item.rarity && (
												<Badge variant="outline" className="text-[10px]">
													{item.rarity}
												</Badge>
											)}
										</button>
									)
								})}
							</div>
						) : (
							<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
								{(
									pageEntries as { itemId: number; name: string | null; imagePath: string | null }[]
								).map(item => {
									const isSelected =
										tab === "papercup"
											? draft.papercup_id === item.itemId
											: tab === "tachometer"
												? draft.tachometer_id === item.itemId
												: tab === "aura"
													? draft.aura_id === item.itemId
													: tab === "start_menu_bg"
														? draft.start_menu_bg_id === item.itemId
														: tab === "keyholder"
															? draft.keyholder_id === item.itemId
															: draft[`stamp_key_assign_${stampSlot}`] === item.itemId

									const handlePick = () => {
										updateDraft(prev => {
											if (tab === "papercup") return { ...prev, papercup_id: item.itemId }
											if (tab === "tachometer") return { ...prev, tachometer_id: item.itemId }
											if (tab === "aura") return { ...prev, aura_id: item.itemId }
											if (tab === "start_menu_bg") return { ...prev, start_menu_bg_id: item.itemId }
											if (tab === "keyholder") return { ...prev, keyholder_id: item.itemId }
											return { ...prev, [`stamp_key_assign_${stampSlot}`]: item.itemId }
										})
									}

									return (
										<button
											key={item.itemId}
											type="button"
											onClick={handlePick}
											className={cn(
												"bg-surface-container hover:bg-surface-container-high relative flex cursor-pointer flex-col items-center gap-2 rounded-2xl p-3 text-center transition-colors",
												isSelected && "ring-primary ring-2"
											)}
										>
											<IdacImage
												folder={tab}
												imagePath={item.imagePath}
												alt={item.name ?? `#${item.itemId}`}
												className="bg-surface-container-low h-16 w-full rounded-xl p-1.5"
												fallback={<SparkleIcon weight="duotone" className="size-6" />}
											/>
											<div className="text-on-surface line-clamp-2 text-xs font-semibold">
												{item.name ?? `#${item.itemId}`}
											</div>
										</button>
									)
								})}
							</div>
						)}
					</div>

					{totalPages > 1 && (
						<div className="shrink-0">
							<Pagination page={safePage} totalPages={totalPages} onPageChange={setPage} />
						</div>
					)}
				</div>
			</UserboxPageShell>

			<UserboxSaveDock
				pendingCount={pendingCount}
				isSaving={equipMutation.isPending}
				onSave={handleSave}
				onDiscard={() => setDraftOverride(null)}
			/>
		</Container>
	)
}
