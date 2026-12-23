import { useEffect, useMemo, useRef, useState } from "react"

import { GameControllerIcon, HashIcon, PaletteIcon, UserIcon } from "@phosphor-icons/react"
import { HexColorPicker } from "react-colorful"

import { ChunithmRatingColors } from "@/app/features/chunithm/components/rating-colors"
import { OngekiRatingColors } from "@/app/features/ongeki/components/rating-colors"
import { useAccentColorContext } from "@/app/shared/components/accent-color-provider"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Avatar, AvatarFallback } from "@/app/shared/components/ui/avatar"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Card, CardContent } from "@/app/shared/components/ui/card"
import { Input } from "@/app/shared/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/shared/components/ui/popover"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { useProfileVersions } from "@/app/shared/hooks/users"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"
import { ChunithmVersions } from "@/app/shared/utils/chunithm"
import { formatLastPlayedDate } from "@/app/shared/utils/datetime"
import { MaimaiDxVersions } from "@/app/shared/utils/maimai"
import { OngekiVersions } from "@/app/shared/utils/ongeki"
import {
	type ChunithmProfile,
	type MaimaiProfile,
	type OngekiProfile,
	convertProfileRating
} from "@/app/shared/utils/profile-rating-utils"
import { getChunithmLogo, getOngekiLogo } from "@/app/shared/utils/version-logos"

interface ProfileData {
	chunithm: ChunithmProfile[]
	ongeki: OngekiProfile[]
	maimaidx: MaimaiProfile[]
}

const GAMES = [
	{
		key: "chunithm",
		name: "Chunithm",
		versions: ChunithmVersions,
		getLogo: (version: number) => getChunithmLogo.getLogo(version),
		getData: (d: ProfileData) => d.chunithm.filter(p => p.version <= 10)
	},
	{
		key: "chunithmnew",
		name: "Chunithm New",
		versions: ChunithmVersions,
		getLogo: (version: number) => getChunithmLogo.getLogo(version),
		getData: (d: ProfileData) => d.chunithm.filter(p => p.version > 10)
	},
	{
		key: "ongeki",
		name: "Ongeki",
		versions: OngekiVersions,
		getLogo: (version: number) => getOngekiLogo.getLogo(version),
		getData: (d: ProfileData) => d.ongeki
	},
	{
		key: "maimai",
		name: "maimai",
		versions: MaimaiDxVersions,
		getLogo: () => null,
		getData: (d: ProfileData) => d.maimaidx.filter(p => p.version < 13)
	},
	{
		key: "maimaidx",
		name: "maimai DX",
		versions: MaimaiDxVersions,
		getLogo: () => null,
		getData: (d: ProfileData) => d.maimaidx.filter(p => p.version >= 13)
	}
] as const

const isValidHex = (v: string) => /^#[0-9A-Fa-f]{6}$/.test(v)
const getVersionName = (versions: Record<number, string>, version: number) => versions[version] ?? `Version ${version}`

function formatPlayerName(name: string | null | undefined): string | null {
	if (!name) return null
	const normalized = name
		.replace(/\u3000/g, " ")
		.replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
		.trim()
	return normalized || null
}

function formatLastPlayed(raw: string | null | undefined): string | null {
	return formatLastPlayedDate(raw)
}

function VersionLogo({ src, alt }: { src: string; alt: string }) {
	const [failed, setFailed] = useState(false)
	if (failed) return null

	return (
		<img
			src={src}
			alt={alt}
			loading="lazy"
			onError={() => setFailed(true)}
			className="h-8 max-w-[6.75rem] shrink-0 object-contain object-right"
		/>
	)
}

function ColorPicker({ color, onChange }: { color: string; onChange: (c: string) => void }) {
	const [draft, setDraft] = useState(color)

	useEffect(() => {
		setDraft(color)
	}, [color])

	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button
					size="sm"
					variant="ghost"
					className="absolute top-3 right-3 h-8 gap-1.5 rounded-full bg-black/30 px-3 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black/45 hover:text-white"
					aria-label="Customize banner color"
				>
					<PaletteIcon className="size-4" />
					<span className="hidden sm:inline">Banner</span>
				</Button>
			</PopoverTrigger>
			<PopoverContent className="w-auto p-4" align="end">
				<div className="space-y-3">
					<HexColorPicker color={color} onChange={onChange} />
					<div className="flex items-center gap-2">
						<Input
							type="text"
							value={draft}
							onChange={e => {
								const next = e.target.value
								setDraft(next)
								if (isValidHex(next)) onChange(next)
							}}
							aria-label="Hex color code"
							className="h-9 w-28 font-mono text-xs"
						/>
						<div className="h-9 w-9 shrink-0 rounded-full" style={{ backgroundColor: color }} />
					</div>
				</div>
			</PopoverContent>
		</Popover>
	)
}

