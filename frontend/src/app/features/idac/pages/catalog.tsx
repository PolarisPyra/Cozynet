import { useMemo, useRef, useState } from "react"

import {
	BookOpenIcon,
	MedalIcon,
	MusicNoteIcon,
	SparkleIcon,
	TagIcon
} from "@phosphor-icons/react"

import { IdacImage } from "@/app/features/idac/components/idac-image"
import { IdacSearchInput } from "@/app/features/idac/components/idac-search-input"
import {
	useIdacItemCategories,
	useIdacItemsCatalog,
	useIdacMusicCatalog,
	useIdacStoryCatalog,
	useIdacTitlesCatalog
} from "@/app/features/idac/hooks"
import Header from "@/app/shared/components/common/header"
import { PageLoader } from "@/app/shared/components/common/page-loader"
import { Pagination } from "@/app/shared/components/common/pagination"
import { Badge } from "@/components/primitives/badge"
import { SlidingIndicator } from "@/components/primitives/sliding-indicator"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn, IDAC_ITEM_CATEGORIES } from "@/app/shared/utils"

type CatalogTab = "music" | "story" | "titles" | "items"

const PAGE_SIZE = 36

const CATEGORY_LABEL_MAP: Record<string, string> = {
	...Object.fromEntries(IDAC_ITEM_CATEGORIES.map(c => [c.key, c.label])),
	avatar: "Avatar Parts"
}

