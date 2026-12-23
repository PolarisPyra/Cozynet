import { GearSixIcon, UsersThreeIcon } from "@phosphor-icons/react"
import { Link } from "react-router-dom"

import RivalCard from "@/app/features/chunithm/components/rival-card"
import { useChunithmVersion } from "@/app/features/chunithm/hooks"
import useRivalsManagement from "@/app/features/chunithm/hooks/use-rivals-management"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { Body, CardGrid, Container, EmptyState } from "@/app/shared/pages/layout/layout"

export default function ChunithmRivals() {
	const version = useChunithmVersion()
	const { rivalIds, rivalCount, users, filteredRivals, setSearchQuery, handleAddRival, handleRemoveRival, isLoading } =
		useRivalsManagement()

	const { containerRef, pageSize, gridStyle } = useViewportGrid({
		minWidth: 260,
		minHeight: 146,
		gap: 14,
		minCols: 2,
		maxCols: 4,
		minRows: 2,
		maxRows: 6,
		fallback: 12
	})

	const { page, setPage, totalPages, paged } = usePagination(filteredRivals, pageSize)

	if (!version) {
		return (
			<Container>
				<Header title="Rivals" />
				<Body>
					<EmptyState
						icon={<GearSixIcon className="h-5 w-5" />}
						title="Game version not configured"
						description="Select your active CHUNITHM version in settings to manage rivals."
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
				<Header title="Rivals" />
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
				title="Rivals"
				actions={
					<Badge variant="secondary" className="tabular-nums">
						{rivalCount} / 3 Active
					</Badge>
				}
				searchProps={{
					items: users.map(u => ({ id: u.id, title: u.username || "" })),
					onSelect: setSearchQuery,
					placeholder: "Search players...",
					emptyMessage: "No users found.",
					groupLabel: "Users"
				}}
			/>
			<Body className="gap-3.5">
				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					{filteredRivals.length === 0 ? (
						<EmptyState
							icon={<UsersThreeIcon className="h-5 w-5" />}
							title="No players found"
							description="Try a different username search or check back when more players join."
							className="flex-1"
						/>
					) : gridStyle ? (
						<div style={gridStyle} className="grid min-h-0 flex-1 gap-3.5">
							{paged.map(rival => (
								<RivalCard
									key={rival.id}
									score={rival}
									rivalIds={rivalIds}
									rivalCount={rivalCount}
									onAddRival={handleAddRival}
									onRemoveRival={handleRemoveRival}
								/>
							))}
						</div>
					) : (
						<CardGrid>
							{paged.map(rival => (
								<RivalCard
									key={rival.id}
									score={rival}
									rivalIds={rivalIds}
									rivalCount={rivalCount}
									onAddRival={handleAddRival}
									onRemoveRival={handleRemoveRival}
								/>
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
