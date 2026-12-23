import { useMemo, useState } from "react"

import { SlidersHorizontalIcon, TrophyIcon } from "@phosphor-icons/react"

import LeaderboardCard from "@/app/features/ongeki/components/leaderboard-card"
import { useLeaderboard, useOngekiVersion } from "@/app/features/ongeki/hooks"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"

export default function OngekiLeaderboard() {
	const version = useOngekiVersion()
	const { data: leaderboard = [], isLoading } = useLeaderboard()
	const [searchQuery, setSearchQuery] = useState("")

	const { containerRef, pageSize, gridStyle } = useViewportGrid({
		minWidth: 280,
		minHeight: 84,
		gap: 14,
		minCols: 2,
		maxCols: 4,
		minRows: 3,
		maxRows: 8,
		fallback: 16
	})

	const valid = useMemo(
		() =>
			leaderboard
				.filter(p => p.userName && p.playerRating !== null)
				.map(p => ({
					userName: p.userName!,
					playerRating: p.playerRating!,
					newPlayerRating: p.newPlayerRating,
					rank: p.rank
				})),
		[leaderboard]
	)

	const filtered = useMemo(
		() => valid.filter(p => p.userName.toLowerCase().includes(searchQuery.toLowerCase())),
		[valid, searchQuery]
	)

	const { page, setPage, totalPages, paged } = usePagination(filtered, pageSize, [searchQuery])

	if (!version) {
		return (
			<Container>
				<Header title="Leaderboard" />
				<Body>
					<EmptyState
						icon={<SlidersHorizontalIcon className="h-5 w-5" />}
						title="Set your game version first"
						description="Choose an O.N.G.E.K.I. version in settings to view the player leaderboard."
						className="flex-1"
					/>
				</Body>
			</Container>
		)
	}

	if (isLoading) {
		return (
			<Container>
				<Header title="Leaderboard" />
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
				title="Leaderboard"
				searchProps={{
					items: valid.map(p => ({ id: p.rank, title: p.userName })),
					onSelect: setSearchQuery,
					placeholder: "Search players...",
					emptyMessage: "No players found.",
					groupLabel: "Players"
				}}
			/>
			<Body className="gap-3.5">
				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					{filtered.length === 0 ? (
						<EmptyState
							icon={<TrophyIcon className="h-5 w-5" />}
							title="No players found"
							description={
								searchQuery ? "Try adjusting your search query." : "Play O.N.G.E.K.I. to appear on the leaderboard."
							}
							className="flex-1"
						/>
					) : (
						<div
							style={gridStyle}
							className={cn(
								"grid min-h-0 flex-1 gap-3.5",
								!gridStyle && "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
							)}
						>
							{paged.map(player => (
								<LeaderboardCard key={player.rank} score={player} />
							))}
						</div>
					)}
				</div>

				<div className="shrink-0">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>
		</Container>
	)
}
