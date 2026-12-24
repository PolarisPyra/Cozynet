import { useMemo, useState } from "react"

import { SparkleIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useUserboxPending } from "@/app/features/chunithm/components/userbox/userbox-pending-context"
import {
	useCurrentCharacter,
	useSearchCharacters,
	useUnlockCharacter
} from "@/app/features/chunithm/hooks/userbox/character"
import { UserboxCatalog } from "@/app/shared/components/userbox/userbox-catalog"
import { UserboxHeroCard } from "@/app/shared/components/userbox/userbox-hero-card"
import { ASSETS } from "@/app/shared/utils/constants"

export function Character() {
	const [lockedFilter, setLockedFilter] = useState<boolean | null>(null)

	const { character: pendingCharacter, setCharacter } = useUserboxPending()
	const { data: currentCharacter } = useCurrentCharacter()
	const { data: searchResults, isLoading } = useSearchCharacters({ locked: lockedFilter })
	const { data: allItemsData } = useSearchCharacters({ locked: null })
	const { mutate: unlockCharacter, isPending: isUnlocking } = useUnlockCharacter()

	const items = useMemo(() => searchResults?.items ?? [], [searchResults])
	const allItems = useMemo(() => allItemsData?.items ?? [], [allItemsData])

	const displayItem = useMemo(() => {
		if (pendingCharacter !== null) {
			return (
				allItems.find(item => item.characterId === pendingCharacter) ??
				items.find(item => item.characterId === pendingCharacter) ??
				currentCharacter
			)
		}
		return currentCharacter
	}, [pendingCharacter, allItems, items, currentCharacter])

	const catalogItems = useMemo(
		() =>
			items.map(item => ({
				id: item.characterId,
				name: item.label,
				imageUrl: `${ASSETS.chunithm}/characters/${item.imagePath}`,
				locked: item.locked
			})),
		[items]
	)

	const handleSelect = (id: number) => {
		setCharacter(currentCharacter?.characterId === id ? null : id)
	}

	const handleUnlock = (id: number) => {
		unlockCharacter(id, {
			onSuccess: () => toast.success("Character unlocked"),
			onError: () => toast.error("Failed to unlock character")
		})
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3.5">
			<UserboxHeroCard
				eyebrow="Character"
				title={displayItem?.label || "None"}
				imageUrl={displayItem?.imagePath ? `${ASSETS.chunithm}/characters/${displayItem.imagePath}` : null}
				fallbackIcon={<SparkleIcon className="size-8" />}
				isModified={pendingCharacter !== null}
				onRevert={() => setCharacter(null)}
				mediaVariant="square"
			/>

			<UserboxCatalog
				items={catalogItems}
				equippedId={currentCharacter?.characterId ?? null}
				previewId={pendingCharacter}
				lockedFilter={lockedFilter}
				onLockedFilterChange={setLockedFilter}
				onSelect={handleSelect}
				onUnlock={handleUnlock}
				isUnlocking={isUnlocking}
				isLoading={isLoading}
				mediaVariant="square"
				searchPlaceholder="Search characters..."
			/>
		</div>
	)
}
