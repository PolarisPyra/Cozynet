import { useMemo } from "react"

import { CardItem } from "@/app/features/ongeki/components/cards/card-item"
import { Pagination } from "@/app/shared/components/common/pagination"
import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import type { DB } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"

interface CardGalleryProps {
	cards: (DB.OngekiUserCard & DB.OngekiStaticCards)[]
	loading?: boolean
	onCardClick?: (item: DB.OngekiUserCard & DB.OngekiStaticCards) => void
}

export function CardGallery({ cards, loading = false, onCardClick }: CardGalleryProps) {
	const { containerRef, pageSize, gridStyle, isDesktopFitted } = useViewportGrid({
		minWidth: 132,
		minHeight: 176,
		gap: 12,
		minCols: 4,
		maxCols: 10,
		minRows: 2,
		maxRows: 5,
		fallback: 24
	})

	const list = useMemo(() => cards || [], [cards])
	const { page, setPage, totalPages, paged: pagedCards } = usePagination(list, pageSize, [list.length])

	if (loading) {
		return (
			<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
				<div
					style={gridStyle}
					className={cn(
						"grid min-h-0 flex-1 gap-3",
						!gridStyle && "grid-cols-[repeat(auto-fill,minmax(140px,1fr))]"
					)}
				>
					{Array.from({ length: pageSize }).map((_, idx) => (
						<div key={idx} className="flex h-full min-h-0 w-full items-center justify-center">
							<Skeleton className="aspect-[3/4] max-h-full w-full rounded-[16px]" />
						</div>
					))}
				</div>
			</div>
		)
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3">
			<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
				<div
					style={gridStyle}
					className={cn(
						"grid min-h-0 flex-1 gap-3",
						!gridStyle && "grid-cols-[repeat(auto-fill,minmax(140px,1fr))]"
					)}
				>
					{pagedCards.map(card => (
						<CardItem key={card.id} item={card} onClick={onCardClick} fitted={isDesktopFitted} />
					))}
				</div>
			</div>
			<div className="shrink-0">
				<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
			</div>
		</div>
	)
}
