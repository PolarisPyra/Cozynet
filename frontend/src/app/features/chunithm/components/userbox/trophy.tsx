import { useMemo, useState } from "react"

import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { TrophyBanner } from "@/app/features/chunithm/components/userbox/trophy-banner"
import { useUserboxPending } from "@/app/features/chunithm/components/userbox/userbox-pending-context"
import {
	useCurrentTrophies,
	useSearchTrophies,
	useUnlockTrophy,
	type TrophyItem
} from "@/app/features/chunithm/hooks/userbox/trophy"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { UserboxCatalog, type UserboxCatalogItem } from "@/app/shared/components/userbox/userbox-catalog"
import { cn } from "@/app/shared/utils"
import { TrophyRareType } from "@/app/shared/utils/enums"

type TrophySlot = "main" | "sub1" | "sub2"

interface TrophyCatalogItem extends UserboxCatalogItem {
	imagePath: string | null
	trophyRareType: TrophyRareType
}

const TROPHY_SLOTS: Array<{ key: TrophySlot; label: string }> = [
	{ key: "main", label: "Main Trophy" },
	{ key: "sub1", label: "Sub Trophy 1" },
	{ key: "sub2", label: "Sub Trophy 2" }
]

const RARITY_OPTIONS: Array<{ value: string; label: string }> = [
	{ value: "all", label: "All Rarities" },
	{ value: String(TrophyRareType.Normal), label: "Normal" },
	{ value: String(TrophyRareType.Bronze), label: "Bronze" },
	{ value: String(TrophyRareType.Silver), label: "Silver" },
	{ value: String(TrophyRareType.Gold), label: "Gold" },
	{ value: String(TrophyRareType.Platinum), label: "Platinum" },
	{ value: String(TrophyRareType.Rainbow), label: "Rainbow" },
	{ value: String(TrophyRareType.Ultima), label: "Ultima" },
	{ value: String(TrophyRareType.Staff), label: "Staff" },
	{ value: String(TrophyRareType.Ongeki), label: "O.N.G.E.K.I." },
	{ value: String(TrophyRareType.Maimai), label: "maimai" },
	{ value: String(TrophyRareType.Pheonix_g), label: "Phoenix Gold" },
	{ value: String(TrophyRareType.Pheonix_p), label: "Phoenix Platinum" },
	{ value: String(TrophyRareType.Pheonix_r), label: "Phoenix Rainbow" }
]

