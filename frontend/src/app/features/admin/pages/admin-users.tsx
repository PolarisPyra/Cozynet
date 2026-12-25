import { useMemo, useState } from "react"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
	BuildingsIcon,
	CreditCardIcon,
	DotsThreeVerticalIcon,
	GameControllerIcon,
	KeyIcon,
	LockSimpleIcon,
	LockSimpleOpenIcon,
	MagnifyingGlassIcon,
	PencilSimpleIcon,
	ProhibitIcon,
	ShieldCheckIcon,
	ShieldSlashIcon,
	ShieldWarningIcon,
	TrashIcon,
	XIcon
} from "@phosphor-icons/react"
import { Link, useSearchParams } from "react-router-dom"
import { toast } from "sonner"

import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle
} from "@/app/shared/components/ui/alert-dialog"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Checkbox } from "@/app/shared/components/ui/checkbox"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from "@/app/shared/components/ui/dialog"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from "@/app/shared/components/ui/dropdown-menu"
import { Input } from "@/app/shared/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/shared/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/shared/components/ui/tooltip"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportTable } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container } from "@/app/shared/pages/layout/layout"
import { UserRole } from "@/app/shared/types"
import { api } from "@/app/shared/utils"
import { PERMISSION_GAMES, type PermissionGameKey } from "@/app/shared/utils/permissions"
import { DIANA_ROLE_SLUGS, RESTRICTION_SCOPE_LABELS } from "@/app/shared/utils/rbac"

import { InlineRolePicker } from "../components/inline-role-picker"
import { UserInspectorSheet, type UserInspectorTab } from "../components/user-inspector-sheet"
import { UsersBulkActionBar } from "../components/users-bulk-action-bar"
import { UsersSummaryStrip } from "../components/users-summary-strip"
import { useAdminPresets, useAdminRoles, useHasAnyCapability, useHasCapability } from "../hooks"
import {
	type UserQuickFilter,
	type UserWithDetails,
	getArcadeLabel,
	getUserLabel,
	isUserInactive
} from "../types"

type SortOrder = "id_desc" | "id_asc" | "created_desc" | "created_asc"

const normalizeText = (value: string) => value.normalize("NFKC").toLocaleLowerCase()

const isUserBanned = (user: UserWithDetails) =>
	Boolean(user.isBanned) ||
	(user.activeRestrictions?.some(r => r.scope === "global") ?? false) ||
	(user.cards.length > 0 && user.cards.some(c => Boolean(c.is_banned)))

const isUserLocked = (user: UserWithDetails) =>
	user.cards.length > 0 && user.cards.some(c => Boolean(c.is_locked))

const matchesSearch = (user: UserWithDetails, query: string): boolean => {
	const q = normalizeText(query)
	if (!q) return true
	if (user.id.toString().includes(q)) return true
	if (user.username && normalizeText(user.username).includes(q)) return true
	if (user.email && normalizeText(user.email).includes(q)) return true
	const g = user.gameUsernames
	if (
		(g.chunithm && normalizeText(g.chunithm).includes(q)) ||
		(g.ongeki && normalizeText(g.ongeki).includes(q)) ||
		(g.maimaidx && normalizeText(g.maimaidx).includes(q)) ||
		(g.idac && normalizeText(g.idac).includes(q)) ||
		(g.popn && normalizeText(g.popn).includes(q))
	) {
		return true
	}
	if (user.cards.some(c => normalizeText(c.access_code).includes(q))) return true
	if (
		user.arcades.some(
			a =>
				(a.serial && normalizeText(a.serial).includes(q)) ||
				(a.pcbid && normalizeText(a.pcbid).includes(q)) ||
				(a.name && normalizeText(a.name).includes(q)) ||
				(a.nickname && normalizeText(a.nickname).includes(q))
		)
	) {
		return true
	}
	return false
}

