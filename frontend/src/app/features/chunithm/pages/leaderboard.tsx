import { useMemo, useState } from "react"

import { GearSixIcon, MedalIcon } from "@phosphor-icons/react"
import { Link } from "react-router-dom"

import LeaderboardCard from "@/app/features/chunithm/components/leaderboard-card"
import { useChunithmVersion, useLeaderboard } from "@/app/features/chunithm/hooks"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { Body, CardGrid, Container, EmptyState } from "@/app/shared/pages/layout/layout"

export default function ChunithmLeaderboard() {
	const version = useChunithmVersion()
	const { data: leaderboard = [], isLoading } = useLeaderboard()
	const [searchQuery, setSearchQuery] = useState("")

	const valid = useMemo(
		() =>
			leaderboard
				.filter(p => p.userName && p.playerRating !== null)
				.map(p => ({ userName: p.userName!, playerRating: p.playerRating!, rank: p.rank })),
		[leaderboard]
	)

	const filtered = useMemo(
		() => valid.filter(p => p.userName.toLowerCase().includes(searchQuery.toLowerCase())),
		[valid, searchQuery]
	)

	const { containerRef, pageSize, gridStyle } = useViewportGrid({
		minWidth: 260,
		minHeight: 86,
		gap: 12,
		minCols: 2,
		maxCols: 4,
		minRows: 3,
		maxRows: 8,
		fallback: 16
	})

	const { page, setPage, totalPages, paged } = usePagination(filtered, pageSize, [searchQuery])

	if (!version) {
		return (
			<Container>
				<Header title="Leaderboard" />
				<Body>
					<EmptyState
						icon={<GearSixIcon className="h-5 w-5" />}
						title="Game version not configured"
						description="Select your active CHUNITHM version in settings to view the leaderboard."
						action={
							<Button asChild size="sm">
								<Link to="/chunithm/settings">Open Settings</Link>
							</Button>
						}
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
						<Spinner size={24} />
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
							icon={<MedalIcon className="h-5 w-5" />}
							title="No players found"
							description="No ranked players match your current search."
							className="flex-1"
						/>
					) : gridStyle ? (
						<div style={gridStyle} className="grid min-h-0 flex-1 gap-3">
							{paged.map(player => (
								<LeaderboardCard key={player.rank} score={player} />
							))}
						</div>
					) : (
						<CardGrid>
							{paged.map(player => (
								<LeaderboardCard key={player.rank} score={player} />
							))}
						</CardGrid>
					)}
				</div>

				<div className="shrink-0">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>
		</Container>
	)
}
