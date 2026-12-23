import { useEffect, useMemo, useState } from "react"

import { GearSixIcon, HeartIcon } from "@phosphor-icons/react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import FavoriteCard from "@/app/features/chunithm/components/favorite-card"
import {
	useAddFavorite,
	useChunithmSongs,
	useChunithmVersion,
	useFavorites,
	useRemoveFavorite
} from "@/app/features/chunithm/hooks"
import { DensityToggle } from "@/app/shared/components/common/density-toggle"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportContent } from "@/app/shared/hooks/use-viewport-layout"
import { Body, CardGrid, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import type { DB } from "@/app/shared/types"
import { CDN } from "@/app/shared/utils/constants"

const FAVORITES_DENSITY_KEY = "favorites-density"

export default function ChunithmFavorites() {
	const { songId } = useParams()
	const navigate = useNavigate()
	const version = useChunithmVersion()

	const { data: songs = [], isLoading: isLoadingSongs } = useChunithmSongs()
	const { data: favoriteSongIds = [], isLoading: isLoadingFavorites } = useFavorites()
	const { mutate: addFavorite } = useAddFavorite()
	const { mutate: removeFavorite } = useRemoveFavorite()

	const [searchQuery, setSearchQuery] = useState("")
	const [density, setDensity] = useState<"list" | "grid">(() => {
		try {
			const saved = localStorage.getItem(FAVORITES_DENSITY_KEY)
			if (saved === "grid" || saved === "comfortable") return "grid"
			return "list"
		} catch {
			return "list"
		}
	})

	useEffect(() => {
		localStorage.setItem(FAVORITES_DENSITY_KEY, density)
	}, [density])

	const deepLinkedSongId = useMemo(() => {
		const parsed = Number.parseInt(songId ?? "", 10)
		return Number.isFinite(parsed) ? parsed : null
	}, [songId])

	const searchItems = useMemo(
		() =>
			songs
				.filter((song: DB.ChuniStaticMusic) => song.chartId === 3 && song.songId && song.title)
				.map((song: DB.ChuniStaticMusic) => ({ id: song.songId as number, title: song.title as string })),
		[songs]
	)

	const filtered = useMemo(() => {
		const query = searchQuery.trim().toLowerCase()

		return songs
			.filter((song: DB.ChuniStaticMusic) => song.chartId === 3 && song.songId && song.title && song.jacketPath)
			.filter((song: DB.ChuniStaticMusic) => (deepLinkedSongId == null ? true : song.songId === deepLinkedSongId))
			.filter((song: DB.ChuniStaticMusic) => !query || song.title?.toLowerCase().includes(query))
			.map((song: DB.ChuniStaticMusic) => ({
				...song,
				songId: song.songId!,
				title: song.title!,
				jacketPath: song.jacketPath!
			}))
	}, [songs, searchQuery, deepLinkedSongId])

	const viewport = useViewportContent({
		grid: { minWidth: 280, minHeight: 100, gap: 12, minCols: 2, maxCols: 4, minRows: 2, maxRows: 8, fallback: 15 },
		table: { rowHeight: 64, headerHeight: 58, minRows: 4, fallback: 10 }
	})

	const pageSize = density === "list" ? viewport.listPageSize : viewport.gridPageSize
	const { page, setPage, totalPages, paged } = usePagination(filtered, pageSize, [searchQuery, deepLinkedSongId])

	const handleToggle = (targetSongId: number) => {
		const isFavorited = favoriteSongIds.some(favorite => favorite.favId === targetSongId)

		if (isFavorited) {
			removeFavorite(targetSongId, {
				onSuccess: () => toast.success("Removed from favorites"),
				onError: () => toast.error("Failed to remove favorite")
			})
			return
		}

		addFavorite(targetSongId, {
			onSuccess: () => toast.success("Added to favorites"),
			onError: () => toast.error("Failed to add favorite")
		})
	}

	const isLoading = isLoadingSongs || isLoadingFavorites

	if (!version) {
		return (
			<Container>
				<Header title="Favorites" />
				<Body>
					<EmptyState
						icon={<GearSixIcon className="h-5 w-5" />}
						title="Game version not configured"
						description="Select your active CHUNITHM version in settings to manage favorites."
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
				<Header title="Favorites" />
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
				title="Favorites"
				searchProps={{
					items: searchItems,
					onSelect: (_, item) => {
						if (!item) return

						navigate(`/chunithm/favorites/${item.id}`)
						setSearchQuery("")
					},
					placeholder: "Search songs...",
					emptyMessage: "No songs found.",
					groupLabel: "Songs",
					recentStorageKey: "recent:chunithm:favorites"
				}}
			/>

			<Body className="gap-3.5">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
					<div className="flex items-center gap-2">
						{deepLinkedSongId != null && (
							<Button variant="tonal" size="sm" onClick={() => navigate("/chunithm/favorites")}>
								Show All Songs
							</Button>
						)}
					</div>
					<DensityToggle density={density} onChange={setDensity} />
				</div>

				<div ref={viewport.containerRef} className="flex min-h-0 flex-1 flex-col">
					{filtered.length === 0 ? (
						<EmptyState
							icon={<HeartIcon className="h-5 w-5" />}
							title="No songs found"
							description="Try another search query or reset the current song filter."
							className="flex-1"
						/>
					) : density === "list" ? (
						<Table className="min-w-[520px]">
							<TableHeader>
								<TableRow>
									<TableHead>Song</TableHead>
									<TableHead className="w-28">ID</TableHead>
									<TableHead className="w-24 text-right">Favorite</TableHead>
								</TableRow>
							</TableHeader>

							<TableBody>
								{paged.map(song => {
									const isFavorited = favoriteSongIds.some(favorite => favorite.favId === song.songId)

									return (
										<TableRow key={song.songId}>
											<TableCell className="max-w-96">
												<div className="flex items-center gap-3">
													<img
														src={`${CDN}/chunithm/jacket/${song.jacketPath}`}
														alt={song.title}
														width={40}
														height={40}
														className="block size-10 shrink-0 rounded-[10px] object-cover"
													/>
													<div
														title={song.title}
														className="font-display text-on-surface min-w-0 truncate text-sm leading-tight font-semibold"
													>
														{song.title}
													</div>
												</div>
											</TableCell>

											<TableCell className="text-on-surface-variant font-mono text-xs tabular-nums">
												{song.songId}
											</TableCell>

											<TableCell className="text-right">
												<Button
													variant={isFavorited ? "tonal" : "ghost"}
													size="icon-sm"
													onClick={() => handleToggle(song.songId)}
													aria-label={isFavorited ? `Remove ${song.title} from favorites` : `Add ${song.title} to favorites`}
													aria-pressed={isFavorited}
													className={isFavorited ? "bg-error-container text-on-error-container hover:bg-error-container/85" : undefined}
												>
													<HeartIcon
														weight={isFavorited ? "fill" : "duotone"}
														className={isFavorited ? "size-[18px]" : "text-on-surface-variant size-[18px]"}
													/>
												</Button>
											</TableCell>
										</TableRow>
									)
								})}
							</TableBody>
						</Table>
					) : viewport.gridStyle ? (
						<div style={viewport.gridStyle} className="grid min-h-0 flex-1 gap-3">
							{paged.map(song => (
								<FavoriteCard
									key={song.songId}
									score={song}
									favoriteSongIds={favoriteSongIds}
									onToggleFavorite={handleToggle}
									density={density}
								/>
							))}
						</div>
					) : (
						<CardGrid className="auto-rows-fr lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-3">
							{paged.map(song => (
								<FavoriteCard
									key={song.songId}
									score={song}
									favoriteSongIds={favoriteSongIds}
									onToggleFavorite={handleToggle}
									density={density}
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
