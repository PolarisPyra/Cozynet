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
	UsersThreeIcon
} from "@phosphor-icons/react"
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
	useSidebar
} from "@/app/shared/components/ui/sidebar"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { cn } from "@/app/shared/utils"
import { preloadRoute } from "@/app/shared/utils/route-loaders"

import { NavUser } from "./nav-user"

interface NavLeaf {
	name: string
	href: string
	icon: React.ElementType
	matchPrefix?: string
}

interface GameGroup {
	id: string
	name: string
	publisher: string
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
		publisher: "SEGA",
		prefix: "/chunithm",
		items: [
			{ name: "Scores", href: "/chunithm/scores", icon: NotebookIcon },
			{ name: "Rating Frame", href: "/chunithm/rating", icon: ListNumbersIcon },
			{ name: "All Songs", href: "/chunithm/allsongs", icon: MusicNotesIcon },
			{ name: "Favorites", href: "/chunithm/favorites", icon: HeartIcon, matchPrefix: "/chunithm/favorites" },
			{ name: "Rivals", href: "/chunithm/rivals", icon: SwordIcon },
			{ name: "Leaderboard", href: "/chunithm/leaderboard", icon: TrophyIcon, matchPrefix: "/chunithm/song-leaderboard" },
			{ name: "Userbox", href: "/chunithm/userbox", icon: PaletteIcon },
			{ name: "Profile", href: "/chunithm/profile", icon: UserIcon },
			{ name: "Settings", href: "/chunithm/settings", icon: GearSixIcon }
		]
	},
	{
		id: "ongeki",
		name: "Ongeki",
		publisher: "SEGA",
		prefix: "/ongeki",
		items: [
			{ name: "Scores", href: "/ongeki/scores", icon: NotebookIcon },
			{ name: "Rating Frame", href: "/ongeki/rating", icon: ListNumbersIcon },
			{ name: "All Songs", href: "/ongeki/allsongs", icon: MusicNotesIcon },
			{ name: "Deck Builder", href: "/ongeki/cards", icon: GridFourIcon },
			{ name: "Rivals", href: "/ongeki/rivals", icon: SwordIcon },
			{ name: "Leaderboard", href: "/ongeki/leaderboard", icon: TrophyIcon, matchPrefix: "/ongeki/song-leaderboard" },
			{ name: "Userbox", href: "/ongeki/userbox", icon: PaletteIcon },
			{ name: "Profile", href: "/ongeki/profile", icon: UserIcon },
			{ name: "Settings", href: "/ongeki/settings", icon: GearSixIcon }
		]
	},
	{
		id: "idac",
		name: "Initial D",
		publisher: "SEGA",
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
		publisher: "Konami",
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
	const [expanded, setExpanded] = useState<Set<string>>(() => {
		try {
			const saved = localStorage.getItem(STORAGE_KEY)
			if (saved) {
				const parsed = JSON.parse(saved)
				if (Array.isArray(parsed)) return new Set(parsed)
			}
		} catch {
			// Ignore malformed storage
		}
		return new Set(["chunithm", "ongeki"])
	})

	useEffect(() => {
		const activeGame = GAME_GROUPS.find(group => currentPath.startsWith(group.prefix))
		if (activeGame) {
			setExpanded(prev => {
				if (prev.has(activeGame.id)) return prev
				const next = new Set(prev)
				next.add(activeGame.id)
				return next
			})
		}
	}, [currentPath])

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
			<SidebarHeader className="px-2.5 pt-4 pb-2">
				<Link
					to="/home"
					onClick={handleNavigate}
					onMouseEnter={() => preloadRoute("/home")}
					onFocus={() => preloadRoute("/home")}
					className="hover:bg-on-surface/6 inline-flex w-fit items-center rounded-full px-3.5 py-1.5 transition-colors duration-150 ease-out outline-none"
				>
					<span className="font-display text-on-surface text-lg font-bold tracking-tight">Cozynet</span>
				</Link>
			</SidebarHeader>

			<SidebarContent className="gap-2 px-2.5 py-2">
				<SidebarGroup className="p-0">
					<SidebarGroupLabel>Overview</SidebarGroupLabel>
					<SidebarGroupContent>
						<SidebarMenu>
							{OVERVIEW_ITEMS.map(item => {
								const active = isLeafActive(item, location.pathname)
								const Icon = item.icon
								return (
									<SidebarMenuItem key={item.href}>
										<SidebarMenuButton asChild isActive={active}>
											<Link
												to={item.href}
												onClick={handleNavigate}
												onMouseEnter={() => preloadRoute(item.href)}
												onFocus={() => preloadRoute(item.href)}
											>
												<Icon className={cn("size-5 shrink-0", active && "text-on-secondary-container")} />
												<span className="truncate">{item.name}</span>
											</Link>
										</SidebarMenuButton>
									</SidebarMenuItem>
								)
							})}
						</SidebarMenu>
					</SidebarGroupContent>
				</SidebarGroup>

				<SidebarGroup className="p-0">
					<SidebarGroupLabel>Games</SidebarGroupLabel>
					<SidebarGroupContent>
						<SidebarMenu>
							{GAME_GROUPS.map(game => {
								const isOpen = expanded.has(game.id)
								const isGroupActive = location.pathname.startsWith(game.prefix)
								return (
									<SidebarMenuItem key={game.id}>
										<SidebarMenuButton
											type="button"
											onClick={() => toggle(game.id)}
											aria-expanded={isOpen}
											className={cn("cursor-pointer", isGroupActive && "text-on-surface")}
										>
											<span className="truncate">{game.name}</span>
											<CaretRightIcon
												weight="bold"
												className={cn(
													"text-on-surface-variant m3-spring-fast ml-auto size-3.5! shrink-0",
													isOpen && "text-on-surface rotate-90"
												)}
											/>
										</SidebarMenuButton>
										<div
											aria-hidden={!isOpen}
											inert={!isOpen}
											className={cn(
												"grid transition-[grid-template-rows] duration-250 ease-[cubic-bezier(0.2,0,0,1)] group-data-[collapsible=icon]:hidden motion-reduce:transition-none",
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
																		onClick={handleNavigate}
																		onMouseEnter={() => preloadRoute(leaf.href)}
																		onFocus={() => preloadRoute(leaf.href)}
																	>
																		<Icon className="size-[18px] shrink-0" />
																		<span className="truncate">{leaf.name}</span>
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

				<SidebarGroup className="p-0">
					<SidebarGroupLabel>Account</SidebarGroupLabel>
					<SidebarGroupContent>
						<SidebarMenu>
							{ACCOUNT_ITEMS.map(item => {
								const active = isLeafActive(item, location.pathname)
								const Icon = item.icon
								return (
									<SidebarMenuItem key={item.href}>
										<SidebarMenuButton asChild isActive={active}>
											<Link
												to={item.href}
												onClick={handleNavigate}
												onMouseEnter={() => preloadRoute(item.href)}
												onFocus={() => preloadRoute(item.href)}
											>
												<Icon className="size-5 shrink-0" />
												<span className="truncate">{item.name}</span>
											</Link>
										</SidebarMenuButton>
									</SidebarMenuItem>
								)
							})}
						</SidebarMenu>
					</SidebarGroupContent>
				</SidebarGroup>

				<SidebarGroup className="p-0">
					<SidebarGroupLabel>Tools</SidebarGroupLabel>
					<SidebarGroupContent>
						<SidebarMenu>
							{TOOL_ITEMS.map(item => {
								const active = isLeafActive(item, location.pathname)
								const Icon = item.icon
								return (
									<SidebarMenuItem key={item.href}>
										<SidebarMenuButton asChild isActive={active}>
											<Link
												to={item.href}
												onClick={handleNavigate}
												onMouseEnter={() => preloadRoute(item.href)}
												onFocus={() => preloadRoute(item.href)}
											>
												<Icon className="size-5 shrink-0" />
												<span className="truncate">{item.name}</span>
											</Link>
										</SidebarMenuButton>
									</SidebarMenuItem>
								)
							})}
						</SidebarMenu>
					</SidebarGroupContent>
				</SidebarGroup>

				{visibleAdminItems.length > 0 && (
					<SidebarGroup className="p-0">
						<SidebarGroupLabel>Admin</SidebarGroupLabel>
						<SidebarGroupContent>
							<SidebarMenu>
								{visibleAdminItems.map(item => {
									const active = isLeafActive(item, location.pathname)
									const Icon = item.icon
									return (
										<SidebarMenuItem key={item.href}>
											<SidebarMenuButton asChild isActive={active}>
												<Link
													to={item.href}
													onClick={handleNavigate}
													onMouseEnter={() => preloadRoute(item.href)}
													onFocus={() => preloadRoute(item.href)}
												>
													<Icon className="size-5 shrink-0" />
													<span className="truncate">{item.name}</span>
												</Link>
											</SidebarMenuButton>
										</SidebarMenuItem>
									)
								})}
							</SidebarMenu>
						</SidebarGroupContent>
					</SidebarGroup>
				)}
			</SidebarContent>

			<SidebarFooter className="px-3 pb-3 pt-1">
				<NavUser user={userData} />
			</SidebarFooter>
		</Sidebar>
	)
})