export default function IdacCatalogPage() {
	const [tab, setTab] = useState<CatalogTab>("music")
	const [searchQuery, setSearchQuery] = useState("")
	const [selectedCategory, setSelectedCategory] = useState<string>("papercup")
	const [page, setPage] = useState(1)
	const tabContainerRef = useRef<HTMLDivElement>(null)

	const { data: musicData, isLoading: musicLoading } = useIdacMusicCatalog()
	const { data: storyData, isLoading: storyLoading } = useIdacStoryCatalog()
	const { data: titlesData, isLoading: titlesLoading } = useIdacTitlesCatalog()
	const { data: categoriesData } = useIdacItemCategories()

	const categories = useMemo(() => {
		const counts = new Map((categoriesData?.categories ?? []).map(c => [c.category, c.count]))
		const ordered: { key: string; label: string; count: number }[] = []

		for (const def of IDAC_ITEM_CATEGORIES) {
			const count = counts.get(def.key) ?? 0
			if (count > 0) {
				ordered.push({ key: def.key, label: def.label, count })
				counts.delete(def.key)
			}
		}
		if ((counts.get("avatar") ?? 0) > 0) {
			ordered.unshift({ key: "avatar", label: "Avatar Parts", count: counts.get("avatar") ?? 0 })
			counts.delete("avatar")
		}
		for (const [key, count] of counts.entries()) {
			ordered.push({ key, label: CATEGORY_LABEL_MAP[key] ?? key, count })
		}
		return ordered
	}, [categoriesData])

	const activeCategory =
		categories.length > 0 && !categories.some(c => c.key === selectedCategory)
			? categories[0].key
			: selectedCategory

	const { data: itemsData, isLoading: itemsLoading } = useIdacItemsCatalog(activeCategory)

	const q = searchQuery.trim().toLowerCase()

	const filteredMusic = useMemo(() => {
		const tracks = musicData?.tracks ?? []
		if (!q) return tracks
		return tracks.filter(
			t => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q) || String(t.musicId).includes(q)
		)
	}, [musicData, q])

	const filteredChapters = useMemo(() => {
		const chapters = storyData?.chapters ?? []
		if (!q) return chapters
		return chapters.filter(ch => ch.name.toLowerCase().includes(q))
	}, [storyData, q])

	const filteredEpisodes = useMemo(() => {
		const episodes = storyData?.episodes ?? []
		if (!q) return episodes
		return episodes.filter(
			ep => ep.name.toLowerCase().includes(q) || ep.number.toLowerCase().includes(q)
		)
	}, [storyData, q])

	const filteredTitles = useMemo(() => {
		const titles = titlesData?.titles ?? []
		if (!q) return titles
		return titles.filter(
			t =>
				t.name.toLowerCase().includes(q) ||
				t.explainText.toLowerCase().includes(q) ||
				String(t.titleId).includes(q)
		)
	}, [titlesData, q])

	const filteredItems = useMemo(() => {
		const items = itemsData?.items ?? []
		if (!q) return items
		return items.filter(
			item =>
				(item.name ?? "").toLowerCase().includes(q) ||
				item.category.toLowerCase().includes(q) ||
				String(item.itemId).includes(q)
		)
	}, [itemsData, q])

	const paginatedListLength =
		tab === "music"
			? filteredMusic.length
			: tab === "titles"
				? filteredTitles.length
				: tab === "items"
					? filteredItems.length
					: 0

	const totalPages = Math.max(1, Math.ceil(paginatedListLength / PAGE_SIZE))
	const safePage = Math.min(page, totalPages)

	const pageMusic = useMemo(
		() => filteredMusic.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
		[filteredMusic, safePage]
	)
	const pageTitles = useMemo(
		() => filteredTitles.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
		[filteredTitles, safePage]
	)
	const pageItems = useMemo(
		() => filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
		[filteredItems, safePage]
	)

	const isLoading =
		(tab === "music" && musicLoading) ||
		(tab === "story" && storyLoading) ||
		(tab === "titles" && titlesLoading) ||
		(tab === "items" && itemsLoading)

	return (
		<Container>
			<Header
				title="Initial D Catalog"
				description="Imported music, story chapters, titles, ranks, and customization assets"
				actions={
					<IdacSearchInput
						value={searchQuery}
						onChange={value => {
							setSearchQuery(value)
							setPage(1)
						}}
						placeholder="Search catalog..."
					/>
				}
			/>

			<Body className="gap-4 overflow-y-auto pb-6">
				<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
					<div
						ref={tabContainerRef}
						className="bg-surface-container-low relative inline-flex w-fit flex-wrap items-center rounded-full p-1"
					>
						<SlidingIndicator containerRef={tabContainerRef} activeKey={tab} />
						{(
							[
								{ key: "music", label: `Music (${musicData?.tracks.length ?? 0})` },
								{ key: "story", label: `Story (${storyData?.chapters.length ?? 0})` },
								{ key: "titles", label: `Titles (${titlesData?.titles.length ?? 0})` },
								{ key: "items", label: "Items & Ranks" }
							] as const
						).map(item => (
							<button
								key={item.key}
								type="button"
								data-active={tab === item.key}
								onClick={() => {
									setTab(item.key)
									setPage(1)
								}}
								className={cn(
									"relative z-10 cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition-colors",
									tab === item.key
										? "text-on-primary"
										: "text-on-surface-variant hover:text-on-surface"
								)}
							>
								{item.label}
							</button>
						))}
					</div>

					{tab !== "story" && (
						<span className="text-on-surface-variant text-xs font-medium tabular-nums">
							{paginatedListLength.toLocaleString()} {paginatedListLength === 1 ? "entry" : "entries"}
						</span>
					)}
				</div>

				{tab === "items" && categories.length > 0 && (
					<div className="flex flex-wrap items-center gap-1.5">
						{categories.map(cat => (
							<button
								key={cat.key}
								type="button"
								onClick={() => {
									setSelectedCategory(cat.key)
									setPage(1)
								}}
								className={cn(
									"cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
									activeCategory === cat.key
										? "bg-secondary-container text-on-secondary-container"
										: "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"
								)}
							>
								{cat.label} <span className="opacity-70">({cat.count})</span>
							</button>
						))}
					</div>
				)}

				{isLoading ? (
					<PageLoader />
				) : tab === "music" ? (
					pageMusic.length === 0 ? (
						<EmptyState
							icon={<MusicNoteIcon weight="duotone" />}
							title="No music tracks found"
							description="Try adjusting your search filter."
						/>
					) : (
						<div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
							{pageMusic.map(track => (
								<div
									key={track.musicId}
									className="bg-surface-container-low flex items-center gap-3.5 rounded-[22px] p-3.5"
								>
									<IdacImage
										folder="music"
										imagePath={track.imagePath}
										alt={track.title}
										className="bg-surface-container size-16 shrink-0 rounded-2xl"
										imgClassName="object-cover"
										fallback={<MusicNoteIcon weight="duotone" className="size-7" />}
									/>
									<div className="min-w-0 flex-1">
										<div className="font-display text-on-surface truncate text-sm font-bold">
											{track.title}
										</div>
										<div className="text-on-surface-variant truncate text-xs">{track.artist}</div>
										<div className="mt-1.5 flex items-center gap-1.5">
											<Badge variant="outline" className="font-mono text-[10px]">
												#{track.musicId}
											</Badge>
										</div>
									</div>
								</div>
							))}
						</div>
					)
				) : tab === "story" ? (
					filteredChapters.length === 0 && filteredEpisodes.length === 0 ? (
						<EmptyState
							icon={<BookOpenIcon weight="duotone" />}
							title="No story content found"
							description="Try a different search query."
						/>
					) : (
						<div className="flex flex-col gap-6">
							{filteredChapters.length > 0 && (
								<section className="flex flex-col gap-3">
									<h3 className="font-display text-on-surface text-base font-bold">
										Chapters ({filteredChapters.length})
									</h3>
									<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
										{filteredChapters.map(ch => (
											<div
												key={ch.chapterId}
												className="bg-surface-container-low flex flex-col gap-2.5 rounded-[24px] p-3.5"
											>
												<IdacImage
													folder="chapter"
													imagePath={ch.imagePath}
													alt={ch.name}
													className="bg-surface-container h-32 w-full rounded-[16px]"
													imgClassName="object-cover"
													fallback={<BookOpenIcon weight="duotone" className="size-9" />}
												/>
												<div className="flex items-center justify-between gap-2 px-1">
													<div className="min-w-0">
														<div className="font-display text-on-surface truncate text-sm font-bold">
															{ch.name}
														</div>
														<div className="text-on-surface-variant font-mono text-[11px]">
															Chapter #{ch.chapterId}
														</div>
													</div>
													{ch.loopCount > 0 && (
														<Badge variant="secondary">Lap {ch.loopCount}</Badge>
													)}
												</div>
											</div>
										))}
									</div>
								</section>
							)}

							{filteredEpisodes.length > 0 && (
								<section className="flex flex-col gap-3">
									<h3 className="font-display text-on-surface text-base font-bold">
										Episodes ({filteredEpisodes.length})
									</h3>
									<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
										{filteredEpisodes.map(ep => (
											<div
												key={ep.episodeId}
												className="bg-surface-container-low flex items-center justify-between gap-3 rounded-2xl px-4 py-3"
											>
												<div className="min-w-0">
													<div className="text-on-surface-variant text-[11px] font-semibold">
														{ep.number || `Episode #${ep.episodeId}`}
													</div>
													<div className="text-on-surface truncate text-sm font-semibold">
														{ep.name}
													</div>
												</div>
												{ep.playStatus > 0 && <Badge variant="secondary">Cleared</Badge>}
											</div>
										))}
									</div>
								</section>
							)}
						</div>
					)
				) : tab === "titles" ? (
					pageTitles.length === 0 ? (
						<EmptyState
							icon={<TagIcon weight="duotone" />}
							title="No titles found"
							description="Try adjusting your search query."
						/>
					) : (
						<div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
							{pageTitles.map(title => (
								<div
									key={title.titleId}
									className="bg-surface-container-low flex flex-col gap-2.5 rounded-[22px] p-4"
								>
									{title.imagePath && (
										<IdacImage
											folder="title"
											imagePath={title.imagePath}
											alt={title.name}
											className="bg-surface-container h-12 w-full rounded-xl p-1.5"
										/>
									)}
									<div className="flex items-start justify-between gap-2">
										<div className="font-display text-on-surface text-sm font-bold">{title.name}</div>
										<Badge variant="outline" className="shrink-0 font-mono text-[10px]">
											#{title.titleId}
										</Badge>
									</div>
									{title.explainText && (
										<p className="text-on-surface-variant text-xs leading-relaxed">
											{title.explainText}
										</p>
									)}
								</div>
							))}
						</div>
					)
				) : pageItems.length === 0 ? (
					<EmptyState
						icon={<SparkleIcon weight="duotone" />}
						title="No items found"
						description="Try selecting another category or clearing your search."
					/>
				) : (
					<div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
						{pageItems.map(item => {
							const folder = activeCategory === "avatar" ? "avatar" : item.category
							return (
								<div
									key={`${item.category}-${item.itemId}`}
									className="bg-surface-container-low flex flex-col items-center gap-2.5 rounded-[22px] p-3.5 text-center"
								>
									<IdacImage
										folder={folder}
										imagePath={item.imagePath}
										alt={item.name ?? `#${item.itemId}`}
										className="bg-surface-container h-20 w-full rounded-2xl p-2"
										fallback={<MedalIcon weight="duotone" className="size-7" />}
									/>
									<div className="min-w-0 w-full">
										<div className="text-on-surface line-clamp-2 text-xs font-semibold">
											{item.name || `#${item.itemId}`}
										</div>
										<div className="mt-1 flex flex-wrap items-center justify-center gap-1">
											<Badge variant="outline" className="font-mono text-[10px]">
												#{item.itemId}
											</Badge>
											{item.minValue !== null && (
												<Badge variant="secondary" className="font-mono text-[10px]">
													{item.minValue.toLocaleString()}+
												</Badge>
											)}
											{item.rarity && (
												<Badge variant="secondary" className="text-[10px]">
													{item.rarity}
												</Badge>
											)}
										</div>
									</div>
								</div>
							)
						})}
					</div>
				)}

				{tab !== "story" && (
					<div className="shrink-0">
						<Pagination page={safePage} totalPages={totalPages} onPageChange={setPage} />
					</div>
				)}
			</Body>
		</Container>
	)
}
