import { useCallback, useEffect, useMemo, useState } from "react"

import { GridFourIcon, MagnifyingGlassIcon, SparkleIcon, StackIcon } from "@phosphor-icons/react"

import { CardGallery } from "@/app/features/ongeki/components/cards/card-gallery"
import { DeckBuilderDock } from "@/app/features/ongeki/components/cards/deck-builder-dock"
import { cardFilters, useOngekiCards, useOngekiDecks } from "@/app/features/ongeki/hooks"
import Header from "@/app/shared/components/common/header"
import { InlineFilters } from "@/app/shared/components/common/inline-filters"
import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Progress } from "@/app/shared/components/ui/progress"
import { getDefaults, useFiltering } from "@/app/shared/hooks/use-filtering"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import type { DB } from "@/app/shared/types"

export default function OngekiDeckManagementPage() {
	const { data: cardData, isLoading: cardsLoading } = useOngekiCards()
	const { decks, isLoading: decksLoading, updateDeck } = useOngekiDecks()

	const [searchQuery, setSearchQuery] = useState("")
	const [filterValues, setFilterValues] = useState(() => getDefaults(cardFilters))
	const [isDockVisible, setIsDockVisible] = useState(true)

	const [draftDeck, setDraftDeck] = useState<DB.OngekiUserDeck | null>(null)
	const [activeSlot, setActiveSlot] = useState<number | null>(null)

	const cards = useMemo(() => cardData?.cards || [], [cardData])
	const filtered = useFiltering(cards, cardFilters, searchQuery, filterValues, "name")

	useEffect(() => {
		if (decks.length > 0 && !draftDeck) {
			setDraftDeck(decks[0])
		}
	}, [decks, draftDeck])

	const stats = useMemo(() => {
		const total = cards.length
		const acquired = cards.filter(c => c.isAcquired === 1).length

		return {
			total,
			acquired,
			percentage: total > 0 ? Math.round((acquired / total) * 100) : 0
		}
	}, [cards])

	const hasChanges = useMemo(() => {
		if (!draftDeck) return false
		const original = decks.find(d => d.deckId === draftDeck.deckId)
		if (!original) return true
		return (
			draftDeck.cardId1 !== original.cardId1 ||
			draftDeck.cardId2 !== original.cardId2 ||
			draftDeck.cardId3 !== original.cardId3
		)
	}, [draftDeck, decks])

	const handleFilterChange = (id: string, val: string) => {
		setFilterValues(prev => ({ ...prev, [id]: val }))
	}

	const resetFilters = () => {
		setFilterValues(getDefaults(cardFilters))
		setSearchQuery("")
	}

	const handleCardClick = useCallback(
		(card: DB.OngekiUserCard & DB.OngekiStaticCards) => {
			if (!activeSlot || !draftDeck) return

			const newDeck = { ...draftDeck }
			if (activeSlot === 1) newDeck.cardId1 = card.cardId
			if (activeSlot === 2) newDeck.cardId2 = card.cardId
			if (activeSlot === 3) newDeck.cardId3 = card.cardId

			setDraftDeck(newDeck)
			setActiveSlot(null)
			setIsDockVisible(true)
		},
		[activeSlot, draftDeck]
	)

	const handleCardDrop = useCallback(
		(card: DB.OngekiUserCard & DB.OngekiStaticCards, slot: number) => {
			if (!draftDeck) return

			const newDeck = { ...draftDeck }
			if (slot === 1) newDeck.cardId1 = card.cardId
			if (slot === 2) newDeck.cardId2 = card.cardId
			if (slot === 3) newDeck.cardId3 = card.cardId

			setDraftDeck(newDeck)
			setIsDockVisible(true)
		},
		[draftDeck]
	)

	const handleReset = () => {
		if (!draftDeck) return
		const original = decks.find(d => d.deckId === draftDeck.deckId)
		if (original) {
			setDraftDeck(original)
		}
	}

	const handleClearSlot = (slot: number) => {
		if (!draftDeck) return
		const newDeck = { ...draftDeck }
		if (slot === 1) newDeck.cardId1 = 0
		if (slot === 2) newDeck.cardId2 = 0
		if (slot === 3) newDeck.cardId3 = 0
		setDraftDeck(newDeck)
	}

	const handleDeckSelect = (deck: DB.OngekiUserDeck) => {
		setDraftDeck(deck)
		setActiveSlot(null)
	}

	const handleSave = () => {
		if (!draftDeck) return
		updateDeck.mutate({
			deckId: draftDeck.deckId || 1,
			cardId1: draftDeck.cardId1 || 0,
			cardId2: draftDeck.cardId2 || 0,
			cardId3: draftDeck.cardId3 || 0
		})
	}

	if (cardsLoading || decksLoading) {
		return (
			<Container>
				<Header title="Deck Builder" />
				<Body>
					<div className="flex flex-1 items-center justify-center">
						<Spinner size={28} />
					</div>
				</Body>
			</Container>
		)
	}

	return (
		<Container>
			<Header
				title="Deck Builder"
				actions={
					!isDockVisible ? (
						<Button size="sm" onClick={() => setIsDockVisible(true)}>
							<StackIcon className="size-[18px]" />
							Deck Editor
						</Button>
					) : undefined
				}
				searchProps={{
					items: cards.map(c => ({ id: c.cardId ?? 0, title: c.name || "" })),
					onSelect: setSearchQuery,
					placeholder: "Quick search character...",
					emptyMessage: "No cards found.",
					groupLabel: "Cards",
					recentStorageKey: "recent:ongeki:cards"
				}}
			/>

			<Body className="gap-3">
				<div className="bg-surface-container-low flex shrink-0 flex-col gap-3 rounded-[22px] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
					<div className="flex flex-wrap items-center gap-4">
						<div className="flex items-center gap-3">
							<div className="bg-primary-container text-on-primary-container flex size-9 items-center justify-center rounded-[12px]">
								<GridFourIcon className="size-[18px]" />
							</div>
							<div>
								<h2 className="font-display text-on-surface text-sm font-semibold tracking-tight">Card Collection</h2>
								<p className="text-on-surface-variant text-xs font-medium tabular-nums">
									{filtered.length.toLocaleString()} cards
								</p>
							</div>
						</div>

						<div className="bg-outline-variant/40 hidden h-7 w-px sm:block" />

						<div className="flex items-center gap-3">
							<div className="bg-tertiary-container text-on-tertiary-container flex size-9 items-center justify-center rounded-[12px]">
								<SparkleIcon className="size-[18px]" />
							</div>
							<div className="flex flex-col gap-1">
								<div className="flex items-center justify-between gap-3">
									<span className="text-on-surface-variant text-xs font-medium">Collection</span>
									<span className="font-display text-on-surface text-xs font-bold tabular-nums">
										{stats.percentage}%
									</span>
								</div>
								<Progress value={stats.percentage} className="h-1.5 w-32" />
							</div>
						</div>
					</div>

					<InlineFilters
						filters={cardFilters}
						filterValues={filterValues}
						onFilterChange={handleFilterChange}
						onClearAll={resetFilters}
					/>
				</div>

				<div className="flex min-h-0 flex-1 flex-col">
					{filtered.length > 0 ? (
						<CardGallery cards={filtered} onCardClick={handleCardClick} />
					) : (
						<EmptyState
							icon={<MagnifyingGlassIcon className="h-5 w-5" />}
							title="No cards match your filters"
							description="Try adjusting your search query or clearing active card filters."
							action={
								<Button variant="tonal" size="sm" onClick={resetFilters}>
									Reset filters
								</Button>
							}
							className="flex-1"
						/>
					)}
				</div>

				{isDockVisible && draftDeck && (
					<DeckBuilderDock
						deck={draftDeck}
						allDecks={decks}
						onDeckSelect={handleDeckSelect}
						allCards={cards}
						activeSlot={activeSlot}
						onSlotClick={setActiveSlot}
						onSave={handleSave}
						onClearSlot={handleClearSlot}
						isSaving={updateDeck.isPending}
						onClose={() => setIsDockVisible(false)}
						onCardDrop={handleCardDrop}
						onReset={handleReset}
						hasChanges={hasChanges}
					/>
				)}
			</Body>
		</Container>
	)
}
