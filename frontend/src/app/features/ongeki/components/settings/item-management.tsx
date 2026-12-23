import { useState } from "react"

import { ImageIcon, LockSimpleOpenIcon, PaperclipIcon, SparkleIcon, StackIcon, TShirtIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import {
	useOngekiVersion,
	useUnlockAllCards,
	useUnlockAllItems,
	useUnlockSpecificItem
} from "@/app/features/ongeki/hooks"
import { Button } from "@/app/shared/components/ui/button"

const ItemManagement = () => {
	const version = useOngekiVersion()

	const { mutate: unlockAllCards } = useUnlockAllCards()
	const { mutate: unlockAllItems } = useUnlockAllItems()
	const { mutate: unlockSpecificItem } = useUnlockSpecificItem()

	const [isUnlocking, setIsUnlocking] = useState<{ [key: string]: boolean }>({
		cards: false,
		items: false,
		specific: false
	})

	const handleUnlockAllCards = () => {
		if (!version) return

		setIsUnlocking(prev => ({ ...prev, cards: true }))
		unlockAllCards(Number(version), {
			onSuccess: () => toast.success("Cards unlocked successfully!"),
			onError: () => toast.error("Failed to unlock cards"),
			onSettled: () => setIsUnlocking(prev => ({ ...prev, cards: false }))
		})
	}

	const handleUnlockAllItems = () => {
		if (!version) return

		setIsUnlocking(prev => ({ ...prev, items: true }))
		unlockAllItems(version, {
			onSuccess: () => toast.success("Items unlocked successfully!"),
			onError: () => toast.error("Failed to unlock Items"),
			onSettled: () => setIsUnlocking(prev => ({ ...prev, items: false }))
		})
	}

	const handleUnlockSpecificItem = (itemKind: number) => {
		if (!version) return

		setIsUnlocking(prev => ({ ...prev, specific: true }))
		unlockSpecificItem(
			{ itemKind, version: Number(version) },
			{
				onSuccess: () => toast.success("Items unlocked successfully!"),
				onError: () => toast.error("Failed to unlock items"),
				onSettled: () => setIsUnlocking(prev => ({ ...prev, specific: false }))
			}
		)
	}

	const unlockActions = [
		{
			label: "Nameplates",
			icon: ImageIcon,
			disabled: !version || isUnlocking.specific,
			loading: isUnlocking.specific,
			onClick: () => handleUnlockSpecificItem(2)
		},
		{
			label: "Costumes",
			icon: TShirtIcon,
			disabled: !version || isUnlocking.specific,
			loading: isUnlocking.specific,
			onClick: () => handleUnlockSpecificItem(17)
		},
		{
			label: "Attachments",
			icon: PaperclipIcon,
			disabled: !version || isUnlocking.specific,
			loading: isUnlocking.specific,
			onClick: () => handleUnlockSpecificItem(19)
		},
		{
			label: "All Cards",
			icon: StackIcon,
			disabled: !version || isUnlocking.cards,
			loading: isUnlocking.cards,
			onClick: handleUnlockAllCards
		}
	]

	return (
		<section className="bg-surface-container-low flex w-full flex-col gap-4 rounded-[24px] p-5">
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
				<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
					Item Unlocks
				</div>
				<Button onClick={handleUnlockAllItems} disabled={!version || isUnlocking.items} size="sm" className="h-9 px-4">
					<SparkleIcon className="size-4" />
					{isUnlocking.items ? "Unlocking..." : "Unlock All Items"}
				</Button>
			</div>

			<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
				{unlockActions.map(action => {
					const Icon = action.icon
					return (
						<div
							key={action.label}
							className="bg-surface-container flex items-center justify-between gap-3 rounded-[20px] p-4"
						>
							<div className="flex items-center gap-3">
								<div className="bg-surface-container-high text-primary flex size-10 shrink-0 items-center justify-center rounded-[14px]">
									<Icon className="size-5" />
								</div>
								<span className="font-display text-on-surface text-sm font-semibold">{action.label}</span>
							</div>
							<Button
								onClick={action.onClick}
								variant="tonal"
								size="sm"
								disabled={action.disabled}
								className="h-8 px-3.5 text-xs"
							>
								<LockSimpleOpenIcon className="size-4" />
								{action.loading ? "Unlocking..." : "Unlock"}
							</Button>
						</div>
					)
				})}
			</div>
		</section>
	)
}

export default ItemManagement