const formatDate = (dateStr: string | null, emptyLabel = "Never") => {
	if (!dateStr || dateStr === "0000-00-00 00:00:00") return emptyLabel
	const parsed = new Date(dateStr)
	if (Number.isNaN(parsed.getTime())) return emptyLabel
	return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

const formatDateTime = (dateStr: string | null) => {
	if (!dateStr || dateStr === "0000-00-00 00:00:00") return undefined
	const parsed = new Date(dateStr)
	if (Number.isNaN(parsed.getTime())) return undefined
	return parsed.toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		year: "numeric",
		hour: "numeric",
		minute: "2-digit"
	})
}

const AdminUsers = () => {
	const [searchParams, setSearchParams] = useSearchParams()
	const searchQuery = searchParams.get("search") || ""
	const roleFilter = searchParams.get("role") || "all"
	const rawQuickFilter = searchParams.get("filter")
	const quickFilter: UserQuickFilter =
		rawQuickFilter === "restricted" ||
		rawQuickFilter === "locked" ||
		rawQuickFilter === "staff" ||
		rawQuickFilter === "version_rules" ||
		rawQuickFilter === "inactive"
			? rawQuickFilter
			: "all"
	const rawSort = searchParams.get("sort")
	const sortOrder: SortOrder =
		rawSort === "id_asc" || rawSort === "created_desc" || rawSort === "created_asc" ? rawSort : "id_desc"

	const queryClient = useQueryClient()
	const [inspectedUserId, setInspectedUserId] = useState<number | null>(null)
	const [inspectorTab, setInspectorTab] = useState<UserInspectorTab>("overview")
	const [inspectorGame, setInspectorGame] = useState<PermissionGameKey | null>(null)
	const [deletingUser, setDeletingUser] = useState<UserWithDetails | null>(null)
	const [pruneDialogOpen, setPruneDialogOpen] = useState(false)
	const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())

	const canModerateUsers = useHasCapability("users.moderate")
	const canDeleteUsers = useHasCapability("users.delete")
	const canReadArcades = useHasCapability("arcades.read")
	const canBulkAct = useHasAnyCapability(["users.roles.manage", "versions.manage", "users.moderate"])

	const { data, isLoading } = useQuery({
		queryKey: ["admin", "users"],
		queryFn: async () => {
			const res = await api.admin.users.$get()
			if (!res.ok) throw new Error("Failed to fetch users")
			return await res.json()
		}
	})

	const { data: allRoles = [] } = useAdminRoles()
	const { data: presets = [] } = useAdminPresets(canBulkAct)

	const allUsers = useMemo(() => (data?.users as unknown as UserWithDetails[]) || [], [data])

	const filteredUsers = useMemo(() => {
		let list = allUsers
		if (quickFilter === "restricted") {
			list = list.filter(
				u => Boolean(u.isRestricted) || isUserBanned(u) || (u.activeRestrictions?.length ?? 0) > 0
			)
		} else if (quickFilter === "locked") {
			list = list.filter(isUserLocked)
		} else if (quickFilter === "staff") {
			list = list.filter(u => (u.roles ?? []).some(r => r !== "member") || (u.maxRank ?? 0) > 0)
		} else if (quickFilter === "version_rules") {
			list = list.filter(u => (u.versionPermissionCount ?? 0) > 0)
		} else if (quickFilter === "inactive") {
			list = list.filter(isUserInactive)
		}

		if (roleFilter !== "all") {
			list = list.filter(u => {
				const roles =
					u.roles && u.roles.length > 0 ? u.roles : [u.permissions === UserRole.Admin ? "admin" : "member"]
				return roles.includes(roleFilter)
			})
		}

		if (!searchQuery.trim()) return list
		return list.filter(u => matchesSearch(u, searchQuery.trim()))
	}, [allUsers, quickFilter, roleFilter, searchQuery])

	const sortedUsers = useMemo(() => {
		const parseTime = (value: string | null) => {
			if (!value || value === "0000-00-00 00:00:00") return 0
			const ts = new Date(value).getTime()
			return Number.isNaN(ts) ? 0 : ts
		}
		return [...filteredUsers].sort((a, b) => {
			if (sortOrder === "created_desc") {
				return parseTime(b.created_date) - parseTime(a.created_date) || b.id - a.id
			}
			if (sortOrder === "created_asc") {
				return parseTime(a.created_date) - parseTime(b.created_date) || a.id - b.id
			}
			return sortOrder === "id_desc" ? b.id - a.id : a.id - b.id
		})
	}, [filteredUsers, sortOrder])

	const { containerRef, pageSize } = useViewportTable({
		rowHeight: 58,
		headerHeight: 64,
		minRows: 5,
		fallback: 10
	})

	const {
		page,
		setPage,
		totalPages,
		paged: paginatedUsers
	} = usePagination(sortedUsers, pageSize, [searchQuery, quickFilter, roleFilter, sortOrder])

	const setSearchParam = (key: string, value: string | null) => {
		setSearchParams(prev => {
			const next = new URLSearchParams(prev)
			if (value) next.set(key, value)
			else next.delete(key)
			return next
		})
	}

	const openInspector = (
		userId: number,
		tab: UserInspectorTab = "overview",
		game: PermissionGameKey | null = null
	) => {
		setInspectorTab(tab)
		setInspectorGame(game)
		setInspectedUserId(userId)
	}

	const deferMenuAction = (action: () => void) => {
		window.setTimeout(action, 0)
	}

	const banMutation = useMutation({
		mutationFn: async ({ id, banned }: { id: number; banned: boolean }) => {
			const res = await api.admin.users[":id"].ban.$post({
				param: { id: id.toString() },
				json: { banned }
			})
			if (!res.ok) throw new Error("Failed to update ban status")
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success(variables.banned ? "User banned" : "User unbanned")
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.id] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-restrictions", variables.id] })
		},
		onError: () => toast.error("Failed to update ban status")
	})

	const lockMutation = useMutation({
		mutationFn: async ({ id, locked }: { id: number; locked: boolean }) => {
			const res = await api.admin.users[":id"].lock.$post({
				param: { id: id.toString() },
				json: { locked }
			})
			if (!res.ok) throw new Error("Failed to update lock status")
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success(variables.locked ? "Cards locked" : "Cards unlocked")
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.id] })
		},
		onError: () => toast.error("Failed to update lock status")
	})

	const deleteMutation = useMutation({
		mutationFn: async (id: number) => {
			const res = await api.admin.users[":id"].$delete({
				param: { id: id.toString() }
			})
			if (!res.ok) throw new Error("Failed to delete user")
			return await res.json()
		},
		onSuccess: () => {
			toast.success("User cascade deleted")
			setDeletingUser(null)
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: () => toast.error("Failed to delete user")
	})

	const prunePreviewQuery = useQuery({
		queryKey: ["admin", "prune-inactive-preview"],
		enabled: false,
		queryFn: async () => {
			const res = await api.admin.users["prune-inactive"].preview.$get()
			if (!res.ok) throw new Error("Failed to preview inactive users")
			return await res.json()
		}
	})

	const pruneMutation = useMutation({
		mutationFn: async (userIds: number[]) => {
			const res = await api.admin.users["prune-inactive"].$post({ json: { userIds } })
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to prune inactive users")
			}
			return await res.json()
		},
		onSuccess: result => {
			toast.success(`Pruned ${result.deletedUserIds.length} inactive users`)
			setPruneDialogOpen(false)
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => toast.error(error instanceof Error ? error.message : "Failed to prune inactive users")
	})

	const allPageSelected =
		paginatedUsers.length > 0 && paginatedUsers.every(user => selectedIds.has(user.id))

	const toggleSelectAllPage = (checked: boolean) => {
		setSelectedIds(prev => {
			const next = new Set(prev)
			for (const u of paginatedUsers) {
				if (checked) next.add(u.id)
				else next.delete(u.id)
			}
			return next
		})
	}

	const toggleSelectRow = (userId: number, checked: boolean) => {
		setSelectedIds(prev => {
			const next = new Set(prev)
			if (checked) next.add(userId)
			else next.delete(userId)
			return next
		})
	}

	const selectedUserIdList = useMemo(() => [...selectedIds], [selectedIds])

	return (
		<Container>
			<Header title="User Management" />
			<Body size="wide" className="gap-3">
				<UsersSummaryStrip
					users={allUsers}
					activeFilter={quickFilter}
					onChangeFilter={next => setSearchParam("filter", next === "all" ? null : next)}
				/>

				<div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5">
					<div className="flex flex-1 flex-wrap items-center gap-2">
						<div className="relative min-w-[240px] flex-1 sm:max-w-sm">
							<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
							<Input
								value={searchQuery}
								onChange={e => setSearchParam("search", e.target.value || null)}
								placeholder="Search name, ID, game handle, card, serial..."
								className="h-9 rounded-full pr-8 pl-9 text-xs"
							/>
							{searchQuery && (
								<button
									type="button"
									aria-label="Clear search"
									onClick={() => setSearchParam("search", null)}
									className="text-on-surface-variant hover:text-on-surface absolute top-1/2 right-2.5 -translate-y-1/2"
								>
									<XIcon className="size-3.5" />
								</button>
							)}
						</div>

						<Select value={sortOrder} onValueChange={value => setSearchParam("sort", value)}>
							<SelectTrigger size="sm" className="h-9 w-[166px] rounded-full text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="id_desc">Newest ID first</SelectItem>
								<SelectItem value="id_asc">Oldest ID first</SelectItem>
								<SelectItem value="created_desc">Newest created</SelectItem>
								<SelectItem value="created_asc">Oldest created</SelectItem>
							</SelectContent>
						</Select>

						<Select
							value={roleFilter}
							onValueChange={value => setSearchParam("role", value === "all" ? null : value)}
						>
							<SelectTrigger size="sm" className="h-9 w-[140px] rounded-full text-xs">
								<SelectValue placeholder="All roles" />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">All roles</SelectItem>
								{DIANA_ROLE_SLUGS.map(slug => (
									<SelectItem key={slug} value={slug} className="capitalize">
										{slug}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						{canReadArcades && (
							<Button asChild variant="tonal" size="sm" className="h-9 text-xs">
								<Link to="/admin/arcades">
									<BuildingsIcon className="size-4" />
									Arcades &amp; Machines
								</Link>
							</Button>
						)}
						{canDeleteUsers && (
							<Button
								variant="tonal"
								size="sm"
								className="h-9 text-xs"
								onClick={() => {
									setPruneDialogOpen(true)
									void prunePreviewQuery.refetch()
								}}
							>
								<ShieldWarningIcon className="size-4" />
								Prune Inactive
							</Button>
						)}
					</div>
				</div>

				{canBulkAct && (
					<UsersBulkActionBar
						selectedUserIds={selectedUserIdList}
						allRoles={allRoles}
						presets={presets}
						onClearSelection={() => setSelectedIds(new Set())}
					/>
				)}

				<div ref={containerRef} className="bg-surface-container-low flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px]">
					<div className="min-h-0 flex-1 overflow-auto">
						{isLoading ? (
							<Table containerClassName="rounded-none bg-transparent" className="min-w-[1240px]">
								<TableHeader>
									<TableRow>
										{canBulkAct && <TableHead className="w-10" />}
										<TableHead className="w-16">ID</TableHead>
										<TableHead>User</TableHead>
										<TableHead>Games</TableHead>
										<TableHead>Standing</TableHead>
										<TableHead>Role</TableHead>
										<TableHead>Rules</TableHead>
										<TableHead>Created</TableHead>
										<TableHead>Last Active</TableHead>
										<TableHead>Arcades</TableHead>
										<TableHead>Cards</TableHead>
										<TableHead className="w-16 text-right">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{Array.from({ length: 8 }).map((_, i) => (
										<TableRow key={i}>
											{canBulkAct && (
												<TableCell>
													<Skeleton className="size-4" />
												</TableCell>
											)}
											<TableCell>
												<Skeleton className="h-5 w-10" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-5 w-28" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-5 w-36" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-5 w-20" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-5 w-24" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-5 w-12" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-5 w-20" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-5 w-20" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-6 w-10" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-6 w-10" />
											</TableCell>
											<TableCell className="text-right">
												<Skeleton className="ml-auto h-7 w-7" />
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						) : (
							<Table containerClassName="rounded-none bg-transparent" className="min-w-[1240px]">
								<TableHeader>
									<TableRow>
										{canBulkAct && (
											<TableHead className="w-10">
												<Checkbox
													checked={allPageSelected}
													onCheckedChange={checked => toggleSelectAllPage(checked === true)}
													aria-label="Select all on page"
												/>
											</TableHead>
										)}
										<TableHead className="w-16">ID</TableHead>
										<TableHead>User</TableHead>
										<TableHead>Games</TableHead>
										<TableHead>Standing</TableHead>
										<TableHead>Role</TableHead>
										<TableHead>Rules</TableHead>
										<TableHead>Created</TableHead>
										<TableHead>Last Active</TableHead>
										<TableHead>Arcades</TableHead>
										<TableHead>Cards</TableHead>
										<TableHead className="w-16 text-right">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{paginatedUsers.length === 0 ? (
										<TableRow>
											<TableCell
												colSpan={canBulkAct ? 12 : 11}
												className="text-on-surface-variant py-10 text-center text-sm"
											>
												No users match the current filters.
											</TableCell>
										</TableRow>
									) : (
										paginatedUsers.map(user => {
											const banned = isUserBanned(user)
											const locked = isUserLocked(user)
											const activeRestr = user.activeRestrictions ?? []
											const gameEntries = (
												[
													{ key: "chunithm", label: PERMISSION_GAMES.chunithm.label, handle: user.gameUsernames.chunithm },
													{ key: "ongeki", label: PERMISSION_GAMES.ongeki.label, handle: user.gameUsernames.ongeki },
													{ key: "maimaidx", label: PERMISSION_GAMES.maimaidx.label, handle: user.gameUsernames.maimaidx },
													{ key: "idac", label: PERMISSION_GAMES.idac.label, handle: user.gameUsernames.idac },
													{ key: "popn", label: PERMISSION_GAMES.popn.label, handle: user.gameUsernames.popn }
												] as const
											).filter((entry): entry is { key: PermissionGameKey; label: string; handle: string } =>
												Boolean(entry.handle)
											)

											return (
												<TableRow key={user.id} data-state={selectedIds.has(user.id) ? "selected" : undefined}>
													{canBulkAct && (
														<TableCell>
															<Checkbox
																checked={selectedIds.has(user.id)}
																onCheckedChange={checked => toggleSelectRow(user.id, checked === true)}
																aria-label={`Select ${getUserLabel(user.username, user.id)}`}
															/>
														</TableCell>
													)}
													<TableCell className="text-on-surface-variant font-mono text-xs tabular-nums">
														{user.id}
													</TableCell>
													<TableCell>
														<button
															type="button"
															onClick={() => openInspector(user.id, "overview")}
															className="font-display text-on-surface hover:text-primary max-w-[180px] truncate text-left text-sm leading-none font-semibold transition-colors focus:outline-none"
														>
															{user.username || (
																<span className="text-on-surface-variant font-normal">User #{user.id}</span>
															)}
														</button>
													</TableCell>
													<TableCell>
														{gameEntries.length > 0 ? (
															<div className="flex flex-nowrap items-center gap-1">
																{gameEntries.map(entry => (
																	<Tooltip key={entry.key}>
																		<TooltipTrigger asChild>
																			<button
																				type="button"
																				onClick={() => openInspector(user.id, "profiles", entry.key)}
																				className="bg-surface-container-highest text-on-surface-variant hover:bg-secondary-container hover:text-on-secondary-container inline-flex h-5.5 cursor-pointer items-center rounded-full px-2.5 text-[10px] leading-none font-semibold whitespace-nowrap transition-colors focus:outline-none"
																			>
																				{entry.label}
																			</button>
																		</TooltipTrigger>
																		<TooltipContent side="top" sideOffset={6}>
																			{entry.handle}
																		</TooltipContent>
																	</Tooltip>
																))}
															</div>
														) : (
															<span className="text-on-surface-variant text-xs">None</span>
														)}
													</TableCell>
													<TableCell>
														<div className="flex flex-nowrap items-center gap-1">
															{banned && (
																<button
																	type="button"
																	onClick={() => openInspector(user.id, "restrictions")}
																	className="cursor-pointer"
																>
																	<Badge
																		variant="outline"
																		className="h-6 rounded-full border-red-700/80 bg-red-900 px-2.5 text-[11px] leading-none font-semibold text-white"
																	>
																		Banned
																	</Badge>
																</button>
															)}
															{!banned && activeRestr.length > 0 && (
																<button
																	type="button"
																	onClick={() => openInspector(user.id, "restrictions")}
																	className="cursor-pointer"
																	title={activeRestr.map(r => r.reason).join("; ")}
																>
																	<Badge
																		variant="outline"
																		className="h-6 rounded-full border-red-700/80 bg-red-900 px-2.5 text-[11px] leading-none font-semibold text-white"
																	>
																		{activeRestr.length === 1
																			? (RESTRICTION_SCOPE_LABELS[activeRestr[0].scope]?.label ??
																				activeRestr[0].scope)
																			: `${activeRestr.length} Restrictions`}
																	</Badge>
																</button>
															)}
															{locked && (
																<Badge
																	variant="outline"
																	className="h-6 rounded-full border-amber-700/80 bg-amber-900 px-2.5 text-[11px] leading-none font-semibold text-white"
																>
																	Locked
																</Badge>
															)}
															{!banned && activeRestr.length === 0 && !locked && (
																<span className="text-on-surface-variant text-xs">Active</span>
															)}
														</div>
													</TableCell>
													<TableCell>
														<InlineRolePicker
															userId={user.id}
															username={user.username}
															userRoles={
																user.roles && user.roles.length > 0
																	? user.roles
																	: [user.permissions === UserRole.Admin ? "admin" : "member"]
															}
															userMaxRank={user.maxRank ?? (user.permissions === UserRole.Admin ? 80 : 0)}
															allRoles={allRoles}
															onOpenFullAccess={() => openInspector(user.id, "access")}
														/>
													</TableCell>
													<TableCell>
														{(user.versionPermissionCount ?? 0) > 0 ? (
															<button
																type="button"
																onClick={() => openInspector(user.id, "versions")}
																className="focus-visible:ring-primary/50 rounded-full focus:outline-none focus-visible:ring-2"
																title="Manage version rules"
															>
																<Badge
																	variant="outline"
																	className="bg-surface-container-highest text-on-surface hover:bg-secondary-container hover:text-on-secondary-container h-6 cursor-pointer gap-1 rounded-full px-2.5 text-[11px] leading-none font-semibold tabular-nums transition-colors"
																>
																	<KeyIcon className="size-3 shrink-0" />
																	{user.versionPermissionCount}
																</Badge>
															</button>
														) : (
															<span className="text-on-surface-variant text-xs">None</span>
														)}
													</TableCell>
													<TableCell
														className="text-on-surface-variant text-xs tabular-nums"
														title={formatDateTime(user.created_date)}
													>
														{formatDate(user.created_date, "Unknown")}
													</TableCell>
													<TableCell
														className="text-on-surface-variant text-xs tabular-nums"
														title={formatDateTime(user.last_login_date)}
													>
														{formatDate(user.last_login_date)}
													</TableCell>
													<TableCell>
														{user.arcades.length > 0 ? (
															<Popover>
																<PopoverTrigger asChild>
																	<Button
																		variant="tonal"
																		size="sm"
																		className="h-7 gap-1 px-2.5 text-xs tabular-nums"
																	>
																		<BuildingsIcon className="size-3.5" />
																		{user.arcades.length}
																	</Button>
																</PopoverTrigger>
																<PopoverContent align="start" className="max-h-64 w-64 overflow-y-auto p-3.5">
																	<div className="space-y-2">
																		<h4 className="font-display text-on-surface text-xs font-semibold">
																			Assigned Arcades
																		</h4>
																		<div className="space-y-1">
																			{user.arcades.map((a, idx) => (
																				<div
																					key={`${a.id}-${a.machineId ?? idx}`}
																					className="text-on-surface-variant flex items-center justify-between gap-2 py-1 text-xs"
																				>
																					<span className="truncate">{getArcadeLabel(a)}</span>
																					{a.serial && (
																						<span className="font-mono text-[10px] opacity-80">
																							{a.serial}
																						</span>
																					)}
																				</div>
																			))}
																		</div>
																	</div>
																</PopoverContent>
															</Popover>
														) : (
															<span className="text-on-surface-variant text-xs">None</span>
														)}
													</TableCell>
													<TableCell>
														{user.cards.length > 0 ? (
															<Popover>
																<PopoverTrigger asChild>
																	<Button
																		variant="tonal"
																		size="sm"
																		className="h-7 gap-1 px-2.5 text-xs tabular-nums"
																	>
																		<CreditCardIcon className="size-3.5" />
																		{user.cards.length}
																	</Button>
																</PopoverTrigger>
																<PopoverContent align="start" className="max-h-64 w-60 overflow-y-auto p-3.5">
																	<div className="space-y-2">
																		<h4 className="font-display text-on-surface text-xs font-semibold">
																			Bound Cards
																		</h4>
																		<div className="space-y-1">
																			{user.cards.map(c => (
																				<div
																					key={`${c.cardType ?? "aime"}-${c.id}`}
																					className="text-on-surface-variant flex items-center justify-between gap-2 py-1 font-mono text-xs"
																				>
																					<span>{c.access_code}</span>
																					<span className="text-[10px] uppercase opacity-75">
																						{c.cardType ?? "aime"}
																					</span>
																				</div>
																			))}
																		</div>
																	</div>
																</PopoverContent>
															</Popover>
														) : (
															<span className="text-on-surface-variant text-xs">None</span>
														)}
													</TableCell>
													<TableCell className="text-right">
														<DropdownMenu modal={false}>
															<DropdownMenuTrigger asChild>
																<Button variant="ghost" size="icon-sm" aria-label="User actions">
																	<DotsThreeVerticalIcon className="size-[18px]" />
																</Button>
															</DropdownMenuTrigger>
															<DropdownMenuContent align="end">
																<DropdownMenuItem
																	onSelect={() => deferMenuAction(() => openInspector(user.id, "overview"))}
																>
																	<PencilSimpleIcon className="size-[18px]" />
																	Inspect Account
																</DropdownMenuItem>
																<DropdownMenuItem
																	onSelect={() => deferMenuAction(() => openInspector(user.id, "access"))}
																>
																	<ShieldCheckIcon className="size-[18px]" />
																	Roles &amp; Access
																</DropdownMenuItem>
																<DropdownMenuItem
																	onSelect={() =>
																		deferMenuAction(() => openInspector(user.id, "restrictions"))
																	}
																>
																	<ProhibitIcon className="size-[18px]" />
																	Restrictions
																</DropdownMenuItem>
																<DropdownMenuItem
																	onSelect={() => deferMenuAction(() => openInspector(user.id, "versions"))}
																>
																	<KeyIcon className="size-[18px]" />
																	Version Rules
																</DropdownMenuItem>
																<DropdownMenuItem
																	onSelect={() => deferMenuAction(() => openInspector(user.id, "profiles"))}
																>
																	<GameControllerIcon className="size-[18px]" />
																	Profiles &amp; Options
																</DropdownMenuItem>
																{canModerateUsers && <DropdownMenuSeparator />}
																{canModerateUsers && (
																	<DropdownMenuItem
																		onSelect={() => banMutation.mutate({ id: user.id, banned: !banned })}
																	>
																		<ShieldSlashIcon className="size-[18px]" />
																		{banned ? "Unban Account" : "Quick Ban"}
																	</DropdownMenuItem>
																)}
																{canModerateUsers && (
																	<DropdownMenuItem
																		onSelect={() => lockMutation.mutate({ id: user.id, locked: !locked })}
																	>
																		{locked ? (
																			<>
																				<LockSimpleOpenIcon className="size-[18px]" />
																				Unlock Cards
																			</>
																		) : (
																			<>
																				<LockSimpleIcon className="size-[18px]" />
																				Lock Cards
																			</>
																		)}
																	</DropdownMenuItem>
																)}
																{canDeleteUsers && (
																	<>
																		<DropdownMenuSeparator />
																		<DropdownMenuItem
																			variant="destructive"
																			onSelect={() => deferMenuAction(() => setDeletingUser(user))}
																		>
																			<TrashIcon className="size-[18px]" />
																			Delete User
																		</DropdownMenuItem>
																	</>
																)}
															</DropdownMenuContent>
														</DropdownMenu>
													</TableCell>
												</TableRow>
											)
										})
									)}
								</TableBody>
							</Table>
						)}
					</div>
				</div>

				<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
			</Body>

			<UserInspectorSheet
				userId={inspectedUserId}
				activeTab={inspectorTab}
				onTabChange={tab => {
					setInspectorTab(tab)
					if (tab !== "profiles") setInspectorGame(null)
				}}
				selectedGame={inspectorGame}
				onSelectGame={setInspectorGame}
				onClose={() => setInspectedUserId(null)}
			/>

			{/* Delete User Confirmation */}
			<AlertDialog open={!!deletingUser} onOpenChange={open => !open && setDeletingUser(null)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Delete user permanently?</AlertDialogTitle>
						<AlertDialogDescription>
							This permanently removes{" "}
							<span className="text-on-surface font-semibold">
								{deletingUser ? getUserLabel(deletingUser.username, deletingUser.id) : ""}
							</span>{" "}
							and cascades their cards, scores, and exclusively owned arcades.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							className="bg-error text-on-error hover:bg-error/90"
							disabled={deleteMutation.isPending}
							onClick={() => deletingUser && deleteMutation.mutate(deletingUser.id)}
						>
							{deleteMutation.isPending ? "Deleting..." : "Delete User"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			{/* Prune Inactive Dialog */}
			<Dialog open={pruneDialogOpen} onOpenChange={setPruneDialogOpen}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>Prune Inactive Accounts</DialogTitle>
						<DialogDescription>
							Standard member accounts with zero game profiles across Chunithm, Ongeki, maimai DX, Initial D, and
							Pop&apos;n Music.
						</DialogDescription>
					</DialogHeader>
					<div className="max-h-72 space-y-2 overflow-y-auto py-2">
						{prunePreviewQuery.isFetching ? (
							<p className="text-on-surface-variant text-xs">Scanning inactive accounts...</p>
						) : (prunePreviewQuery.data?.users?.length ?? 0) === 0 ? (
							<p className="text-on-surface-variant text-xs">No eligible inactive accounts found.</p>
						) : (
							prunePreviewQuery.data?.users.map(u => (
								<div
									key={u.id}
									className="bg-surface-container flex items-center justify-between gap-2 rounded-[12px] px-3 py-2 text-xs"
								>
									<div>
										<span className="text-on-surface font-semibold">{getUserLabel(u.username, u.id)}</span>{" "}
										<span className="text-on-surface-variant font-mono">#{u.id}</span>
									</div>
									<span className="text-on-surface-variant text-[11px]">
										{u.keychips.length} keychip{u.keychips.length === 1 ? "" : "s"}
									</span>
								</div>
							))
						)}
					</div>
					<DialogFooter>
						<Button variant="tonal" onClick={() => setPruneDialogOpen(false)}>
							Cancel
						</Button>
						<Button
							variant="destructive"
							disabled={
								pruneMutation.isPending ||
								prunePreviewQuery.isFetching ||
								(prunePreviewQuery.data?.users?.length ?? 0) === 0
							}
							onClick={() => {
								const ids = prunePreviewQuery.data?.users.map(u => u.id) ?? []
								if (ids.length > 0) pruneMutation.mutate(ids)
							}}
						>
							{pruneMutation.isPending
								? "Pruning..."
								: `Prune ${prunePreviewQuery.data?.users?.length ?? 0} Accounts`}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</Container>
	)
}

export default AdminUsers
