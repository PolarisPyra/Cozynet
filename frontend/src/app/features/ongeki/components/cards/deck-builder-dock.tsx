import { useMemo, useRef, useState } from "react"

import { ArrowCounterClockwiseIcon, CaretDownIcon, CircleNotchIcon, FloppyDiskIcon, PlusIcon, XIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import type { DB } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"

interface DeckBuilderDockProps {
	deck: DB.OngekiUserDeck
	allDecks: DB.OngekiUserDeck[]
	onDeckSelect: (deck: DB.OngekiUserDeck) => void
	allCards: (DB.OngekiUserCard & DB.OngekiStaticCards)[]
	activeSlot: number | null
	onSlotClick: (slot: number) => void
	onSave: () => void
	onClearSlot: (slot: number) => void
	isSaving: boolean
	onClose?: () => void
	onCardDrop?: (card: DB.OngekiUserCard & DB.OngekiStaticCards, slot: number) => void
	onReset?: () => void
	hasChanges?: boolean
}

export function DeckBuilderDock({
	deck,
	allDecks,
	onDeckSelect,
	allCards,
	activeSlot,
	onSlotClick,
	onSave,
	onClearSlot,
	isSaving,
	onClose,
	onCardDrop,
	onReset,
	hasChanges
}: DeckBuilderDockProps) {
	const slots = useMemo(() => {
		const findCard = (id: number | null) => allCards.find(c => c.cardId === id)
		return [
			{ id: 1, card: findCard(deck.cardId1) },
			{ id: 2, card: findCard(deck.cardId2) },
			{ id: 3, card: findCard(deck.cardId3) }
		]
	}, [deck, allCards])

	const [dragHoverSlot, setDragHoverSlot] = useState<number | null>(null)
	const deckTabsRef = useRef<HTMLDivElement>(null)

	return (
		<div className="bg-surface-container-low shrink-0 overflow-hidden rounded-[24px]">
			<div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
				<div className="flex min-w-0 flex-col gap-1.5">
					<span className="text-on-surface-variant text-[11px] font-bold tracking-wider uppercase">
						Active Deck
					</span>
					{allDecks.length > 0 && (
						<div
							ref={deckTabsRef}
							role="tablist"
							aria-label="Active deck"
							className="bg-surface-container relative flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1"
						>
							<SlidingIndicator containerRef={deckTabsRef} activeKey={deck.deckId} />
							{allDecks.map(d => {
								const isActive = deck.deckId === d.deckId

								return (
									<button
										key={d.deckId}
										type="button"
										role="tab"
										aria-selected={isActive}
										onClick={() => onDeckSelect(d)}
										className={cn(
											"relative z-10 shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-200 select-none focus-visible:outline-none",
											isActive
												? "text-on-primary"
												: "text-on-surface-variant hover:bg-surface-container-high/65 hover:text-on-surface"
										)}
									>
										Deck {d.deckId}
									</button>
								)
							})}
						</div>
					)}
				</div>

				<div className="flex items-center justify-center gap-3">
					{slots.map(slot => (
						<div key={slot.id} className="group relative">
							<div
								onClick={() => onSlotClick(slot.id)}
								onDragOver={e => {
									e.preventDefault()
									e.dataTransfer.dropEffect = "move"
								}}
								onDragEnter={e => {
									e.preventDefault()
									setDragHoverSlot(slot.id)
								}}
								onDragLeave={e => {
									e.preventDefault()
									if (dragHoverSlot === slot.id) {
										setDragHoverSlot(null)
									}
								}}
								onDrop={e => {
									e.preventDefault()
									setDragHoverSlot(null)
									const data = e.dataTransfer.getData("application/json")
									if (data) {
										try {
											const card = JSON.parse(data)
											onCardDrop?.(card, slot.id)
										} catch (err) {
											console.error("Failed to parse dropped card", err)
										}
									}
								}}
								className={cn(
									"m3-spring-fast relative h-[76px] w-[56px] shrink-0 cursor-pointer overflow-hidden rounded-[14px] transition-transform sm:h-[84px] sm:w-[62px]",
									activeSlot === slot.id
										? "bg-secondary-container z-10 scale-105"
										: "z-0 hover:scale-[1.03]",
									dragHoverSlot === slot.id && !activeSlot && "bg-secondary-container z-10 scale-105",
									!slot.card &&
										"bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface flex items-center justify-center"
								)}
							>
								{slot.card ? (
									<img
										src={`${ASSETS.ongeki}/card/${slot.card.imagePath}`}
										alt={slot.card.name || "Card"}
										className="h-full w-full object-cover"
									/>
								) : (
									<PlusIcon className="h-5 w-5" />
								)}

								{activeSlot === slot.id && (
									<div className="bg-primary/20 absolute inset-0 flex items-center justify-center backdrop-blur-[1px]">
										<div className="bg-primary-container h-2.5 w-2.5 animate-pulse rounded-full" />
									</div>
								)}
							</div>

							{slot.card && (
								<button
									type="button"
									aria-label={`Clear slot ${slot.id}`}
									onClick={e => {
										e.stopPropagation()
										onClearSlot(slot.id)
									}}
									className="bg-error-container text-on-error-container hover:bg-error hover:text-on-error m3-effects-fast absolute -top-1.5 -right-1.5 flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-100"
								>
									<XIcon className="size-3.5" />
								</button>
							)}
						</div>
					))}
				</div>

				<div className="flex shrink-0 items-center gap-1.5">
					<Button
						variant="ghost"
						size="sm"
						onClick={onReset}
						disabled={!hasChanges}
						className="h-9 px-3 text-xs"
					>
						<ArrowCounterClockwiseIcon className="size-4" />
						Reset
					</Button>
					<Button variant="ghost" size="sm" onClick={onClose} className="h-9 px-3 text-xs">
						<CaretDownIcon weight="bold" className="size-4" />
						Hide
					</Button>
					<Button size="sm" onClick={onSave} disabled={isSaving || !hasChanges} className="h-9 min-w-[88px]">
						{isSaving && hasChanges ? (
							<CircleNotchIcon className="size-4 animate-spin" />
						) : (
							<>
								<FloppyDiskIcon className="size-4" />
								Save
							</>
						)}
					</Button>
				</div>
			</div>

			{activeSlot && (
				<div className="bg-primary-container text-on-primary-container px-4 py-1.5 text-center text-xs font-semibold">
					Select a card from the gallery above or drag a card to fill Slot {activeSlot}
				</div>
			)}
		</div>
	)
}
