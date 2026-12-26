import React, { useCallback, useEffect, useMemo, useState } from "react"

import {
	BellIcon,
	BooksIcon,
	CarProfileIcon,
	CaretRightIcon,
	ClockCounterClockwiseIcon,
	CreditCardIcon,
	DesktopTowerIcon,
	FileCodeIcon,
	GameControllerIcon,
	GearSixIcon,
	GlobeIcon,
	GridFourIcon,
	HeartIcon,
	KeyIcon,
	ListNumbersIcon,
	MusicNotesIcon,
	NotebookIcon,
	PaletteIcon,
	PuzzlePieceIcon,
	SlidersHorizontalIcon,
	SwordIcon,
	TimerIcon,
	TrophyIcon,
	UserIcon,
	UsersThreeIcon,
	XIcon,
	type Icon as MaterialIcon
} from "@/components/icons"
import { Link, useLocation } from "react-router-dom"

import { useIsAdmin, useUserCapabilities } from "@/app/features/admin/hooks"
import type { DianaCapability } from "@/app/shared/utils/rbac"
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSub,
	SidebarMenuSubButton,
	SidebarMenuSubItem,
	SidebarSeparator,
	useSidebar
} from "@/components/composed/sidebar"
import { Button } from "@/components/primitives/button"
import { M3CloverShape } from "@/components/primitives/m3-shapes"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { cn } from "@/app/shared/utils"
import { preloadRoute } from "@/app/shared/utils/route-loaders"

import { NavUser } from "./nav-user"

interface NavLeaf {
	name: string
	href: string
	icon: MaterialIcon
	matchPrefix?: string
}

interface GameGroup {
	id: string
	name: string
	prefix: string
	items: NavLeaf[]
}

const OVERVIEW_ITEMS: NavLeaf[] = [
	{ name: "Announcements", href: "/home", icon: BellIcon },
	{ name: "Profile", href: "/profile", icon: UserIcon }
]

const GAME_GROUPS: GameGroup[] = [
	{
		id: "chunithm",
		name: "Chunithm",
		prefix: "/chunithm",
		items: [
			{ name: "Scores", href: "/chunithm/scores", icon: NotebookIcon },
			{ name: "Rating Frame", href: "/chunithm/rating", icon: ListNumbersIcon },
			{ name: "All Songs", href: "/chunithm/allsongs", icon: MusicNotesIcon },
			{ name: "Favorites", href: "/chunithm/favorites", icon: HeartIcon, matchPrefix: "/chunithm/favorites" },
			{ name: "Rivals", href: "/chunithm/rivals", icon: SwordIcon },
			{
				name: "Leaderboard",
				href: "/chunithm/leaderboard",
				icon: TrophyIcon,
				matchPrefix: "/chunithm/song-leaderboard"
			},
			{ name: "Userbox", href: "/chunithm/userbox", icon: PaletteIcon },
			{ name: "Profile", href: "/chunithm/profile", icon: UserIcon },
			{ name: "Settings", href: "/chunithm/settings", icon: GearSixIcon }
		]
	},
	{
		id: "ongeki",
		name: "Ongeki",
		prefix: "/ongeki",
		items: [
			{ name: "Scores", href: "/ongeki/scores", icon: NotebookIcon },
			{ name: "Rating Frame", href: "/ongeki/rating", icon: ListNumbersIcon },
			{ name: "All Songs", href: "/ongeki/allsongs", icon: MusicNotesIcon },
			{ name: "Deck Builder", href: "/ongeki/cards", icon: GridFourIcon },
			{ name: "Rivals", href: "/ongeki/rivals", icon: SwordIcon },
			{
				name: "Leaderboard",
				href: "/ongeki/leaderboard",
				icon: TrophyIcon,
				matchPrefix: "/ongeki/song-leaderboard"
			},
			{ name: "Userbox", href: "/ongeki/userbox", icon: PaletteIcon },
			{ name: "Profile", href: "/ongeki/profile", icon: UserIcon },
			{ name: "Settings", href: "/ongeki/settings", icon: GearSixIcon }
		]
	},
	{
		id: "idac",
		name: "Initial D",
		prefix: "/idac",
		items: [
			{ name: "Profile", href: "/idac/profile", icon: UserIcon },
			{ name: "Garage & Cars", href: "/idac/garage", icon: CarProfileIcon },
			{ name: "Time Trials", href: "/idac/timetrials", icon: TimerIcon },
			{ name: "Catalog", href: "/idac/catalog", icon: BooksIcon },
			{ name: "Userbox", href: "/idac/userbox", icon: PaletteIcon },
			{ name: "Settings", href: "/idac/settings", icon: GearSixIcon }
		]
	},
	{
		id: "popn",
		name: "Pop'n Music",
		prefix: "/konami/popn",
		items: [
			{ name: "Scores", href: "/konami/popn/scores", icon: NotebookIcon },
			{ name: "All Songs", href: "/konami/popn/allsongs", icon: MusicNotesIcon },
			{ name: "Settings", href: "/konami/popn/settings", icon: GearSixIcon }
		]
	}
]