export function Trophy() {
	const [activeSlot, setActiveSlot] = useState<TrophySlot>("main")
	const [lockedFilter, setLockedFilter] = useState<boolean | null>(null)
	const [rareTypeFilter, setRareTypeFilter] = useState<number | null>(null)

	const { trophy: pendingTrophy, setTrophy } = useUserboxPending()
	const { data: currentTrophies = [] } = useCurrentTrophies()
	const { data: searchResults, isLoading } = useSearchTrophies({
		locked: lockedFilter,
		rareType: rareTypeFilter
	})
	const { data: allItemsData } = useSearchTrophies({ locked: null })
	const { mutate: unlockTrophy, isPending: isUnlocking } = useUnlockTrophy()

	const items = useMemo(() => searchResults?.items ?? [], [searchResults])
	const allItems = useMemo(() => allItemsData?.items ?? [], [allItemsData])

	const currentBySlot = useMemo<Record<TrophySlot, TrophyItem | undefined>>(
		() => ({
			main: currentTrophies.find(t => t.slot === "main"),
			sub1: currentTrophies.find(t => t.slot === "sub1"),
			sub2: currentTrophies.find(t => t.slot === "sub2")
		}),
		[currentTrophies]
	)

	const displayBySlot = useMemo<Record<TrophySlot, TrophyItem | undefined>>(() => {
		const resolveSlot = (slot: TrophySlot) => {
			const pendingId = pendingTrophy[slot]
			if (pendingId !== undefined) {
				return allItems.find(i => i.trophyId === pendingId) ?? items.find(i => i.trophyId === pendingId)
			}
			return currentBySlot[slot]
		}
		return {
			main: resolveSlot("main"),
			sub1: resolveSlot("sub1"),
			sub2: resolveSlot("sub2")
		}
	}, [pendingTrophy, allItems, items, currentBySlot])

	const catalogItems = useMemo<TrophyCatalogItem[]>(
		() =>
			items.map(item => ({
				id: item.trophyId,
				name: item.label,
				locked: Boolean(item.locked),
				imagePath: item.imagePath,
				trophyRareType: item.trophyRareType
			})),
		[items]
	)

	const handleSelect = (id: number) => {
		const currentlyEquippedId = currentBySlot[activeSlot]?.trophyId
		setTrophy(prev => {
			const next = { ...prev }
			if (currentlyEquippedId === id) {
				delete next[activeSlot]
			} else {
				next[activeSlot] = id
			}
			return next
		})
	}

	const handleRevertSlot = (slot: TrophySlot) => {
		setTrophy(prev => {
			const next = { ...prev }
			delete next[slot]
			return next
		})
	}

	const handleUnlock = (id: number) => {
		unlockTrophy(id, {
			onSuccess: () => toast.success("Trophy unlocked"),
			onError: () => toast.error("Failed to unlock trophy")
		})
	}

	const activeSlotLabel = TROPHY_SLOTS.find(s => s.key === activeSlot)?.label ?? "Main Trophy"

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3.5">
			{/* Interactive 3-Slot Trophy Selector */}
			<div className="grid shrink-0 grid-cols-1 gap-3 md:grid-cols-3">
				{TROPHY_SLOTS.map(({ key, label }) => {
					const trophy = displayBySlot[key]
					const isActive = activeSlot === key
					const isModified = pendingTrophy[key] !== undefined

					return (
						<div
							key={key}
							role="button"
							tabIndex={0}
							aria-pressed={isActive}
							onClick={() => setActiveSlot(key)}
							onKeyDown={e => {
								if (e.key === "Enter" || e.key === " ") {
									e.preventDefault()
									setActiveSlot(key)
								}
							}}
							className={cn(
								"m3-spring-fast flex min-w-0 cursor-pointer flex-col gap-2 rounded-[20px] p-3 text-left outline-none",
								isActive
									? "bg-secondary-container text-on-secondary-container"
									: isModified
										? "bg-surface-container-high text-on-surface"
										: "bg-surface-container-low hover:bg-surface-container text-on-surface"
							)}
						>
							<div className="flex h-6 items-center justify-between gap-2">
								<span
									className={cn(
										"text-[11px] font-bold tracking-wider uppercase",
										isActive
											? "text-on-secondary-container"
											: isModified
												? "text-on-surface"
												: "text-on-surface-variant"
									)}
								>
									{label}
								</span>

								<div className="flex items-center gap-1.5">
									{isModified && (
										<>
											<span className="bg-primary text-on-primary rounded-full px-2 py-0.5 text-[10px] font-bold">
												Edited
											</span>
											<button
												type="button"
												title={`Revert ${label}`}
												aria-label={`Revert ${label}`}
												onClick={e => {
													e.stopPropagation()
													handleRevertSlot(key)
												}}
												className="bg-surface-container-highest text-on-surface hover:bg-primary hover:text-on-primary flex size-6 cursor-pointer items-center justify-center rounded-full transition-colors"
											>
												<ArrowCounterClockwiseIcon className="size-3.5" />
											</button>
										</>
									)}
								</div>
							</div>

							<div
								className={cn(
									"relative flex h-12 w-full shrink-0 items-center justify-center overflow-hidden rounded-[14px] px-2 py-1.5",
									isActive
										? "bg-surface-container-lowest dark:bg-surface-container-high"
										: "bg-surface-container-lowest dark:bg-surface-container-high/75"
								)}
							>
								<TrophyBanner
									label={trophy?.label}
									imagePath={trophy?.imagePath}
									rareType={trophy?.trophyRareType}
								/>
							</div>

							<p className="truncate text-xs font-semibold" title={trophy?.label || "None"}>
								{trophy?.label || "None"}
							</p>
						</div>
					)
				})}
			</div>

			{/* Inline Trophy Catalog */}
			<UserboxCatalog
				items={catalogItems}
				equippedId={currentBySlot[activeSlot]?.trophyId ?? null}
				previewId={pendingTrophy[activeSlot] ?? null}
				lockedFilter={lockedFilter}
				onLockedFilterChange={setLockedFilter}
				onSelect={handleSelect}
				onUnlock={handleUnlock}
				isUnlocking={isUnlocking}
				isLoading={isLoading}
				mediaVariant="wide"
				searchPlaceholder={`Search trophies for ${activeSlotLabel}...`}
				extraControls={
					<Select
						value={rareTypeFilter === null ? "all" : String(rareTypeFilter)}
						onValueChange={value => setRareTypeFilter(value === "all" ? null : Number(value))}
					>
						<SelectTrigger className="bg-surface-container-high h-9 w-[150px] rounded-full border-none px-3.5 text-xs font-semibold">
							<SelectValue placeholder="All Rarities" />
						</SelectTrigger>
						<SelectContent>
							{RARITY_OPTIONS.map(option => (
								<SelectItem key={option.value} value={option.value}>
									{option.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				}
				renderMedia={(item, { isLocked }) => (
					<TrophyBanner
						label={item.name}
						imagePath={item.imagePath}
						rareType={item.trophyRareType}
						dimmed={isLocked}
					/>
				)}
				resetKey={`${activeSlot}-${rareTypeFilter ?? "all"}`}
			/>
		</div>
	)
}