function ProfileHeader({ user }: { user: { username: string; userId: number; permissions?: number } }) {
	const { accentColor, setAccentColor } = useAccentColorContext()
	const [color, setColor] = useState(accentColor)

	useEffect(() => {
		setColor(accentColor)
	}, [accentColor])

	const handleColorChange = (newColor: string) => {
		setColor(newColor)
		setAccentColor(newColor)
	}

	return (
		<Card className="shrink-0 gap-0 overflow-hidden rounded-[28px] py-0">
			<div className="relative h-20 sm:h-24" style={{ backgroundColor: color }}>
				<ColorPicker color={color} onChange={handleColorChange} />
			</div>
			<CardContent className="px-5 pt-0 pb-4">
				<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
					<div className="flex items-end gap-3.5">
						<Avatar className="bg-surface-container-low -mt-9 h-16 w-16 shrink-0 rounded-[20px] p-1 sm:-mt-10 sm:h-20 sm:w-20 [&>span]:rounded-[16px]">
							<AvatarFallback className="bg-primary-container text-on-primary-container rounded-[16px]">
								<UserIcon className="h-7 w-7 sm:h-8 sm:w-8" />
							</AvatarFallback>
						</Avatar>
						<div className="min-w-0 pb-0.5">
							<h2 className="m3-headline-small text-on-surface truncate">{user.username}</h2>
						</div>
					</div>
					<div className="flex items-center gap-2">
						<Badge variant="secondary" className="gap-1 px-3 py-1 font-mono text-xs tabular-nums">
							<HashIcon className="size-3.5" />
							{user.userId}
						</Badge>
						{user.permissions !== undefined && (
							<Badge variant={user.permissions === 2 ? "default" : "tertiary"} className="px-3 py-1 text-xs">
								{user.permissions === 2 ? "Admin" : "Member"}
							</Badge>
						)}
					</div>
				</div>
			</CardContent>
		</Card>
	)
}

