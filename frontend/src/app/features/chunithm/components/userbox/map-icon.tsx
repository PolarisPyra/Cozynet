import { useMemo, useState } from "react"

import { MapTrifoldIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useUserboxPending } from "@/app/features/chunithm/components/userbox/userbox-pending-context"
import { useCurrentMapicon, useSearchMapicons, useUnlockMapicon } from "@/app/features/chunithm/hooks/userbox/mapicon"
import { UserboxCatalog } from "@/app/shared/components/userbox/userbox-catalog"
import { UserboxHeroCard } from "@/app/shared/components/userbox/userbox-hero-card"
import { ASSETS } from "@/app/shared/utils/constants"

export function MapIcon() {
	const [lockedFilter, setLockedFilter] = useState<boolean | null>(null)

	const { mapIcon: pendingMapIcon, setMapIcon } = useUserboxPending()
	const { data: currentMapicon } = useCurrentMapicon()
	const { data: searchResults, isLoading } = useSearchMapicons({ locked: lockedFilter })
	const { data: allItemsData } = useSearchMapicons({ locked: null })
	const { mutate: unlockMapicon, isPending: isUnlocking } = useUnlockMapicon()

	const items = useMemo(() => searchResults?.items ?? [], [searchResults])
	const allItems = useMemo(() => allItemsData?.items ?? [], [allItemsData])

	const displayItem = useMemo(() => {
		if (pendingMapIcon !== null) {
			return (
				allItems.find(item => item.mapiconId === pendingMapIcon) ??
				items.find(item => item.mapiconId === pendingMapIcon) ??
				currentMapicon
			)
		}
		return currentMapicon
	}, [pendingMapIcon, allItems, items, currentMapicon])

	const catalogItems = useMemo(
		() =>
			items.map(item => ({
				id: item.mapiconId,
				name: item.label,
				imageUrl: `${ASSETS.chunithm}/map_icon/${item.imagePath}`,
				locked: item.locked
			})),
		[items]
	)

	const handleSelect = (id: number) => {
		setMapIcon(currentMapicon?.mapiconId === id ? null : id)
	}

	const handleUnlock = (id: number) => {
		unlockMapicon(id, {
			onSuccess: () => toast.success("Map icon unlocked"),
			onError: () => toast.error("Failed to unlock map icon")
		})
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3.5">
			<UserboxHeroCard
				eyebrow="Map Icon"
				title={displayItem?.label || "None"}
				imageUrl={displayItem?.imagePath ? `${ASSETS.chunithm}/map_icon/${displayItem.imagePath}` : null}
				fallbackIcon={<MapTrifoldIcon className="size-8" />}
				isModified={pendingMapIcon !== null}
				onRevert={() => setMapIcon(null)}
				mediaVariant="square"
			/>

			<UserboxCatalog
				items={catalogItems}
				equippedId={currentMapicon?.mapiconId ?? null}
				previewId={pendingMapIcon}
				lockedFilter={lockedFilter}
				onLockedFilterChange={setLockedFilter}
				onSelect={handleSelect}
				onUnlock={handleUnlock}
				isUnlocking={isUnlocking}
				isLoading={isLoading}
				mediaVariant="square"
				searchPlaceholder="Search map icons..."
			/>
		</div>
	)
}
