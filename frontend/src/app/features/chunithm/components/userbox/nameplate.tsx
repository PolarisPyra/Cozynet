import { useMemo, useState } from "react"

import { ImageIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useUserboxPending } from "@/app/features/chunithm/components/userbox/userbox-pending-context"
import {
	useCurrentNameplate,
	useSearchNameplates,
	useUnlockNameplate
} from "@/app/features/chunithm/hooks/userbox/nameplate"
import { UserboxCatalog } from "@/app/shared/components/userbox/userbox-catalog"
import { UserboxHeroCard } from "@/app/shared/components/userbox/userbox-hero-card"
import { ASSETS } from "@/app/shared/utils/constants"

export function Nameplate() {
	const [lockedFilter, setLockedFilter] = useState<boolean | null>(null)

	const { nameplate: pendingNameplate, setNameplate } = useUserboxPending()
	const { data: currentNameplate } = useCurrentNameplate()
	const { data: searchResults, isLoading } = useSearchNameplates({ locked: lockedFilter })
	const { data: allItemsData } = useSearchNameplates({ locked: null })
	const { mutate: unlockNameplate, isPending: isUnlocking } = useUnlockNameplate()

	const items = useMemo(() => searchResults?.items ?? [], [searchResults])
	const allItems = useMemo(() => allItemsData?.items ?? [], [allItemsData])

	const displayItem = useMemo(() => {
		if (pendingNameplate !== null) {
			return (
				allItems.find(item => item.nameplateId === pendingNameplate) ??
				items.find(item => item.nameplateId === pendingNameplate) ??
				currentNameplate
			)
		}
		return currentNameplate
	}, [pendingNameplate, allItems, items, currentNameplate])

	const catalogItems = useMemo(
		() =>
			items.map(item => ({
				id: item.nameplateId,
				name: item.label,
				imageUrl: `${ASSETS.chunithm}/nameplate/${item.imagePath}`,
				locked: item.locked
			})),
		[items]
	)

	const handleSelect = (id: number) => {
		setNameplate(currentNameplate?.nameplateId === id ? null : id)
	}

	const handleUnlock = (id: number) => {
		unlockNameplate(id, {
			onSuccess: () => toast.success("Nameplate unlocked"),
			onError: () => toast.error("Failed to unlock nameplate")
		})
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3.5">
			<UserboxHeroCard
				eyebrow="Nameplate"
				title={displayItem?.label || "None"}
				imageUrl={displayItem?.imagePath ? `${ASSETS.chunithm}/nameplate/${displayItem.imagePath}` : null}
				fallbackIcon={<ImageIcon className="size-8" />}
				isModified={pendingNameplate !== null}
				onRevert={() => setNameplate(null)}
				mediaVariant="wide"
			/>

			<UserboxCatalog
				items={catalogItems}
				equippedId={currentNameplate?.nameplateId ?? null}
				previewId={pendingNameplate}
				lockedFilter={lockedFilter}
				onLockedFilterChange={setLockedFilter}
				onSelect={handleSelect}
				onUnlock={handleUnlock}
				isUnlocking={isUnlocking}
				isLoading={isLoading}
				mediaVariant="wide"
				searchPlaceholder="Search nameplates..."
			/>
		</div>
	)
}
