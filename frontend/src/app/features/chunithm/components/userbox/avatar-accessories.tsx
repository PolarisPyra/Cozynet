import { useMemo, useState } from "react"

import { ArrowCounterClockwiseIcon, TShirtIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useAvatarPending } from "@/app/features/chunithm/components/userbox/avatar-pending-context"
import {
	AvatarSlot,
	useCurrentAvatar,
	useSearchAvatarItems,
	useUnlockAvatarItem
} from "@/app/features/chunithm/hooks/userbox/avatar"
import { UserboxCatalog } from "@/app/shared/components/userbox/userbox-catalog"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"

const SLOT_LABELS: Record<AvatarSlot, string> = {
	[AvatarSlot.BACK]: "Back",
	[AvatarSlot.WEAR]: "Wear",
	[AvatarSlot.HEAD]: "Head",
	[AvatarSlot.FACE]: "Face",
	[AvatarSlot.ITEM]: "Item",
	[AvatarSlot.SKIN]: "Skin",
	[AvatarSlot.FRONT]: "Front"
}

const SLOT_ORDER: AvatarSlot[] = [
	AvatarSlot.BACK,
	AvatarSlot.WEAR,
	AvatarSlot.HEAD,
	AvatarSlot.FACE,
	AvatarSlot.ITEM,
	AvatarSlot.SKIN,
	AvatarSlot.FRONT
]

function getCategoryForSlot(slot: AvatarSlot): number {
	const categoryMap: Record<AvatarSlot, number> = {
		[AvatarSlot.BACK]: 7,
		[AvatarSlot.WEAR]: 1,
		[AvatarSlot.HEAD]: 2,
		[AvatarSlot.FACE]: 3,
		[AvatarSlot.ITEM]: 5,
		[AvatarSlot.SKIN]: 4,
		[AvatarSlot.FRONT]: 6
	}
	return categoryMap[slot]
}

function resolveAvatarImageUrl(imagePath?: string) {
	if (!imagePath) return undefined
	return imagePath.startsWith("http") ? imagePath : `${ASSETS.chunithm}/avatar/${imagePath}`
}

