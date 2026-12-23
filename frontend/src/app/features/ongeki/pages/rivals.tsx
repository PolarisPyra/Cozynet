import { useMemo, useState } from "react"

import { SlidersHorizontalIcon, UsersThreeIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import {
	useAddRival,
	useOngekiVersion,
	useRemoveRival,
	useRivalCount,
	useRivalUsers,
	useRivals
} from "@/app/features/ongeki/hooks"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import { RivalInfoCard } from "@/app/shared/components/common/rival-info-card"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"

export function OngekiRivals() {
	const [searchQuery, setSearchQuery] = useState("")

	const version = useOngekiVersion()
	const { data: rivalIds = [], isLoading: isLoadingRivals } = useRivals()
	const { data: rivalCount = 0, isLoading: isLoadingCount } = useRivalCount()
	const { data: users = [], isLoading: isLoadingUsers } = useRivalUsers()
	const { mutate: addRival } = useAddRival()
	const { mutate: removeRival } = useRemoveRival()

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

	const filtered = useMemo(
		() => users.filter(u => u.username.toLowerCase().includes(searchQuery.toLowerCase())),
		[users, searchQuery]
	)

	const { page, setPage, totalPages, paged } = usePagination(filtered, pageSize, [searchQuery])

	const handleAdd = (id: number) => {
		if (rivalCount >= 3) return toast.error("Max 3 rivals")
		addRival(id, { onSuccess: () => toast.success("Added"), onError: () => toast.error("Failed") })
	}

	const handleRemove = (id: number) => {
		removeRival(id, { onSuccess: () => toast.success("Removed"), onError: () => toast.error("Failed") })
	}

	const isLoading = isLoadingRivals || isLoadingCount || isLoadingUsers

	if (!version) {
		return (
			<Container>
				<Header title="Rivals" />
				<Body>
					<EmptyState
						icon={<SlidersHorizontalIcon className="h-5 w-5" />}
						title="Set your game version first"
						description="Choose an O.N.G.E.K.I. version in settings to manage your rivals."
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
						<Spinner size={28} />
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
					<Badge variant="secondary" className="h-8 px-3.5 text-xs font-semibold tabular-nums">
						{rivalCount} / 3 rivals
					</Badge>
				}
				searchProps={{
					items: users.map(u => ({ id: u.id, title: u.username })),
					onSelect: setSearchQuery,
					placeholder: "Search players...",
					emptyMessage: "No users found.",
					groupLabel: "Users"
				}}
			/>
			<Body className="gap-3.5">
				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					{filtered.length === 0 ? (
						<EmptyState
							icon={<UsersThreeIcon className="h-5 w-5" />}
							title="No users found"
							description={searchQuery ? "Try a different username search." : "No other players are available yet."}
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
							{paged.map(user => (
								<RivalInfoCard
									key={user.id}
									user={user}
									isRival={rivalIds.includes(user.id)}
									onAddRival={handleAdd}
									onRemoveRival={handleRemove}
									rivalCount={rivalCount}
								/>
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