const ACCOUNT_ITEMS: NavLeaf[] = [
	{ name: "General", href: "/account/general", icon: GearSixIcon },
	{ name: "Cabinets", href: "/account/cabinets", icon: DesktopTowerIcon },
	{ name: "ALLNET", href: "/account/allnet", icon: GlobeIcon },
	{ name: "BEMANI", href: "/account/bemani", icon: CreditCardIcon }
]

const TOOL_ITEMS: NavLeaf[] = [
	{ name: "Patcher", href: "/tools/patcher", icon: PuzzlePieceIcon, matchPrefix: "/tools/patcher" },
	{ name: "fsdecrypt", href: "/tools/fsdecrypt", icon: KeyIcon },
	{ name: "ICF Editor", href: "/tools/icf", icon: FileCodeIcon }
]

const ADMIN_ITEMS: (NavLeaf & { capability: DianaCapability })[] = [
	{ name: "Users", href: "/admin/users", icon: UsersThreeIcon, capability: "users.read" },
	{ name: "Arcades", href: "/admin/arcades", icon: DesktopTowerIcon, capability: "arcades.read" },
	{ name: "Version Policy", href: "/admin/policy", icon: SlidersHorizontalIcon, capability: "policy.manage" },
	{ name: "Audit Log", href: "/admin/audit", icon: ClockCounterClockwiseIcon, capability: "audit.read" }
]

const STORAGE_KEY = "cozynet-sidebar-games"

function isLeafActive(item: NavLeaf, pathname: string): boolean {
	if (pathname === item.href) return true
	if (item.matchPrefix && pathname.startsWith(item.matchPrefix)) return true
	return false
}

function useGameExpandedState(currentPath: string) {
	const activeGameId = GAME_GROUPS.find(group => currentPath.startsWith(group.prefix))?.id ?? null

	const [expanded, setExpanded] = useState<Set<string>>(() => {
		const initial = new Set<string>(["chunithm", "ongeki"])
		try {
			const saved = localStorage.getItem(STORAGE_KEY)
			if (saved) {
				const parsed = JSON.parse(saved)
				if (Array.isArray(parsed)) {
					initial.clear()
					for (const id of parsed) initial.add(String(id))
				}
			}
		} catch {
			// Ignore malformed storage
		}
		if (activeGameId) initial.add(activeGameId)
		return initial
	})

	const [prevActiveGameId, setPrevActiveGameId] = useState<string | null>(activeGameId)
	if (activeGameId !== prevActiveGameId) {
		setPrevActiveGameId(activeGameId)
		if (activeGameId && !expanded.has(activeGameId)) {
			const next = new Set(expanded)
			next.add(activeGameId)
			setExpanded(next)
		}
	}

	useEffect(() => {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify([...expanded]))
		} catch {
			// Ignore storage errors
		}
	}, [expanded])

	const toggle = useCallback((id: string) => {
		setExpanded(prev => {
			const next = new Set(prev)
			if (next.has(id)) {
				next.delete(id)
			} else {
				next.add(id)
			}
			return next
		})
	}, [])

	return { expanded, toggle }
}

function NavSection({
	label,
	items,
	pathname,
	onNavigate
}: {
	label: string
	items: NavLeaf[]
	pathname: string
	onNavigate: () => void
}) {
	return (
		<SidebarGroup>
			<SidebarGroupLabel>{label}</SidebarGroupLabel>
			<SidebarGroupContent>
				<SidebarMenu>
					{items.map(item => {
						const active = isLeafActive(item, pathname)
						const Icon = item.icon
						return (
							<SidebarMenuItem key={item.href}>
								<SidebarMenuButton asChild isActive={active}>
									<Link
										to={item.href}
										aria-current={active ? "page" : undefined}
										onClick={onNavigate}
										onMouseEnter={() => preloadRoute(item.href)}
										onFocus={() => preloadRoute(item.href)}
									>
										<Icon weight={active ? "fill" : "regular"} className="size-5 shrink-0" />
										<span className="min-w-0 truncate leading-snug">{item.name}</span>
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
						)
					})}
				</SidebarMenu>
			</SidebarGroupContent>
		</SidebarGroup>
	)
}

