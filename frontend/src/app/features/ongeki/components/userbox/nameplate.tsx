import { useMemo, useState } from "react"

import { ImageIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import {
	useCurrentNameplate,
	useEquipNameplate,
	useSearchNameplates,
	useUnlockNameplate
} from "@/app/features/ongeki/hooks/userbox/nameplate"
import { UserboxCatalog } from "@/app/shared/components/userbox/userbox-catalog"
import { UserboxHeroCard } from "@/app/shared/components/userbox/userbox-hero-card"
import { UserboxSaveDock } from "@/app/shared/components/userbox/userbox-save-dock"
import { ASSETS } from "@/app/shared/utils/constants"

export function Nameplate() {
	const [lockedFilter, setLockedFilter] = useState<boolean | null>(null)
	const [pendingNameplate, setPendingNameplate] = useState<number | null>(null)

	const { data: currentNameplate } = useCurrentNameplate()
	const { data: searchResults, isLoading } = useSearchNameplates({ locked: lockedFilter })
	const { data: allItemsData } = useSearchNameplates({ locked: null })
	const { mutate: equipNameplate, isPending: isSaving } = useEquipNameplate()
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
				imageUrl: `${ASSETS.ongeki}/userplate/${item.imagePath}`,
				locked: item.locked
			})),
		[items]
	)

	const handleSelect = (id: number) => {
		setPendingNameplate(currentNameplate?.nameplateId === id ? null : id)
	}

	const handleSave = () => {
		if (pendingNameplate === null || isSaving) return

		equipNameplate(pendingNameplate, {
			onSuccess: () => {
				toast.success("Nameplate equipped")
				setPendingNameplate(null)
			},
			onError: () => toast.error("Failed to equip nameplate")
		})
	}

	const handleUnlock = (id: number) => {
		unlockNameplate(id, {
			onSuccess: () => toast.success("Nameplate unlocked"),
			onError: () => toast.error("Failed to unlock nameplate")
		})
	}

	return (
		<>
			<div className="flex min-h-0 flex-1 flex-col gap-3.5">
				<UserboxHeroCard
					eyebrow="O.N.G.E.K.I. Nameplate"
					title={displayItem?.label || "None"}
					imageUrl={displayItem?.imagePath ? `${ASSETS.ongeki}/userplate/${displayItem.imagePath}` : null}
					fallbackIcon={<ImageIcon className="size-8" />}
					isModified={pendingNameplate !== null}
					onRevert={() => setPendingNameplate(null)}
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

			<UserboxSaveDock
				pendingCount={pendingNameplate !== null ? 1 : 0}
				isSaving={isSaving}
				onSave={handleSave}
				onDiscard={() => setPendingNameplate(null)}
			/>
		</>
	)
}