function GameProfiles() {
	const { data, isLoading } = useProfileVersions() as { data: ProfileData | undefined; isLoading: boolean }
	const [selectedGame, setSelectedGame] = useState<string>("all")

	const sections = useMemo(
		() => (data ? GAMES.map(game => ({ ...game, profiles: game.getData(data) })).filter(s => s.profiles.length > 0) : []),
		[data]
	)

	const totalCount = useMemo(() => sections.reduce((sum, section) => sum + section.profiles.length, 0), [sections])

	const entries = useMemo(
		() =>
			sections
				.filter(section => selectedGame === "all" || section.key === selectedGame)
				.flatMap(section =>
					section.profiles.map(profile => ({
						gameKey: section.key,
						gameName: section.name,
						versions: section.versions,
						logo: section.getLogo(profile.version),
						profile
					}))
				),
		[sections, selectedGame]
	)

	const { containerRef, pageSize, gridStyle } = useViewportGrid({
		minWidth: 320,
		minHeight: 184,
		gap: 14,
		minCols: 1,
		maxCols: 4,
		minRows: 2,
		maxRows: 5,
		fallback: 12
	})

	const { page, setPage, totalPages, paged } = usePagination(entries, pageSize, [selectedGame])
	const gameFilterRef = useRef<HTMLDivElement>(null)

	if (isLoading) {
		return (
			<div className="flex flex-1 items-center justify-center">
				<Spinner size={32} />
			</div>
		)
	}
	if (!data) return null

	if (!sections.length) {
		return (
			<EmptyState
				icon={<GameControllerIcon className="h-5 w-5" />}
				title="No game profiles found"
				description="Play a supported game on a connected cabinet to populate your ratings here."
				className="flex-1"
			/>
		)
	}

	return (
		<section className="flex min-h-0 flex-1 flex-col gap-3.5">
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
				<div
					ref={gameFilterRef}
					role="tablist"
					aria-label="Filter game profiles"
					className="bg-surface-container-low relative inline-flex flex-wrap items-center gap-1 rounded-full p-1"
				>
					<SlidingIndicator containerRef={gameFilterRef} activeKey={`${selectedGame}-${sections.length}`} />
					<button
						type="button"
						role="tab"
						aria-selected={selectedGame === "all"}
						onClick={() => setSelectedGame("all")}
						className={cn(
							"relative z-10 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors duration-200 outline-none select-none",
							selectedGame === "all"
								? "text-on-primary"
								: "text-on-surface-variant hover:bg-surface-container-high/65 hover:text-on-surface"
						)}
					>
						<span>All Titles</span>
						<span className="opacity-75 tabular-nums">{totalCount}</span>
					</button>
					{sections.map(section => {
						const active = selectedGame === section.key
						return (
							<button
								key={section.key}
								type="button"
								role="tab"
								aria-selected={active}
								onClick={() => setSelectedGame(section.key)}
								className={cn(
									"relative z-10 inline-flex h-8 cursor-pointer items-center rounded-full px-3.5 text-xs font-semibold transition-colors duration-200 outline-none select-none",
									active
										? "text-on-primary"
										: "text-on-surface-variant hover:bg-surface-container-high/65 hover:text-on-surface"
								)}
							>
								<span>{section.name}</span>
							</button>
						)
					})}
				</div>
			</div>

			<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
				<div
					style={gridStyle}
					className={cn("grid min-h-0 flex-1 gap-3.5", !gridStyle && "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3")}
				>
					{paged.map(({ gameKey, gameName, versions, logo, profile }) => {
						const { rating, decimals } = convertProfileRating(gameKey, profile, profile.version)
						const versionName = getVersionName(versions, profile.version)
						const displayName = formatPlayerName(profile.userName)
						const lastPlayed = formatLastPlayed(profile.lastPlayDate)
						const playCount = typeof profile.playCount === "number" ? profile.playCount : null
						const level = "level" in profile && typeof profile.level === "number" ? profile.level : null
						const reincarnationNum =
							"reincarnationNum" in profile && typeof profile.reincarnationNum === "number"
								? profile.reincarnationNum
								: 0
						const hasLevel = level !== null

						return (
							<article
								key={`${gameKey}-${profile.version}`}
								className="bg-surface-container-low flex h-full min-h-0 flex-col justify-between gap-3 rounded-[24px] p-4"
							>
								{/* Band 1: Version title + Game subtitle + Version logo */}
								<div className="flex items-start justify-between gap-3">
									<div className="min-w-0 flex-1 space-y-0.5">
										<h3
											title={versionName}
											className="font-display text-on-surface truncate text-base leading-tight font-bold tracking-tight"
										>
											{versionName}
										</h3>
										{versionName !== gameName && (
											<p className="text-on-surface-variant truncate text-xs leading-tight font-medium">{gameName}</p>
										)}
									</div>
									{logo && <VersionLogo src={logo} alt={versionName} />}
								</div>

								{/* Band 2: Hero rating + Player name on shared baseline */}
								<div className="flex items-end justify-between gap-3">
									<div className="min-w-0">
										<div className="text-on-surface-variant mb-1 text-[11px] leading-none font-medium">Rating</div>
										<div className="font-display text-xl leading-none font-bold tracking-tight tabular-nums">
											{rating !== null && rating !== undefined ? (
												gameKey === "chunithm" || gameKey === "chunithmnew" ? (
													<ChunithmRatingColors rating={rating} version={profile.version} />
												) : gameKey === "ongeki" ? (
													<OngekiRatingColors rating={rating} version={profile.version} decimals={decimals} />
												) : (
													<span className="text-on-surface">
														{decimals > 0 ? rating.toFixed(decimals) : rating.toLocaleString()}
													</span>
												)
											) : (
												<span className="text-on-surface-variant">-</span>
											)}
										</div>
									</div>

									{displayName && (
										<div className="min-w-0 text-right">
											<div className="text-on-surface-variant mb-1 text-[11px] leading-none font-medium">Player</div>
											<p
												title={profile.userName ?? undefined}
												className="text-on-surface truncate text-sm leading-tight font-semibold"
											>
												{displayName}
											</p>
										</div>
									)}
								</div>

								{/* Band 3: Tonal stats strip */}
								<div
									className={cn(
										"bg-surface-container grid gap-2 rounded-[14px] px-3 py-2.5",
										hasLevel ? "grid-cols-3" : "grid-cols-2"
									)}
								>
									<div className="min-w-0">
										<div className="text-on-surface-variant text-[10px] leading-none font-semibold tracking-wider uppercase">
											Plays
										</div>
										<div className="text-on-surface mt-1 truncate text-xs leading-tight font-bold tabular-nums">
											{playCount !== null ? playCount.toLocaleString() : "-"}
										</div>
									</div>

									{hasLevel && (
										<div className="min-w-0">
											<div className="text-on-surface-variant text-[10px] leading-none font-semibold tracking-wider uppercase">
												Level
											</div>
											<div className="text-on-surface mt-1 flex items-baseline gap-1 truncate text-xs leading-tight font-bold tabular-nums">
												<span>{level}</span>
												{reincarnationNum > 0 && (
													<span className="text-primary text-[11px] font-bold">+{reincarnationNum}</span>
												)}
											</div>
										</div>
									)}

									<div className="min-w-0 text-right">
										<div className="text-on-surface-variant text-[10px] leading-none font-semibold tracking-wider uppercase">
											Last Played
										</div>
										<div className="text-on-surface mt-1 truncate text-xs leading-tight font-bold tabular-nums">
											{lastPlayed ?? "-"}
										</div>
									</div>
								</div>
							</article>
						)
					})}
				</div>
			</div>

			<div className="shrink-0">
				<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
			</div>
		</section>
	)
}

export default function Profile() {
	const { user } = useAuth()
	if (!user) return null

	return (
		<Container>
			<Header title="Profile" />
			<Body className="gap-4">
				<ProfileHeader user={user} />
				<GameProfiles />
			</Body>
		</Container>
	)
}