export function AvatarAccessories() {
	const [selectedSlot, setSelectedSlot] = useState<AvatarSlot | "all">(AvatarSlot.WEAR)
	const [lockedFilter, setLockedFilter] = useState<boolean | null>(null)

	const { pendingSelections, setPendingSelections } = useAvatarPending()
	const { data: currentAvatar } = useCurrentAvatar()
	const { data: searchResults, isLoading } = useSearchAvatarItems({
		category: selectedSlot === "all" ? null : getCategoryForSlot(selectedSlot),
		locked: lockedFilter
	})
	const { data: allItemsData } = useSearchAvatarItems({ category: null, locked: null })
	const { mutate: unlockAvatarItem, isPending: isUnlocking } = useUnlockAvatarItem()

	const items = useMemo(() => searchResults?.items ?? [], [searchResults])
	const allItems = useMemo(() => allItemsData?.items ?? [], [allItemsData])

	const catalogItems = useMemo(
		() =>
			items.map(item => ({
				id: item.avatarAccessoryId,
				name: item.label,
				imageUrl: resolveAvatarImageUrl(item.imagePath),
				locked: item.locked,
				subtitle: selectedSlot === "all" ? SLOT_LABELS[item.slot as AvatarSlot] : undefined
			})),
		[items, selectedSlot]
	)

	const equippedIds = useMemo(() => {
		if (selectedSlot === "all") {
			return SLOT_ORDER.map(slot => currentAvatar?.[slot]?.avatarAccessoryId).filter(
				(id): id is number => id != null
			)
		}
		return currentAvatar?.[selectedSlot]?.avatarAccessoryId ?? null
	}, [selectedSlot, currentAvatar])

	const previewIds = useMemo(() => {
		if (selectedSlot === "all") {
			return Object.values(pendingSelections).filter((id): id is number => id != null)
		}
		return pendingSelections[selectedSlot] ?? null
	}, [selectedSlot, pendingSelections])

	const handleSelect = (id: number) => {
		const selectedItem =
			items.find(item => item.avatarAccessoryId === id) || allItems.find(item => item.avatarAccessoryId === id)

		if (!selectedItem) {
			toast.error("Item not found")
			return
		}

		const targetSlot = selectedSlot !== "all" ? selectedSlot : (selectedItem.slot as AvatarSlot)
		const currentlyEquippedId = currentAvatar?.[targetSlot]?.avatarAccessoryId

		setPendingSelections(prev => {
			const next = { ...prev }
			if (currentlyEquippedId === id) {
				delete next[targetSlot]
			} else {
				next[targetSlot] = id
			}
			return next
		})
	}

	const handleRevertSlot = (slot: AvatarSlot) => {
		setPendingSelections(prev => {
			const next = { ...prev }
			delete next[slot]
			return next
		})
	}

	const handleUnlock = (id: number) => {
		unlockAvatarItem(id, {
			onSuccess: () => toast.success("Avatar item unlocked"),
			onError: () => toast.error("Failed to unlock avatar item")
		})
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3.5">
			{/* Interactive 7-Slot Selector Strip */}
			<div className="flex shrink-0 flex-col gap-2.5">
				<div className="flex items-center justify-between gap-3">
					<h3 className="font-display text-on-surface text-sm font-bold tracking-tight">Avatar Slots</h3>
					<button
						type="button"
						onClick={() => setSelectedSlot(selectedSlot === "all" ? AvatarSlot.WEAR : "all")}
						className={cn(
							"m3-spring-fast inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full px-3.5 text-xs font-semibold",
							selectedSlot === "all"
								? "bg-primary text-on-primary"
								: "bg-surface-container-low text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
						)}
					>
						{selectedSlot === "all" ? "Showing all slots" : "Browse all slots"}
					</button>
				</div>

				<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
					{SLOT_ORDER.map(slot => {
						const pendingId = pendingSelections[slot]
						const isModified = pendingId !== undefined
						const isActive = selectedSlot === slot
						const avatarPart = isModified
							? allItems.find(item => item.avatarAccessoryId === pendingId) ?? currentAvatar?.[slot]
							: currentAvatar?.[slot]

						const showImage =
							Boolean(avatarPart?.imagePath) && (slot === AvatarSlot.SKIN || avatarPart?.label !== "ノーマル")

						return (
							<div
								key={slot}
								role="button"
								tabIndex={0}
								aria-pressed={isActive}
								onClick={() => setSelectedSlot(slot)}
								onKeyDown={e => {
									if (e.key === "Enter" || e.key === " ") {
										e.preventDefault()
										setSelectedSlot(slot)
									}
								}}
								className={cn(
									"group m3-spring-fast relative flex cursor-pointer flex-col items-center gap-2 rounded-[20px] p-2.5 text-center outline-none",
									isActive
										? "bg-secondary-container text-on-secondary-container"
										: isModified
											? "bg-surface-container-high text-on-surface"
											: "bg-surface-container-low hover:bg-surface-container text-on-surface"
								)}
							>
								<div className="flex h-5 w-full items-center justify-between gap-1 px-0.5">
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
										{SLOT_LABELS[slot]}
									</span>

									{isModified && (
										<button
											type="button"
											title={`Revert ${SLOT_LABELS[slot]}`}
											aria-label={`Revert ${SLOT_LABELS[slot]}`}
											onClick={e => {
												e.stopPropagation()
												handleRevertSlot(slot)
											}}
											className="bg-surface-container-highest text-on-surface hover:bg-primary hover:text-on-primary flex size-5 cursor-pointer items-center justify-center rounded-full transition-colors"
										>
											<ArrowCounterClockwiseIcon className="size-3.5" />
										</button>
									)}
								</div>

								<div
									className={cn(
										"flex h-12 w-full items-center justify-center overflow-hidden rounded-[14px] p-1.5 lg:h-14 2xl:h-16",
										isActive
											? "bg-surface-container-lowest dark:bg-surface-container-high"
											: "bg-surface-container-lowest dark:bg-surface-container-high/75"
									)}
								>
									{showImage ? (
										<img
											src={resolveAvatarImageUrl(avatarPart?.imagePath)}
											alt={SLOT_LABELS[slot]}
											className="max-h-full max-w-full object-contain"
										/>
									) : (
										<TShirtIcon className="text-on-surface-variant size-6 opacity-25" />
									)}
								</div>

								<p className="w-full truncate text-[11px] font-semibold" title={avatarPart?.label || "Default"}>
									{avatarPart?.label || "Default"}
								</p>
							</div>
						)
					})}
				</div>
			</div>

			{/* Inline Avatar Parts Catalog */}
			<UserboxCatalog
				items={catalogItems}
				equippedId={equippedIds}
				previewId={previewIds}
				lockedFilter={lockedFilter}
				onLockedFilterChange={setLockedFilter}
				onSelect={handleSelect}
				onUnlock={handleUnlock}
				isUnlocking={isUnlocking}
				isLoading={isLoading}
				mediaVariant="square"
				searchPlaceholder={
					selectedSlot === "all"
						? "Search all avatar parts..."
						: `Search ${SLOT_LABELS[selectedSlot].toLowerCase()} parts...`
				}
				resetKey={selectedSlot}
			/>
		</div>
	)
}
