import { useMemo, useRef, useState } from "react"

import { GameControllerIcon, HashIcon, UserIcon } from "@phosphor-icons/react"

import { ChunithmRatingColors } from "@/app/features/chunithm/components/rating-colors"
import { useInterfacePictures } from "@/app/features/chunithm/hooks/use-interface-pictures"
import { OngekiRatingColors } from "@/app/features/ongeki/components/rating-colors"
import { useOngekiInterfacePictures } from "@/app/features/ongeki/hooks/use-interface-pictures"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import { PageLoader } from "@/app/shared/components/common/page-loader"
import { Avatar, AvatarFallback } from "@/app/shared/components/ui/avatar"
import { Badge } from "@/app/shared/components/ui/badge"
import { Card, CardContent } from "@/app/shared/components/ui/card"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { useProfileVersions } from "@/app/shared/hooks/users"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"
import { ChunithmVersions } from "@/app/shared/utils/chunithm"
import { formatLastPlayedDate } from "@/app/shared/utils/datetime"
import { IdacVersions } from "@/app/shared/utils/idac"
import { MaimaiDxVersions } from "@/app/shared/utils/maimai"
import { OngekiVersions } from "@/app/shared/utils/ongeki"
import {
	type ChunithmProfile,
	type IdacProfileSummary,
	type MaimaiProfile,
	type OngekiProfile,
	convertProfileRating
} from "@/app/shared/utils/profile-rating-utils"

interface ProfileData {
	chunithm: ChunithmProfile[]
	ongeki: OngekiProfile[]
	maimaidx: MaimaiProfile[]
	idac?: IdacProfileSummary[]
}

type InterfacePicture = ReturnType<typeof useInterfacePictures>
type OngekiPicture = ReturnType<typeof useOngekiInterfacePictures>

const GAMES = [
	{
		key: "chunithm",
		name: "Chunithm",
		versions: ChunithmVersions,
		getLogo: (version: number, picture: InterfacePicture) => picture("logos", version),
		getData: (d: ProfileData) => d.chunithm.filter(p => p.version <= 10)
	},
	{
		key: "chunithmnew",
		name: "Chunithm New",
		versions: ChunithmVersions,
		getLogo: (version: number, picture: InterfacePicture) => picture("logos", version),
		getData: (d: ProfileData) => d.chunithm.filter(p => p.version > 10)
	},
	{
		key: "ongeki",
		name: "Ongeki",
		versions: OngekiVersions,
		getLogo: (version: number, _: InterfacePicture, ongeki: OngekiPicture) => ongeki("logos", version),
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
	},
	{
		key: "idac",
		name: "Initial D",
		versions: IdacVersions,
		getLogo: () => null,
		getData: (d: ProfileData) => d.idac ?? []
	}
] as const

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

function ProfileHeader({ user }: { user: { username: string; userId: number; permissions?: number } }) {
	return (
		<Card className="shrink-0 gap-0 overflow-hidden rounded-[28px] py-0">
			<div className="bg-primary-container h-20 sm:h-24" />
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
	const picture = useInterfacePictures()
	const ongekiPicture = useOngekiInterfacePictures()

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
						logo: section.getLogo(profile.version, picture, ongekiPicture),
						profile
					}))
				),
		[sections, selectedGame, picture, ongekiPicture]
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
			<PageLoader />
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
						const mileage = "mileage" in profile && typeof profile.mileage === "number" ? profile.mileage : null
						const grade = "grade" in profile && typeof profile.grade === "number" ? profile.grade : null
						const reincarnationNum =
							"reincarnationNum" in profile && typeof profile.reincarnationNum === "number"
								? profile.reincarnationNum
								: 0
						const hasLevel = level !== null
						const isIdac = gameKey === "idac"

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
										<div className="text-on-surface-variant mb-1 text-[11px] leading-none font-medium">
											{isIdac ? "Mileage" : "Rating"}
										</div>
										<div className="font-display text-xl leading-none font-bold tracking-tight tabular-nums">
											{isIdac ? (
												<span className="text-on-surface">
													{mileage !== null ? `${mileage.toLocaleString()} km` : "-"}
												</span>
											) : rating !== null && rating !== undefined ? (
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
											<div className="text-on-surface-variant mb-1 text-[11px] leading-none font-medium">
												{isIdac ? "Driver" : "Player"}
											</div>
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
										hasLevel || (isIdac && grade !== null) ? "grid-cols-3" : "grid-cols-2"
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

									{isIdac && grade !== null && (
										<div className="min-w-0">
											<div className="text-on-surface-variant text-[10px] leading-none font-semibold tracking-wider uppercase">
												Grade
											</div>
											<div className="text-on-surface mt-1 truncate text-xs leading-tight font-bold tabular-nums">
												Lv. {grade}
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