export const SidebarComponent = React.memo(function SidebarComponent() {
	const { user } = useAuth()
	const isAdmin = useIsAdmin()
	const capabilities = useUserCapabilities()
	const visibleAdminItems = useMemo(() => {
		if (!isAdmin) return []
		if (Array.isArray(user?.capabilities)) {
			return ADMIN_ITEMS.filter(item => capabilities.has(item.capability))
		}
		return ADMIN_ITEMS
	}, [isAdmin, user?.capabilities, capabilities])
	const location = useLocation()
	const { isMobile, setOpenMobile } = useSidebar()
	const { expanded, toggle } = useGameExpandedState(location.pathname)

	const handleNavigate = useCallback(() => {
		if (isMobile) setOpenMobile(false)
	}, [isMobile, setOpenMobile])

	const userData = useMemo(() => {
		if (!user) return null
		return {
			username: user.username,
			aimeCardId: user.aimeCardId ?? "",
			hideAimeCard: user.hideAimeCard ?? true,
			avatar: ""
		}
	}, [user])

	if (!userData) return null

	return (
		<Sidebar>
			<SidebarHeader className="flex-row items-center justify-between gap-2">
				<Link
					to="/home"
					onClick={handleNavigate}
					onMouseEnter={() => preloadRoute("/home")}
					onFocus={() => preloadRoute("/home")}
					className="group/brand m3-state-layer m3-spring-fast text-on-surface focus-visible:ring-primary/60 focus-visible:ring-offset-shell inline-flex min-w-0 items-center gap-2.5 rounded-full py-1.5 pr-3.5 pl-1.5 outline-none focus-visible:ring-2 focus-visible:ring-offset-1 active:scale-[0.98]"
				>
					<span className="relative flex size-8 shrink-0 items-center justify-center">
						<M3CloverShape className="text-primary-container m3-spring-fast size-8 group-hover/brand:rotate-12" />
						<GameControllerIcon
							weight="fill"
							className="text-on-primary-container pointer-events-none absolute size-4"
						/>
					</span>
					<span className="font-display text-on-surface truncate text-[17px] leading-snug font-bold tracking-tight">
						Cozynet
					</span>
				</Link>

				{isMobile && (
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label="Close navigation"
						onClick={() => setOpenMobile(false)}
						className="text-on-surface-variant hover:text-on-surface shrink-0 rounded-full"
					>
						<XIcon weight="bold" className="size-4" />
					</Button>
				)}
			</SidebarHeader>

			<SidebarContent>
				<NavSection label="Overview" items={OVERVIEW_ITEMS} pathname={location.pathname} onNavigate={handleNavigate} />

				<SidebarSeparator />

				<SidebarGroup>
					<SidebarGroupLabel>Games</SidebarGroupLabel>
					<SidebarGroupContent>
						<SidebarMenu>
							{GAME_GROUPS.map(game => {
								const isOpen = expanded.has(game.id)
								const isGroupActive = location.pathname.startsWith(game.prefix)
								const isCollapsedActive = isGroupActive && !isOpen
								return (
									<SidebarMenuItem key={game.id}>
										<SidebarMenuButton
											type="button"
											onClick={() => toggle(game.id)}
											aria-expanded={isOpen}
											isActive={isCollapsedActive}
											className={cn(isGroupActive && isOpen && "text-on-surface font-semibold")}
										>
											<span className="min-w-0 flex-1 truncate leading-snug">{game.name}</span>
											<CaretRightIcon
												weight="bold"
												className={cn(
													"m3-spring-fast ml-auto size-3.5! shrink-0",
													isCollapsedActive ? "text-on-secondary-container" : "text-on-surface-variant",
													isOpen && "text-on-surface rotate-90"
												)}
											/>
										</SidebarMenuButton>
										<div
											aria-hidden={!isOpen}
											inert={!isOpen}
											className={cn(
												"grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.05,0.7,0.1,1)] motion-reduce:transition-none",
												isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
											)}
										>
											<div className="min-h-0 overflow-hidden">
												<SidebarMenuSub>
													{game.items.map(leaf => {
														const active = isLeafActive(leaf, location.pathname)
														const Icon = leaf.icon
														return (
															<SidebarMenuSubItem key={leaf.href}>
																<SidebarMenuSubButton asChild isActive={active}>
																	<Link
																		to={leaf.href}
																		aria-current={active ? "page" : undefined}
																		onClick={handleNavigate}
																		onMouseEnter={() => preloadRoute(leaf.href)}
																		onFocus={() => preloadRoute(leaf.href)}
																	>
																		<Icon weight={active ? "fill" : "regular"} className="size-5 shrink-0" />
																		<span className="min-w-0 truncate leading-snug">{leaf.name}</span>
																	</Link>
																</SidebarMenuSubButton>
															</SidebarMenuSubItem>
														)
													})}
												</SidebarMenuSub>
											</div>
										</div>
									</SidebarMenuItem>
								)
							})}
						</SidebarMenu>
					</SidebarGroupContent>
				</SidebarGroup>

				<SidebarSeparator />

				<NavSection label="Account" items={ACCOUNT_ITEMS} pathname={location.pathname} onNavigate={handleNavigate} />

				<SidebarSeparator />

				<NavSection label="Tools" items={TOOL_ITEMS} pathname={location.pathname} onNavigate={handleNavigate} />

				{visibleAdminItems.length > 0 && (
					<>
						<SidebarSeparator />
						<NavSection
							label="Admin"
							items={visibleAdminItems}
							pathname={location.pathname}
							onNavigate={handleNavigate}
						/>
					</>
				)}
			</SidebarContent>

			<SidebarFooter>
				<NavUser user={userData} />
			</SidebarFooter>
		</Sidebar>
	)
})
