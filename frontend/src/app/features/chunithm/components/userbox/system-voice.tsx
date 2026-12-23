import { useMemo, useState } from "react"

import { SpeakerHighIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useUserboxPending } from "@/app/features/chunithm/components/userbox/userbox-pending-context"
import {
	useCurrentSystemvoice,
	useSearchSystemvoices,
	useUnlockSystemvoice
} from "@/app/features/chunithm/hooks/userbox/systemvoice"
import { UserboxCatalog } from "@/app/shared/components/userbox/userbox-catalog"
import { UserboxHeroCard } from "@/app/shared/components/userbox/userbox-hero-card"
import { CDN } from "@/app/shared/utils/constants"

export function SystemVoice() {
	const [lockedFilter, setLockedFilter] = useState<boolean | null>(null)

	const { systemVoice: pendingSystemVoice, setSystemVoice } = useUserboxPending()
	const { data: currentVoice } = useCurrentSystemvoice()
	const { data: searchResults, isLoading } = useSearchSystemvoices({ locked: lockedFilter })
	const { data: allItemsData } = useSearchSystemvoices({ locked: null })
	const { mutate: unlockVoice, isPending: isUnlocking } = useUnlockSystemvoice()

	const items = useMemo(() => searchResults?.items ?? [], [searchResults])
	const allItems = useMemo(() => allItemsData?.items ?? [], [allItemsData])

	const displayItem = useMemo(() => {
		if (pendingSystemVoice !== null) {
			return (
				allItems.find(item => item.systemVoiceId === pendingSystemVoice) ??
				items.find(item => item.systemVoiceId === pendingSystemVoice) ??
				currentVoice
			)
		}
		return currentVoice
	}, [pendingSystemVoice, allItems, items, currentVoice])

	const catalogItems = useMemo(
		() =>
			items.map(item => ({
				id: item.systemVoiceId,
				name: item.label,
				imageUrl: `${CDN}/chunithm/system_voice_thumbnails/${item.imagePath}`,
				locked: item.locked
			})),
		[items]
	)

	const handleSelect = (id: number) => {
		setSystemVoice(currentVoice?.systemVoiceId === id ? null : id)
	}

	const handleUnlock = (id: number) => {
		unlockVoice(id, {
			onSuccess: () => toast.success("System voice unlocked"),
			onError: () => toast.error("Failed to unlock system voice")
		})
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3.5">
			<UserboxHeroCard
				eyebrow="System Voice"
				title={displayItem?.label || "None"}
				imageUrl={
					displayItem?.imagePath ? `${CDN}/chunithm/system_voice_thumbnails/${displayItem.imagePath}` : null
				}
				fallbackIcon={<SpeakerHighIcon className="size-8" />}
				isModified={pendingSystemVoice !== null}
				onRevert={() => setSystemVoice(null)}
				mediaVariant="square"
			/>

			<UserboxCatalog
				items={catalogItems}
				equippedId={currentVoice?.systemVoiceId ?? null}
				previewId={pendingSystemVoice}
				lockedFilter={lockedFilter}
				onLockedFilterChange={setLockedFilter}
				onSelect={handleSelect}
				onUnlock={handleUnlock}
				isUnlocking={isUnlocking}
				isLoading={isLoading}
				mediaVariant="square"
				searchPlaceholder="Search system voices..."
			/>
		</div>
	)
}
