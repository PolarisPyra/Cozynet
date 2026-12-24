import { useMemo } from "react"

import { FloppyDiskIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import type { DB } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"

interface DeckBuilderProps {
	deck: DB.OngekiUserDeck
	allCards: (DB.OngekiUserCard & DB.OngekiStaticCards)[]
	activeSlot: number | null
	onSlotClick: (slot: number) => void
	onSave: () => void
	onClearSlot: (slot: number) => void
	isSaving: boolean
}

export function DeckBuilder({
	deck,
	allCards,
	activeSlot,
	onSlotClick,
	onSave,
	onClearSlot,
	isSaving
}: DeckBuilderProps) {
	const slots = useMemo(() => {
		const findCard = (id: number | null) => allCards.find(c => c.cardId === id)
		return [
			{ id: 1, card: findCard(deck.cardId1) },
			{ id: 2, card: findCard(deck.cardId2) },
			{ id: 3, card: findCard(deck.cardId3) }
		]
	}, [deck, allCards])

	return (
		<div className="bg-surface-container-low space-y-5 rounded-[28px] p-5">
			<div className="flex items-center justify-between gap-4">
				<h3 className="font-display text-on-surface text-lg font-semibold">Deck {deck.deckId}</h3>
				<Button size="sm" onClick={onSave} disabled={isSaving}>
					<FloppyDiskIcon className="size-[18px]" />
					{isSaving ? "Saving..." : "Save Deck"}
				</Button>
			</div>

			<div className="flex justify-center">
				<div className="grid w-full max-w-lg grid-cols-3 gap-5">
					{slots.map(slot => (
						<div key={slot.id} className="space-y-2">
							<div
								onClick={() => onSlotClick(slot.id)}
								className={cn(
									"m3-spring-fast relative aspect-[3/4] cursor-pointer overflow-hidden rounded-[20px] transition-transform",
									activeSlot === slot.id
										? "bg-secondary-container scale-[1.02]"
										: "hover:scale-[1.02]",
									!slot.card &&
										"bg-surface-container hover:bg-surface-container-high flex items-center justify-center"
								)}
							>
								{slot.card ? (
									<>
										<img
											src={`${ASSETS.ongeki}/card/${slot.card.imagePath}`}
											alt={slot.card.name || "Card"}
											className="h-full w-full object-cover"
										/>
										<div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity hover:opacity-100">
											<span className="rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white">
												Change
											</span>
										</div>
										<Button
											variant="destructive"
											size="icon-sm"
											className="absolute top-1.5 right-1.5 h-7 w-7 rounded-full shadow-md"
											onClick={e => {
												e.stopPropagation()
												onClearSlot(slot.id)
											}}
										>
											<TrashIcon className="size-4" />
										</Button>
									</>
								) : (
									<div className="text-on-surface-variant text-center">
										<PlusIcon className="mx-auto mb-1 h-5 w-5" />
										<p className="text-xs font-medium">Slot {slot.id}</p>
									</div>
								)}
							</div>
							{slot.card && (
								<div className="text-on-surface-variant truncate text-center text-xs font-medium">{slot.card.name}</div>
							)}
						</div>
					))}
				</div>
			</div>

			{activeSlot && (
				<div className="bg-primary-container text-on-primary-container rounded-full px-4 py-2 text-center text-xs font-semibold">
					Selecting card for Slot {activeSlot}...
				</div>
			)}
		</div>
	)
}
