import {
	BookOpenIcon,
	CarProfileIcon,
	CrownIcon,
	FlagCheckeredIcon,
	GaugeIcon,
	MedalIcon,
	MusicNoteIcon,
	SparkleIcon,
	TicketIcon,
	TrophyIcon,
	UsersThreeIcon
} from "@phosphor-icons/react"
import { Link } from "react-router-dom"

import { IdacImage } from "@/app/features/idac/components/idac-image"
import { useIdacProfile } from "@/app/features/idac/hooks"
import Header from "@/app/shared/components/common/header"
import { PageLoader } from "@/app/shared/components/common/page-loader"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { IdacVersions } from "@/app/shared/utils"

function formatDate(iso: string | null | undefined): string {
	if (!iso) return "-"
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return "-"
	return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
}

export default function IdacProfilePage() {
	const { data, isLoading } = useIdacProfile()

	if (isLoading) {
		return (
			<Container>
				<Header title="Initial D Profile" />
				<Body>
					<PageLoader />
				</Body>
			</Container>
		)
	}

	if (!data || !data.hasProfile || !data.profile) {
		return (
			<Container>
				<Header title="Initial D Profile" />
				<Body className="justify-center">
					<EmptyState
						icon={<CarProfileIcon weight="duotone" />}
						title="No Initial D profile yet"
						description="Play a session of Initial D THE ARCADE on a connected cabinet to create your driver license. Meanwhile, you can explore the imported car roster, courses, and catalog."
						action={
							<div className="flex flex-wrap items-center justify-center gap-2.5">
								<Button asChild>
									<Link to="/idac/garage">Browse Cars</Link>
								</Button>
								<Button variant="tonal" asChild>
									<Link to="/idac/catalog">Explore Catalog</Link>
								</Button>
							</div>
						}
					/>
				</Body>
			</Container>
		)
	}

	const { profile, stats, activeCar, equipped, rank, tickets, storyProgress, partners, team, userVersion } = data
	const versionLabel = IdacVersions[userVersion] ?? `Version ${userVersion}`

	const modeRanks = rank
		? [
				{ label: "Story", category: "story_rank", entry: rank.story },
				{ label: "Time Trial", category: "time_trial_rank", entry: rank.timeTrial },
				{ label: "Online Battle", category: "online_battle_rank", entry: rank.onlineBattle },
				{ label: "In-Store Battle", category: "store_battle_rank", entry: rank.storeBattle },
				{ label: "Theory", category: "theory_rank", entry: rank.theory }
			]
		: []

	return (
		<Container>
			<Header
				title="Initial D Profile"
				description={versionLabel}
				actions={
					<div className="flex items-center gap-2">
						<Button variant="tonal" size="sm" asChild>
							<Link to="/idac/userbox">Customize</Link>
						</Button>
						<Button variant="outline" size="sm" asChild>
							<Link to="/idac/garage">Garage</Link>
						</Button>
					</div>
				}
			/>

			<Body className="gap-5 overflow-y-auto pb-8">
				{/* Hero Driver & Active Car Card */}
				<section className="bg-surface-container-low relative overflow-hidden rounded-[28px] p-5 sm:p-6">
					<div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center">
						<div className="flex min-w-0 flex-col gap-4">
							<div className="flex flex-wrap items-center gap-3">
								{rank?.grade.item && (
									<IdacImage
										folder="grade"
										imagePath={rank.grade.item.imagePath}
										alt={rank.grade.item.name ?? `Grade ${rank.grade.value}`}
										className="bg-surface-container flex size-14 shrink-0 items-center justify-center rounded-2xl p-1.5"
										fallback={<MedalIcon weight="duotone" className="size-7" />}
									/>
								)}
								<div className="min-w-0 flex-1">
									<div className="flex flex-wrap items-center gap-2">
										<h2 className="font-display text-on-surface truncate text-2xl font-bold tracking-tight sm:text-3xl">
											{profile.username || "Driver"}
										</h2>
										<Badge variant="secondary">{versionLabel}</Badge>
									</div>
									<div className="mt-1 flex flex-wrap items-center gap-2">
										{equipped.title ? (
											<div className="bg-surface-container inline-flex items-center gap-2 rounded-full px-3 py-1">
												{equipped.title.imagePath && (
													<IdacImage
														folder="title"
														imagePath={equipped.title.imagePath}
														alt={equipped.title.name}
														className="h-5 w-16 shrink-0 bg-transparent"
													/>
												)}
												<span className="text-on-surface text-xs font-semibold">
													{equipped.title.name}
												</span>
											</div>
										) : (
											<span className="text-on-surface-variant text-xs">No title equipped</span>
										)}
										{rank?.grade.item?.name && (
											<Badge variant="outline">{rank.grade.item.name}</Badge>
										)}
									</div>
								</div>
							</div>

							<div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
								<div className="bg-surface-container rounded-[20px] p-3.5">
									<div className="text-on-surface-variant text-[11px] font-semibold uppercase">Plays</div>
									<div className="font-display text-on-surface mt-1 text-xl font-bold tabular-nums">
										{profile.total_play.toLocaleString()}
									</div>
								</div>
								<div className="bg-surface-container rounded-[20px] p-3.5">
									<div className="text-on-surface-variant text-[11px] font-semibold uppercase">Mileage</div>
									<div className="font-display text-on-surface mt-1 text-xl font-bold tabular-nums">
										{profile.mileage.toLocaleString()} km
									</div>
								</div>
								<div className="bg-surface-container rounded-[20px] p-3.5">
									<div className="text-on-surface-variant text-[11px] font-semibold uppercase">Garage</div>
									<div className="font-display text-on-surface mt-1 text-xl font-bold tabular-nums">
										{stats.carCount} {stats.carCount === 1 ? "car" : "cars"}
									</div>
								</div>
								<div className="bg-surface-container rounded-[20px] p-3.5">
									<div className="text-on-surface-variant text-[11px] font-semibold uppercase">Time Trials</div>
									<div className="font-display text-on-surface mt-1 text-xl font-bold tabular-nums">
										{stats.timeTrialCount}
									</div>
								</div>
							</div>

							<div className="flex flex-wrap items-center gap-2 text-xs">
								<Badge variant="secondary" className="tabular-nums">
									Cash: {profile.cash.toLocaleString()}
								</Badge>
								<Badge variant="secondary" className="tabular-nums">
									Dress-Up Pt: {profile.dressup_point.toLocaleString()}
								</Badge>
								<Badge variant="secondary" className="tabular-nums">
									Avatar Pt: {profile.avatar_point.toLocaleString()}
								</Badge>
								<Badge variant="outline">Last played: {formatDate(profile.last_play_date)}</Badge>
							</div>
						</div>

						{/* Active Car Spotlight */}
						<div className="bg-surface-container flex flex-col gap-3 rounded-[24px] p-4">
							<div className="flex items-center justify-between gap-2">
								<span className="text-on-surface-variant text-xs font-bold tracking-wider uppercase">
									Active Car
								</span>
								{activeCar && (
									<Badge variant="secondary" className="tabular-nums">
										Spec {activeCar.tune_level}
									</Badge>
								)}
							</div>
							{activeCar ? (
								<>
									<IdacImage
										folder="car"
										imagePath={activeCar.imagePath}
										alt={activeCar.carName ?? "Active Car"}
										className="bg-surface-container-low h-40 w-full rounded-[18px] p-3"
										fallback={<CarProfileIcon weight="duotone" className="size-12" />}
									/>
									<div className="flex items-end justify-between gap-3">
										<div className="min-w-0">
											<div className="text-on-surface-variant text-xs font-semibold">
												{activeCar.makerName ?? "Manufacturer"}
											</div>
											<div className="font-display text-on-surface truncate text-base font-bold">
												{activeCar.carName ?? `Car #${activeCar.car_id}`}
											</div>
											{activeCar.colorName && (
												<div className="text-on-surface-variant truncate text-xs">
													{activeCar.colorName}
												</div>
											)}
										</div>
										<div className="text-right text-xs tabular-nums">
											<div className="text-on-surface font-semibold">
												{activeCar.car_mileage.toLocaleString()} km
											</div>
											<div className="text-on-surface-variant">{activeCar.use_count} runs</div>
										</div>
									</div>
								</>
							) : (
								<div className="text-on-surface-variant flex h-40 items-center justify-center text-sm">
									No car selected
								</div>
							)}
						</div>
					</div>
				</section>

				{/* Mode Ranks & Pride Group */}
				{rank && (
					<section className="bg-surface-container-low flex flex-col gap-3 rounded-[28px] p-5">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex items-center gap-2">
								<TrophyIcon weight="duotone" className="text-primary size-5" />
								<h3 className="font-display text-on-surface text-base font-bold">Mode Ranks</h3>
							</div>
							{rank.pride.item && (
								<div className="bg-surface-container inline-flex items-center gap-2 rounded-full px-3 py-1.5">
									<IdacImage
										folder="pride_group"
										imagePath={rank.pride.item.imagePath}
										alt={rank.pride.item.name ?? "Pride Group"}
										className="size-5 shrink-0 bg-transparent"
										fallback={<CrownIcon weight="duotone" className="size-4" />}
									/>
									<span className="text-on-surface text-xs font-semibold">
										{rank.pride.item.name ?? `Pride #${rank.pride.groupId}`}
									</span>
									<span className="text-on-surface-variant font-mono text-xs tabular-nums">
										{rank.pride.point.toLocaleString()} pt
									</span>
								</div>
							)}
						</div>

						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
							{modeRanks.map(({ label, category, entry }) => (
								<div
									key={category}
									className="bg-surface-container flex items-center gap-3 rounded-[20px] p-3.5"
								>
									<IdacImage
										folder={category}
										imagePath={entry.item?.imagePath}
										alt={entry.item?.name ?? `${label} Rank ${entry.value}`}
										className="bg-surface-container-high size-12 shrink-0 rounded-2xl p-1.5"
										fallback={<FlagCheckeredIcon weight="duotone" className="size-5" />}
									/>
									<div className="min-w-0 flex-1">
										<div className="text-on-surface-variant text-[11px] font-semibold uppercase">
											{label}
										</div>
										<div className="text-on-surface truncate text-sm font-bold">
											{entry.item?.name ?? `Rank ${entry.value}`}
										</div>
										<div className="text-on-surface-variant text-xs tabular-nums">
											EXP {entry.exp.toLocaleString()}
										</div>
									</div>
								</div>
							))}
						</div>
					</section>
				)}

				{/* Equipped Loadout + Team */}
				<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
					{/* Equipped Cosmetics */}
					<section className="bg-surface-container-low flex flex-col gap-3 rounded-[28px] p-5">
						<div className="flex items-center justify-between gap-2">
							<div className="flex items-center gap-2">
								<SparkleIcon weight="duotone" className="text-primary size-5" />
								<h3 className="font-display text-on-surface text-base font-bold">Equipped Loadout</h3>
							</div>
							<Button variant="ghost" size="sm" asChild>
								<Link to="/idac/userbox">Edit in Userbox</Link>
							</Button>
						</div>

						<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
							{[
								{ label: "Paper Cup", folder: "papercup", item: equipped.papercup },
								{ label: "Tachometer", folder: "tachometer", item: equipped.tachometer },
								{ label: "Aura", folder: "aura", item: equipped.aura },
								{ label: "Aura Color", folder: "aura_color", item: equipped.auraColor },
								{ label: "Menu BG", folder: "start_menu_bg", item: equipped.startMenuBg },
								{ label: "Keyholder", folder: "keyholder", item: equipped.keyholder }
							].map(slot => (
								<div
									key={slot.label}
									className="bg-surface-container flex flex-col items-center gap-2 rounded-[20px] p-3 text-center"
								>
									<IdacImage
										folder={slot.folder}
										imagePath={slot.item?.imagePath}
										alt={slot.item?.name ?? slot.label}
										className="bg-surface-container-low h-14 w-full rounded-xl p-1.5"
										fallback={<GaugeIcon weight="duotone" className="size-6" />}
									/>
									<div className="min-w-0 w-full">
										<div className="text-on-surface-variant text-[10px] font-semibold uppercase">
											{slot.label}
										</div>
										<div className="text-on-surface truncate text-xs font-semibold">
											{slot.item?.name ?? (slot.item ? `#${slot.item.itemId}` : "None")}
										</div>
									</div>
								</div>
							))}
						</div>

						{equipped.bgm && (
							<div className="bg-surface-container flex items-center gap-3 rounded-[20px] p-3">
								<IdacImage
									folder="music"
									imagePath={equipped.bgm.imagePath}
									alt={equipped.bgm.title}
									className="bg-surface-container-low size-12 shrink-0 rounded-xl"
									imgClassName="object-cover"
									fallback={<MusicNoteIcon weight="duotone" className="size-5" />}
								/>
								<div className="min-w-0 flex-1">
									<div className="text-on-surface-variant text-[10px] font-semibold uppercase">
										Equipped BGM
									</div>
									<div className="text-on-surface truncate text-sm font-bold">{equipped.bgm.title}</div>
									<div className="text-on-surface-variant truncate text-xs">{equipped.bgm.artist}</div>
								</div>
							</div>
						)}
					</section>

					{/* Team & Social */}
					<section className="bg-surface-container-low flex flex-col gap-3 rounded-[28px] p-5">
						<div className="flex items-center gap-2">
							<UsersThreeIcon weight="duotone" className="text-primary size-5" />
							<h3 className="font-display text-on-surface text-base font-bold">Team</h3>
						</div>

						{team ? (
							<div className="flex flex-col gap-3">
								<div className="bg-surface-container flex items-center gap-3.5 rounded-[20px] p-4">
									<IdacImage
										folder="team_sticker"
										imagePath={team.stickerImage}
										alt={team.stickerName ?? team.name}
										className="bg-surface-container-low size-14 shrink-0 rounded-2xl p-1.5"
										fallback={<UsersThreeIcon weight="duotone" className="size-7" />}
									/>
									<div className="min-w-0 flex-1">
										<div className="font-display text-on-surface truncate text-lg font-bold">
											{team.name}
										</div>
										<div className="mt-1 flex flex-wrap items-center gap-2">
											<Badge variant="secondary" className="tabular-nums">
												{team.team_point.toLocaleString()} Team Pt
											</Badge>
											{team.leagueName && <Badge variant="outline">{team.leagueName}</Badge>}
										</div>
									</div>
									{team.leagueImage && (
										<IdacImage
											folder="league_rank"
											imagePath={team.leagueImage}
											alt={team.leagueName ?? "League"}
											className="size-12 shrink-0 bg-transparent"
										/>
									)}
								</div>

								<div className="bg-surface-container flex flex-col divide-y divide-outline-variant/20 rounded-[20px] px-4 py-2">
									{team.members.map(member => (
										<div
											key={member.userId}
											className="flex items-center justify-between gap-3 py-2.5 text-sm"
										>
											<div className="flex min-w-0 items-center gap-2">
												<span className="text-on-surface truncate font-semibold">
													{member.username || `Driver #${member.userId}`}
												</span>
												{member.role > 0 && <Badge variant="secondary">Leader</Badge>}
											</div>
											<div className="text-on-surface-variant shrink-0 text-xs tabular-nums">
												{member.point.toLocaleString()} pt · {member.team_mileage.toLocaleString()} km
											</div>
										</div>
									))}
								</div>
							</div>
						) : (
							<div className="bg-surface-container text-on-surface-variant flex flex-1 flex-col items-center justify-center rounded-[20px] p-8 text-center text-sm">
								<UsersThreeIcon weight="duotone" className="mb-2 size-8 opacity-60" />
								Not currently in a team.
							</div>
						)}
					</section>
				</div>

				{/* Story Progress, Partners, and Tickets */}
				{(storyProgress.length > 0 || partners.length > 0 || tickets.length > 0) && (
					<div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
						{storyProgress.length > 0 && (
							<section className="bg-surface-container-low flex flex-col gap-3 rounded-[28px] p-5">
								<div className="flex items-center gap-2">
									<BookOpenIcon weight="duotone" className="text-primary size-5" />
									<h3 className="font-display text-on-surface text-base font-bold">Story Progress</h3>
								</div>
								<div className="flex flex-col gap-2.5">
									{storyProgress.map(ch => (
										<div
											key={ch.chapter}
											className="bg-surface-container flex items-center gap-3 rounded-[18px] p-3"
										>
											<IdacImage
												folder="chapter"
												imagePath={ch.imagePath}
												alt={ch.name ?? `Chapter ${ch.chapter}`}
												className="bg-surface-container-low h-11 w-20 shrink-0 rounded-xl"
												imgClassName="object-cover"
												fallback={<BookOpenIcon weight="duotone" className="size-5" />}
											/>
											<div className="min-w-0 flex-1">
												<div className="text-on-surface truncate text-sm font-semibold">
													{ch.name ?? `Chapter ${ch.chapter}`}
												</div>
												<div className="text-on-surface-variant text-xs tabular-nums">
													Lap {ch.loop_count}
												</div>
											</div>
										</div>
									))}
								</div>
							</section>
						)}

						{partners.length > 0 && (
							<section className="bg-surface-container-low flex flex-col gap-3 rounded-[28px] p-5">
								<div className="flex items-center gap-2">
									<CrownIcon weight="duotone" className="text-primary size-5" />
									<h3 className="font-display text-on-surface text-base font-bold">Theory Partners</h3>
								</div>
								<div className="flex flex-col gap-2.5">
									{partners.map(p => (
										<div
											key={p.partner_id}
											className="bg-surface-container flex items-center gap-3 rounded-[18px] p-3"
										>
											<IdacImage
												folder="partner"
												imagePath={p.partnerImage}
												alt={p.partnerName ?? `Partner ${p.partner_id}`}
												className="bg-surface-container-low size-11 shrink-0 rounded-xl p-1"
												fallback={<CrownIcon weight="duotone" className="size-5" />}
											/>
											<div className="min-w-0 flex-1">
												<div className="text-on-surface truncate text-sm font-semibold">
													{p.partnerName ?? `Partner #${p.partner_id}`}
												</div>
												<div className="text-on-surface-variant text-xs">
													{p.fellowshipName ?? `Lv. ${p.fellowship_lv ?? 0}`}
												</div>
											</div>
										</div>
									))}
								</div>
							</section>
						)}

						{tickets.length > 0 && (
							<section className="bg-surface-container-low flex flex-col gap-3 rounded-[28px] p-5">
								<div className="flex items-center gap-2">
									<TicketIcon weight="duotone" className="text-primary size-5" />
									<h3 className="font-display text-on-surface text-base font-bold">Tickets</h3>
								</div>
								<div className="flex flex-col gap-2.5">
									{tickets.map(ticket => (
										<div
											key={ticket.ticket_id}
											className="bg-surface-container flex items-center justify-between gap-3 rounded-[18px] p-3"
										>
											<div className="flex min-w-0 items-center gap-3">
												<IdacImage
													folder="reward_category"
													imagePath={ticket.imagePath}
													alt={ticket.name ?? `Ticket #${ticket.ticket_id}`}
													className="bg-surface-container-low size-10 shrink-0 rounded-xl p-1"
													fallback={<TicketIcon weight="duotone" className="size-5" />}
												/>
												<span className="text-on-surface truncate text-sm font-semibold">
													{ticket.name ?? `Ticket #${ticket.ticket_id}`}
												</span>
											</div>
											<Badge variant="secondary" className="tabular-nums">
												×{ticket.ticket_cnt}
											</Badge>
										</div>
									))}
								</div>
							</section>
						)}
					</div>
				)}
			</Body>
		</Container>
	)
}
