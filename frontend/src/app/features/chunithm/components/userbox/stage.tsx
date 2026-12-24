import { useMemo, useState } from "react"

import { MicrophoneStageIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useUserboxPending } from "@/app/features/chunithm/components/userbox/userbox-pending-context"
import { useCurrentStage, useSearchStages, useUnlockStage } from "@/app/features/chunithm/hooks/userbox/stage"
import { UserboxCatalog } from "@/app/shared/components/userbox/userbox-catalog"
import { UserboxHeroCard } from "@/app/shared/components/userbox/userbox-hero-card"
import { ASSETS } from "@/app/shared/utils/constants"

export function Stage() {
	const [lockedFilter, setLockedFilter] = useState<boolean | null>(null)

	const { stage: pendingStage, setStage } = useUserboxPending()
	const { data: currentStage } = useCurrentStage()
	const { data: searchResults, isLoading } = useSearchStages({ locked: lockedFilter })
	const { data: allItemsData } = useSearchStages({ locked: null })
	const { mutate: unlockStage, isPending: isUnlocking } = useUnlockStage()

	const items = useMemo(() => searchResults?.items ?? [], [searchResults])
	const allItems = useMemo(() => allItemsData?.items ?? [], [allItemsData])

	const displayItem = useMemo(() => {
		if (pendingStage !== null) {
			return (
				allItems.find(item => item.stageId === pendingStage) ??
				items.find(item => item.stageId === pendingStage) ??
				currentStage
			)
		}
		return currentStage
	}, [pendingStage, allItems, items, currentStage])

	const catalogItems = useMemo(
		() =>
			items.map(item => ({
				id: item.stageId,
				name: item.label,
				imageUrl: `${ASSETS.chunithm}/stage/${item.imagePath}`,
				locked: item.locked
			})),
		[items]
	)

	const handleSelect = (id: number) => {
		setStage(currentStage?.stageId === id ? null : id)
	}

	const handleUnlock = (id: number) => {
		unlockStage(id, {
			onSuccess: () => toast.success("Stage unlocked"),
			onError: () => toast.error("Failed to unlock stage")
		})
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3.5">
			<UserboxHeroCard
				eyebrow="Stage Background"
				title={displayItem?.label || "None"}
				imageUrl={displayItem?.imagePath ? `${ASSETS.chunithm}/stage/${displayItem.imagePath}` : null}
				fallbackIcon={<MicrophoneStageIcon className="size-8" />}
				isModified={pendingStage !== null}
				onRevert={() => setStage(null)}
				mediaVariant="video"
			/>

			<UserboxCatalog
				items={catalogItems}
				equippedId={currentStage?.stageId ?? null}
				previewId={pendingStage}
				lockedFilter={lockedFilter}
				onLockedFilterChange={setLockedFilter}
				onSelect={handleSelect}
				onUnlock={handleUnlock}
				isUnlocking={isUnlocking}
				isLoading={isLoading}
				mediaVariant="video"
				searchPlaceholder="Search stages..."
			/>
		</div>
	)
}
