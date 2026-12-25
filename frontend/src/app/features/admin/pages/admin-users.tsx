import { useMemo, useRef, useState } from "react"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
	BinaryIcon,
	BuildingsIcon,
	CaretUpDownIcon,
	CreditCardIcon,
	DotsThreeVerticalIcon,
	KeyIcon,
	LockSimpleIcon,
	LockSimpleOpenIcon,
	PasswordIcon,
	PencilSimpleIcon,
	ProhibitIcon,
	ShieldCheckIcon,
	ShieldSlashIcon,
	ShieldWarningIcon,
	ShuffleIcon,
	TrashIcon,
	XIcon
} from "@phosphor-icons/react"
import { useSearchParams } from "react-router-dom"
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
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList
} from "@/app/shared/components/ui/command"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger
} from "@/app/shared/components/ui/dialog"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from "@/app/shared/components/ui/dropdown-menu"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/shared/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { MenuRadioIndicator } from "@/app/shared/components/ui/selection-radio"
import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/shared/components/ui/tabs"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportTable } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container } from "@/app/shared/pages/layout/layout"
import { UserRole } from "@/app/shared/types"
import { DIANA_ROLE_SLUGS } from "@/app/shared/utils/rbac"
import { api, cn } from "@/app/shared/utils"

import { AdminGameProfiles } from "../components/admin-game-profiles"
import { AdminUserAccess } from "../components/admin-user-access"
import { AdminVersionPermissions } from "../components/admin-version-permissions"
import { InlineRolePicker } from "../components/inline-role-picker"
import { KeychipGenerator } from "../components/keychip-generator"
import { useAdminRoles, useHasCapability } from "../hooks"

type UserWithDetails = {
	id: number
	username: string | null
	email: string | null
	permissions: number
	isBanned?: boolean
	roles?: string[]
	maxRank?: number
	created_date: string | null
	last_login_date: string | null
	suspend_expire_time: string | null
	cards: {
		id: number
		user: number
		access_code: string
		created_date: string
		is_locked: boolean
		is_banned: boolean
	}[]
	arcades: {
		user: number
		id: number
		name: string | null
		nickname: string | null
		machineId: number | null
		serial: string | null
		pcbid: string | null
	}[]
	gameUsernames: {
		chunithm: string | null
		ongeki: string | null
		maimaidx: string | null
	}
	versionPermissionCount?: number
}

type SortOrder = "id_desc" | "id_asc" | "created_desc" | "created_asc"
type ArcadeLookup = {
	id: number
	name: string | null
	nickname: string | null
	serial: string
	ownerUser: number | null
	ownerUsername: string | null
}

const getUserLabel = (username: string | null, id: number) => username || `User #${id}`

const getGameUsernameSummary = (gameUsernames: UserWithDetails["gameUsernames"]) =>
	[
		gameUsernames.chunithm && `CHUNITHM: ${gameUsernames.chunithm}`,
		gameUsernames.ongeki && `ONGEKI: ${gameUsernames.ongeki}`,
		gameUsernames.maimaidx && `maimai: ${gameUsernames.maimaidx}`
	]
		.filter(Boolean)
		.join(" · ")

const normalizeSearchText = (value: string) => value.normalize("NFKC").toLocaleLowerCase()

const commandFilter = (value: string, search: string) =>
	normalizeSearchText(value).includes(normalizeSearchText(search)) ? 1 : 0

const getArcadeLabel = (arcade: { id: number; name: string | null; nickname: string | null }) =>
	arcade.nickname || arcade.name || `Arcade #${arcade.id}`

const getArcadeCommandValue = (arcade: ArcadeLookup) =>
	`${arcade.serial} ${arcade.name ?? ""} ${arcade.nickname ?? ""} ${arcade.ownerUsername ?? ""}`.trim()

const getUserCommandValue = (user: UserWithDetails) =>
	`${user.username ?? ""} ${user.id} ${user.gameUsernames.chunithm ?? ""} ${user.gameUsernames.ongeki ?? ""} ${user.gameUsernames.maimaidx ?? ""}`.trim()

const AdminUsers = () => {
	const [searchParams, setSearchParams] = useSearchParams()
	const searchQuery = searchParams.get("search") || ""
	const roleFilter = searchParams.get("role") || "all"
	const rawSort = searchParams.get("sort")
	const sortOrder: SortOrder =
		rawSort === "id_asc" || rawSort === "created_desc" || rawSort === "created_asc" ? rawSort : "id_desc"

	const queryClient = useQueryClient()
	const [editingUser, setEditingUser] = useState<UserWithDetails | null>(null)
	const [deletingUser, setDeletingUser] = useState<UserWithDetails | null>(null)
	const [pruneDialogOpen, setPruneDialogOpen] = useState(false)
	const [keychipGeneratorOpen, setKeychipGeneratorOpen] = useState(false)
	const [pcbidGeneratorOpen, setPcbidGeneratorOpen] = useState(false)
	const [pcbidForm, setPcbidForm] = useState({ userId: "", pcbid: "" })
	const [ownerDialogOpen, setOwnerDialogOpen] = useState(false)
	const [ownerConfirmOpen, setOwnerConfirmOpen] = useState(false)
	const [serialSearch, setSerialSearch] = useState("")
	const [arcadeLookup, setArcadeLookup] = useState<ArcadeLookup | null>(null)
	const [selectedOwnerId, setSelectedOwnerId] = useState("")
	const [serialPickerOpen, setSerialPickerOpen] = useState(false)
	const [ownerPickerOpen, setOwnerPickerOpen] = useState(false)
	const ownerDialogContentRef = useRef<HTMLDivElement>(null)

	const canEditUsers = useHasCapability("users.edit")
	const canModerateUsers = useHasCapability("users.moderate")
	const canDeleteUsers = useHasCapability("users.delete")
	const canManageArcades = useHasCapability("arcades.manage")
	const canReadArcades = useHasCapability("arcades.read")

	const [editForm, setEditForm] = useState({
		username: "",
		email: ""
	})
	const [serialEdits, setSerialEdits] = useState<Record<number, string>>({})
	const [pcbidEdits, setPcbidEdits] = useState<Record<number, string>>({})

	const { data, isLoading } = useQuery({
		queryKey: ["admin", "users"],
		queryFn: async () => {
			const res = await api.admin.users.$get()
			if (!res.ok) throw new Error("Failed to fetch users")
			return await res.json()
		}
	})

	const { data: allRoles = [] } = useAdminRoles()

	const { data: arcadeData } = useQuery({
		queryKey: ["admin", "arcades"],
		enabled: canReadArcades,
		queryFn: async () => {
			const res = await api.admin.arcades.$get()
			if (!res.ok) throw new Error("Failed to fetch arcades")
			return await res.json()
		}
	})

	const allUsers = useMemo(() => (data?.users as unknown as UserWithDetails[]) || [], [data])
	const generatePcbid = () => {
		const bytes = new Uint8Array(16)
		crypto.getRandomValues(bytes)
		const formatVariant = bytes[0] & 1
		const randomPart = Array.from(bytes.subarray(1), byte => (byte & 0x0f).toString(16)).join("")
		return `0120${formatVariant}${randomPart}`.toUpperCase()
	}
	const availableArcades = useMemo(
		() => (arcadeData as unknown as { arcades?: ArcadeLookup[] } | undefined)?.arcades ?? [],
		[arcadeData]
	)

	const filteredUsers = useMemo(() => {
		let list = allUsers
		if (roleFilter !== "all") {
			list = list.filter(u => {
				const roles = u.roles && u.roles.length > 0 ? u.roles : [u.permissions === UserRole.Admin ? "admin" : "member"]
				return roles.includes(roleFilter)
			})
		}
		if (!searchQuery.trim()) return list
		const query = searchQuery.trim().toLowerCase()
		return list.filter(
			u =>
				(u.username && u.username.toLowerCase().includes(query)) ||
				(u.email && u.email.toLowerCase().includes(query)) ||
				u.id.toString().includes(query)
		)
	}, [allUsers, roleFilter, searchQuery])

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
	} = usePagination(sortedUsers, pageSize, [searchQuery, roleFilter, sortOrder])

	const searchItems = useMemo(() => {
		return allUsers.map(u => ({
			id: u.id,
			title: `${getUserLabel(u.username, u.id)} (ID ${u.id})`
		}))
	}, [allUsers])

	const setSearchParam = (key: string, value: string | null) => {
		setSearchParams(prev => {
			const next = new URLSearchParams(prev)
			if (value) next.set(key, value)
			else next.delete(key)
			return next
		})
	}

	const updateMutation = useMutation({
		mutationFn: async ({ id, data }: { id: number; data: typeof editForm }) => {
			const res = await api.admin.users[":id"].$put({
				param: { id: id.toString() },
				json: data
			})
			if (!res.ok) throw new Error("Failed to update user")
			return await res.json()
		},
		onSuccess: () => {
			toast.success("User updated successfully")
			setEditingUser(null)
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: () => {
			toast.error("Failed to update user")
		}
	})

	const updateMachineSerialMutation = useMutation({
		mutationFn: async ({ arcadeId, machineId, serial }: { arcadeId: number; machineId: number; serial: string }) => {
			const res = await api.admin.arcades[":id"].machine[":machineId"].$put({
				param: { id: arcadeId.toString(), machineId: machineId.toString() },
				json: { serial }
			})
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to update PCBID/keychip serial")
			}
			return await res.json()
		},
		onSuccess: result => {
			toast.success(`Serial updated to ${result.serial}`)
			setEditingUser(current =>
				current
					? {
							...current,
							arcades: current.arcades.map(arcade =>
								arcade.machineId === result.machineId ? { ...arcade, serial: result.serial } : arcade
							)
						}
					: current
			)
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => toast.error(error instanceof Error ? error.message : "Failed to update PCBID/keychip serial")
	})

	const updateMachinePcbidMutation = useMutation({
		mutationFn: async ({ arcadeId, machineId, pcbid }: { arcadeId: number; machineId: number; pcbid: string }) => {
			const res = await api.admin.arcades[":id"].machine[":machineId"].pcbid.$put({
				param: { id: arcadeId.toString(), machineId: machineId.toString() },
				json: { pcbid }
			})
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to update machine PCBID")
			}
			return await res.json()
		},
		onSuccess: result => {
			toast.success(`PCBID updated to ${result.pcbid}`)
			setEditingUser(current =>
				current
					? {
							...current,
							arcades: current.arcades.map(arcade =>
								arcade.machineId === result.machineId ? { ...arcade, pcbid: result.pcbid } : arcade
							)
						}
					: current
			)
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => toast.error(error instanceof Error ? error.message : "Failed to update machine PCBID")
	})

	const generatePcbidMutation = useMutation({
		mutationFn: async (payload: { userId: number; pcbid: string }) => {
			const res = await api.admin.users.pcbid.generate.$post({ json: payload })
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to generate PCBID")
			}
			return await res.json()
		},
		onSuccess: result => {
			toast.success(`PCBID generated: ${result.pcbid}`)
			setPcbidGeneratorOpen(false)
			setPcbidForm({ userId: "", pcbid: "" })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => toast.error(error instanceof Error ? error.message : "Failed to generate PCBID")
	})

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
			toast.success(variables.banned ? "User banned successfully" : "User unbanned successfully")
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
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
			toast.success(variables.locked ? "Account locked successfully" : "Account unlocked successfully")
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: () => toast.error("Failed to update lock status")
	})

	const ownerMutation = useMutation({
		mutationFn: async ({ arcadeId, userId }: { arcadeId: number; userId: number }) => {
			const res = await api.admin.arcades[":id"].owner.$post({
				param: { id: arcadeId.toString() },
				json: { userId }
			})
			if (!res.ok) {
				const errorBody = (await res.json().catch(() => null)) as { error?: string; message?: string } | null
				throw new Error(errorBody?.error || errorBody?.message || "Failed to reassign arcade owner")
			}
			return await res.json()
		},
		onSuccess: result => {
			toast.success(`Arcade reassigned to ${result.username || `user #${result.userId}`}`)
			setOwnerConfirmOpen(false)
			setOwnerDialogOpen(false)
			setSerialPickerOpen(false)
			setOwnerPickerOpen(false)
			setArcadeLookup(null)
			setSerialSearch("")
			setSelectedOwnerId("")
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => toast.error(error instanceof Error ? error.message : "Failed to reassign arcade owner")
	})

	const selectArcade = (serial: string) => {
		setSerialSearch(serial)
		setArcadeLookup(availableArcades.find(arcade => arcade.serial === serial) ?? null)
		setSelectedOwnerId("")
	}

	const openOwnerDialog = () => {
		setSelectedOwnerId("")
		setSerialPickerOpen(false)
		setOwnerPickerOpen(false)
		setOwnerDialogOpen(true)
	}

	const deleteMutation = useMutation({
		mutationFn: async (id: number) => {
			const res = await api.admin.users[":id"].$delete({
				param: { id: id.toString() }
			})
			if (!res.ok) throw new Error("Failed to delete user")
			return await res.json()
		},
		onSuccess: () => {
			toast.success("User cascade deleted successfully")
			setDeletingUser(null)
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: () => {
			toast.error("Failed to delete user")
		}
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

	const [editTab, setEditTab] = useState<"account" | "access" | "profiles" | "permissions">("account")

	const openEditModal = (
		user: UserWithDetails,
		initialTab: "account" | "access" | "profiles" | "permissions" = "account"
	) => {
		setEditTab(initialTab)
		setEditingUser(user)
		setSerialEdits(
			Object.fromEntries(
				user.arcades.filter(arcade => arcade.machineId !== null).map(arcade => [arcade.machineId, arcade.serial ?? ""])
			)
		)
		setPcbidEdits(
			Object.fromEntries(
				user.arcades.filter(arcade => arcade.machineId !== null).map(arcade => [arcade.machineId, arcade.pcbid ?? ""])
			)
		)
		setEditForm({
			username: user.username ?? "",
			email: user.email ?? ""
		})
	}

	const deferMenuAction = (action: () => void) => {
		window.setTimeout(action, 0)
	}

	const handleEditSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		if (!editingUser) return
		updateMutation.mutate({ id: editingUser.id, data: editForm })
	}

	const formatDate = (dateStr: string | null, emptyLabel = "Never") => {
		if (!dateStr || dateStr === "0000-00-00 00:00:00") return emptyLabel
		const parsed = new Date(dateStr)
		if (Number.isNaN(parsed.getTime())) return emptyLabel
		return parsed.toLocaleDateString(undefined, {
			month: "short",
			day: "numeric",
			year: "numeric"
		})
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

	const isUserBanned = (user: UserWithDetails) =>
		Boolean(user.isBanned) || (user.cards.length > 0 && user.cards.some(c => c.is_banned))
	const isLocked = (cards: UserWithDetails["cards"]) => cards.length > 0 && cards.some(c => c.is_locked)
	const openPcbidGenerator = () => {
		setPcbidForm({ userId: allUsers[0]?.id.toString() ?? "", pcbid: generatePcbid() })
		setPcbidGeneratorOpen(true)
	}

	return (
		<Container>
			<Header
				title="User Management"
				searchProps={{
					items: searchItems,
					onSelect: (_, item) => setSearchParam("search", item ? item.id.toString() : null),
					placeholder: "Search users...",
					emptyMessage: "No users found.",
					groupLabel: "Users"
				}}
			/>
			<Body size="wide" className="gap-3.5">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5">
					<div className="flex flex-wrap items-center gap-2">
						<Select value={sortOrder} onValueChange={value => setSearchParam("sort", value)}>
							<SelectTrigger size="sm" className="h-9 w-[176px] rounded-full text-xs">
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
							<SelectTrigger size="sm" className="h-9 w-[148px] rounded-full text-xs">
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
						{canManageArcades && (
							<Dialog open={keychipGeneratorOpen} onOpenChange={setKeychipGeneratorOpen}>
								<DialogTrigger asChild>
									<Button variant="tonal" size="sm" className="h-9 text-xs">
										<PasswordIcon className="size-4" />
										Generate Keychip
									</Button>
								</DialogTrigger>
								<DialogContent className="sm:max-w-md">
									<DialogHeader>
										<DialogTitle>Keychip Generator</DialogTitle>
										<DialogDescription>Create and register a new cabinet keychip.</DialogDescription>
									</DialogHeader>
									<div className="pt-2">
										<KeychipGenerator />
									</div>
								</DialogContent>
							</Dialog>
						)}
						{canManageArcades && (
							<Dialog open={pcbidGeneratorOpen} onOpenChange={setPcbidGeneratorOpen}>
								<DialogTrigger asChild>
									<Button variant="tonal" size="sm" className="h-9 text-xs" onClick={openPcbidGenerator}>
										<BinaryIcon className="size-4" />
										Generate PCBID
									</Button>
								</DialogTrigger>
								<DialogContent className="sm:max-w-md">
								<DialogHeader>
									<DialogTitle>PCBID Generator</DialogTitle>
									<DialogDescription>Update the selected user&apos;s existing machine PCBID.</DialogDescription>
								</DialogHeader>
								<form
									className="space-y-4 pt-2"
									onSubmit={event => {
										event.preventDefault()
										if (!pcbidForm.userId || !pcbidForm.pcbid) return
										generatePcbidMutation.mutate({
											userId: Number(pcbidForm.userId),
											pcbid: pcbidForm.pcbid
										})
									}}
								>
									<div className="space-y-1.5">
										<Label htmlFor="pcbid-user" className="text-muted-foreground text-xs font-medium">
											User
										</Label>
										<Select
											value={pcbidForm.userId}
											onValueChange={userId => setPcbidForm(current => ({ ...current, userId }))}
										>
											<SelectTrigger id="pcbid-user" className="w-full">
												<SelectValue placeholder="Select a user" />
											</SelectTrigger>
											<SelectContent>
												{allUsers.map(user => (
													<SelectItem key={user.id} value={user.id.toString()}>
														{getUserLabel(user.username, user.id)} (ID {user.id})
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
									<div className="space-y-1.5">
										<Label htmlFor="generated-pcbid" className="text-muted-foreground text-xs font-medium">
											PCBID
										</Label>
										<div className="flex gap-2">
											<Input
												id="generated-pcbid"
												value={pcbidForm.pcbid}
												onChange={event =>
													setPcbidForm(current => ({
														...current,
														pcbid: event.target.value
															.toUpperCase()
															.replace(/[^0-9A-F]/g, "")
															.slice(0, 20)
													}))
												}
												className="font-mono"
											/>
											<Button
												type="button"
												variant="tonal"
												className="shrink-0"
												onClick={() => setPcbidForm(current => ({ ...current, pcbid: generatePcbid() }))}
											>
												<ShuffleIcon className="size-4" />
												Random
											</Button>
										</div>
										<p className="text-muted-foreground text-xs">20 hex characters, starting with 0120.</p>
									</div>
									<Button
										type="submit"
										disabled={generatePcbidMutation.isPending || !pcbidForm.userId || pcbidForm.pcbid.length !== 20}
										className="w-full"
									>
										{generatePcbidMutation.isPending ? "Generating..." : "Generate PCBID"}
									</Button>
								</form>
							</DialogContent>
						</Dialog>
						)}
						<Dialog
							open={ownerDialogOpen}
							onOpenChange={open => {
								setOwnerDialogOpen(open)
								if (!open) {
									setOwnerConfirmOpen(false)
									setSerialPickerOpen(false)
									setOwnerPickerOpen(false)
								}
							}}
						>
							<DialogContent ref={ownerDialogContentRef} className="sm:max-w-lg">
								<DialogHeader>
									<DialogTitle>Transfer Arcade Ownership</DialogTitle>
									<DialogDescription>Find an arcade by its exact PCBID or keychip serial.</DialogDescription>
								</DialogHeader>
								<div className="space-y-4 pt-2">
									<Popover modal={false} open={serialPickerOpen} onOpenChange={setSerialPickerOpen}>
										<PopoverTrigger asChild>
											<Button
												variant="outline"
												role="combobox"
												aria-expanded={serialPickerOpen}
												className="w-full justify-between font-normal"
											>
												<span className="truncate font-mono text-xs">
													{serialSearch || "Select PCBID / keychip serial"}
												</span>
												<CaretUpDownIcon weight="bold" className="text-muted-foreground size-4 shrink-0" />
											</Button>
										</PopoverTrigger>
										<PopoverContent
											container={ownerDialogContentRef.current}
											className="w-[var(--radix-popover-trigger-width)] p-0"
										>
											<Command
												defaultValue={arcadeLookup ? getArcadeCommandValue(arcadeLookup) : undefined}
												filter={commandFilter}
											>
												<CommandInput autoFocus placeholder="Search serials or arcades..." />
												<CommandList className="max-h-64 overflow-y-auto">
													<CommandEmpty>No matching arcade found.</CommandEmpty>
													<CommandGroup>
														{availableArcades.map(arcade => {
															const isSelected = arcadeLookup?.serial === arcade.serial && arcadeLookup?.id === arcade.id
															return (
																<CommandItem
																	key={`${arcade.id}-${arcade.serial}`}
																	value={getArcadeCommandValue(arcade)}
																	className={cn(
																		"group/menu-item cursor-pointer justify-between gap-2",
																		isSelected && "font-semibold"
																	)}
																	onSelect={() => {
																		selectArcade(arcade.serial)
																		setSerialPickerOpen(false)
																	}}
																>
																	<div className="flex min-w-0 flex-1 flex-col">
																		<span className="font-mono text-xs">{arcade.serial}</span>
																		<span className="text-muted-foreground truncate text-xs font-normal">
																			{getArcadeLabel(arcade)} ·{" "}
																			{arcade.ownerUsername ? `Owner: ${arcade.ownerUsername}` : "No owner"}
																		</span>
																	</div>
																	<MenuRadioIndicator selected={isSelected} />
																</CommandItem>
															)
														})}
													</CommandGroup>
												</CommandList>
											</Command>
										</PopoverContent>
									</Popover>
									{arcadeLookup && (
										<div className="bg-surface-container grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5 rounded-[20px] p-4 text-sm">
											<span className="text-muted-foreground text-xs">Arcade</span>
											<span className="truncate font-medium">{getArcadeLabel(arcadeLookup)}</span>
											<span className="text-muted-foreground text-xs">Serial</span>
											<span className="truncate font-mono text-xs">{arcadeLookup.serial}</span>
											<span className="text-muted-foreground text-xs">Current owner</span>
											<span className="truncate text-xs">
												{arcadeLookup.ownerUser
													? `${getUserLabel(arcadeLookup.ownerUsername, arcadeLookup.ownerUser)} · ID ${arcadeLookup.ownerUser}`
													: "None"}
											</span>
											<span className="text-muted-foreground text-xs">New owner</span>
											<span>
												<Popover open={ownerPickerOpen} onOpenChange={setOwnerPickerOpen} modal={false}>
													<PopoverTrigger asChild>
														<Button
															variant="outline"
															size="sm"
															role="combobox"
															aria-expanded={ownerPickerOpen}
															className="w-full justify-between font-normal"
														>
															<span className="truncate">
																{selectedOwnerId
																	? getUserLabel(
																			allUsers.find(user => user.id.toString() === selectedOwnerId)?.username ?? null,
																			Number(selectedOwnerId)
																		)
																	: "Select intended owner"}
															</span>
															<CaretUpDownIcon weight="bold" className="text-muted-foreground size-4 shrink-0" />
														</Button>
													</PopoverTrigger>
													<PopoverContent
														align="end"
														container={ownerDialogContentRef.current}
														className="w-[var(--radix-popover-trigger-width)] p-0"
													>
														<Command
															defaultValue={(() => {
																const selectedUser = allUsers.find(user => user.id.toString() === selectedOwnerId)
																return selectedUser ? getUserCommandValue(selectedUser) : undefined
															})()}
															filter={commandFilter}
														>
															<CommandInput autoFocus placeholder="Search usernames or player names..." />
															<CommandList className="max-h-64 overflow-y-auto">
																<CommandEmpty>No matching user found.</CommandEmpty>
																<CommandGroup>
																	{allUsers.map(user => {
																		const isSelected = selectedOwnerId === user.id.toString()
																		return (
																			<CommandItem
																				key={user.id}
																				value={getUserCommandValue(user)}
																				className={cn(
																					"group/menu-item cursor-pointer justify-between gap-2",
																					isSelected && "font-semibold"
																				)}
																				onSelect={() => {
																					setSelectedOwnerId(user.id.toString())
																					setOwnerPickerOpen(false)
																				}}
																			>
																				<div className="flex min-w-0 flex-1 flex-col">
																					<span>
																						{getUserLabel(user.username, user.id)} (ID {user.id})
																					</span>
																					<span className="text-muted-foreground truncate text-xs font-normal">
																						{getGameUsernameSummary(user.gameUsernames) || "No game usernames"}
																					</span>
																				</div>
																				<MenuRadioIndicator selected={isSelected} />
																			</CommandItem>
																		)
																	})}
																</CommandGroup>
															</CommandList>
														</Command>
													</PopoverContent>
												</Popover>
											</span>
											<div className="col-span-2 pt-1">
												{ownerConfirmOpen ? (
													<div className="flex justify-end gap-2">
														<Button
															variant="outline"
															size="sm"
															onClick={() => setOwnerConfirmOpen(false)}
															disabled={ownerMutation.isPending}
														>
															Cancel
														</Button>
														<Button
															size="sm"
															disabled={ownerMutation.isPending || !arcadeLookup || !selectedOwnerId}
															onClick={() => {
																if (arcadeLookup && selectedOwnerId)
																	ownerMutation.mutate({ arcadeId: arcadeLookup.id, userId: Number(selectedOwnerId) })
															}}
														>
															{ownerMutation.isPending ? "Reassigning..." : "Reassign Owner"}
														</Button>
													</div>
												) : (
													<Button
														size="sm"
														className="w-full"
														disabled={!selectedOwnerId}
														onClick={() => setOwnerConfirmOpen(true)}
													>
														Confirm Reassignment
													</Button>
												)}
											</div>
										</div>
									)}
								</div>
							</DialogContent>
						</Dialog>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						{canManageArcades && (
							<Button variant="tonal" size="sm" className="h-9 text-xs" onClick={openOwnerDialog}>
								<ShuffleIcon className="size-4" />
								Transfer Arcade
							</Button>
						)}
						{canDeleteUsers && (
							<Button
								variant="tonal"
								size="sm"
								className="bg-error-container text-on-error-container hover:bg-error-container/85 h-9 text-xs"
								onClick={() => {
									setPruneDialogOpen(true)
									prunePreviewQuery.refetch()
								}}
							>
								<TrashIcon className="size-4" />
								Prune Inactive
							</Button>
						)}
						{searchQuery && (
							<div className="flex items-center gap-1.5">
								<span className="text-on-surface-variant text-xs tabular-nums">
									{sortedUsers.length} {sortedUsers.length === 1 ? "user" : "users"}
								</span>
								<Button
									variant="ghost"
									size="sm"
									className="h-9 px-3 text-xs"
									onClick={() => setSearchParam("search", null)}
								>
									<XIcon className="size-4" />
									Clear
								</Button>
							</div>
						)}
					</div>
				</div>

				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					{isLoading ? (
						<Table className="min-w-[1060px]">
							<TableHeader>
								<TableRow>
									<TableHead className="w-16">ID</TableHead>
									<TableHead>Username</TableHead>
									<TableHead>Ban Status</TableHead>
									<TableHead>Lock Status</TableHead>
									<TableHead>Role</TableHead>
									<TableHead>Created</TableHead>
									<TableHead>Last Active</TableHead>
									<TableHead>Arcades</TableHead>
									<TableHead>Cards</TableHead>
									<TableHead className="text-right">Actions</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{[...Array(6)].map((_, i) => (
									<TableRow key={i}>
										<TableCell>
											<Skeleton className="h-4 w-8" />
										</TableCell>
										<TableCell>
											<Skeleton className="h-4 w-28" />
										</TableCell>
										<TableCell>
											<Skeleton className="h-5 w-16" />
										</TableCell>
										<TableCell>
											<Skeleton className="h-5 w-16" />
										</TableCell>
										<TableCell>
											<Skeleton className="h-5 w-14" />
										</TableCell>
										<TableCell>
											<Skeleton className="h-4 w-24" />
										</TableCell>
										<TableCell>
											<Skeleton className="h-4 w-24" />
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
						<Table className="min-w-[1060px]">
							<TableHeader>
								<TableRow>
									<TableHead className="w-16">ID</TableHead>
									<TableHead>Username</TableHead>
									<TableHead>Ban Status</TableHead>
									<TableHead>Lock Status</TableHead>
									<TableHead>Role</TableHead>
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
										<TableCell colSpan={10} className="text-on-surface-variant py-10 text-center text-sm">
											No users found.
										</TableCell>
									</TableRow>
								) : (
									paginatedUsers.map(user => (
										<TableRow key={user.id}>
											<TableCell className="text-on-surface-variant font-mono text-xs tabular-nums">
												{user.id}
											</TableCell>
											<TableCell className="font-display text-on-surface text-sm font-semibold">
												{user.username || <span className="text-on-surface-variant font-normal">User #{user.id}</span>}
											</TableCell>
											<TableCell>
												{isUserBanned(user) ? (
													<Badge variant="destructive" className="h-5.5 gap-1 rounded-md px-2 text-[11px] font-bold">
														<ShieldSlashIcon className="size-3.5" />
														Banned
													</Badge>
												) : (
													<span className="text-on-surface-variant text-xs">Active</span>
												)}
											</TableCell>
											<TableCell>
												{isLocked(user.cards) ? (
													<Badge
														variant="secondary"
														className="bg-warning/15 text-warning h-5.5 gap-1 rounded-md px-2 text-[11px] font-bold"
													>
														<LockSimpleIcon className="size-3.5" />
														Locked
													</Badge>
												) : (
													<span className="text-on-surface-variant text-xs">Unlocked</span>
												)}
											</TableCell>
											<TableCell>
												<div className="flex flex-wrap items-center gap-1.5">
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
														onOpenFullAccess={() => openEditModal(user, "access")}
													/>
													{(user.versionPermissionCount ?? 0) > 0 && (
														<button
															type="button"
															onClick={() => openEditModal(user, "permissions")}
															className="focus-visible:ring-primary/50 rounded-md focus:outline-none focus-visible:ring-2"
															title="Manage version permissions"
														>
															<Badge
																variant="outline"
																className="hover:bg-surface-container-high h-5.5 cursor-pointer gap-1 rounded-md px-1.5 text-[11px] font-semibold tabular-nums transition-colors"
															>
																<KeyIcon className="size-3" />
																{user.versionPermissionCount}
															</Badge>
														</button>
													)}
												</div>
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
															<Button variant="tonal" size="sm" className="h-7 gap-1 px-2.5 text-xs tabular-nums">
																<BuildingsIcon className="size-3.5" />
																{user.arcades.length}
															</Button>
														</PopoverTrigger>
														<PopoverContent align="start" className="max-h-64 w-64 overflow-y-auto p-3.5">
															<div className="space-y-2">
																<h4 className="font-display text-on-surface text-xs font-semibold">Assigned Arcades</h4>
																<div className="space-y-1">
																	{user.arcades.map(a => (
																		<div
																			key={a.id}
																			className="text-on-surface-variant flex items-center gap-2 py-1.5 text-xs"
																		>
																			<BuildingsIcon className="size-3.5 shrink-0" />
																			<span className="truncate">{getArcadeLabel(a)}</span>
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
															<Button variant="tonal" size="sm" className="h-7 gap-1 px-2.5 text-xs tabular-nums">
																<CreditCardIcon className="size-3.5" />
																{user.cards.length}
															</Button>
														</PopoverTrigger>
														<PopoverContent align="start" className="max-h-64 w-56 overflow-y-auto p-3.5">
															<div className="space-y-2">
																<h4 className="font-display text-on-surface text-xs font-semibold">Aime Cards</h4>
																<div className="space-y-1">
																	{user.cards.map(c => (
																		<div
																			key={c.id}
																			className="text-on-surface-variant flex items-center gap-2 py-1.5 font-mono text-xs"
																		>
																			<CreditCardIcon className="size-3.5 shrink-0" />
																			<span>{c.access_code}</span>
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
														<DropdownMenuItem onSelect={() => deferMenuAction(() => openEditModal(user, "account"))}>
															<PencilSimpleIcon className="size-[18px]" />
															Account &amp; Profiles
														</DropdownMenuItem>
														<DropdownMenuItem onSelect={() => deferMenuAction(() => openEditModal(user, "access"))}>
															<ShieldCheckIcon className="size-[18px]" />
															Roles &amp; Access
														</DropdownMenuItem>
														<DropdownMenuItem onSelect={() => deferMenuAction(() => openEditModal(user, "permissions"))}>
															<KeyIcon className="size-[18px]" />
															Version Permissions
														</DropdownMenuItem>
														{canModerateUsers && (
															<DropdownMenuItem
																onSelect={() => banMutation.mutate({ id: user.id, banned: !isUserBanned(user) })}
															>
																<ProhibitIcon className="size-[18px]" />
																{isUserBanned(user) ? "Unban Account" : "Ban Account"}
															</DropdownMenuItem>
														)}
														{canModerateUsers && (
															<DropdownMenuItem
																onSelect={() => lockMutation.mutate({ id: user.id, locked: !isLocked(user.cards) })}
															>
																{isLocked(user.cards) ? (
																	<LockSimpleOpenIcon className="size-[18px]" />
																) : (
																	<LockSimpleIcon className="size-[18px]" />
																)}
																{isLocked(user.cards) ? "Unlock Account" : "Lock Account"}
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
									))
								)}
							</TableBody>
						</Table>
					)}
				</div>

				<div className="shrink-0">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>

			<Dialog open={!!editingUser} onOpenChange={open => !open && setEditingUser(null)}>
				<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl" onOpenAutoFocus={e => e.preventDefault()}>
					<DialogHeader>
						<DialogTitle>Edit User</DialogTitle>
						<DialogDescription>
							Manage account settings and game profiles for{" "}
							{editingUser ? getUserLabel(editingUser.username, editingUser.id) : ""}.
						</DialogDescription>
					</DialogHeader>

					<Tabs
						value={editTab}
						onValueChange={v => setEditTab(v as "account" | "access" | "profiles" | "permissions")}
						className="mt-2"
					>
						<TabsList className="w-full">
							<TabsTrigger value="account" className="flex-1">
								Account
							</TabsTrigger>
							<TabsTrigger value="access" className="flex-1">
								Roles &amp; Access
							</TabsTrigger>
							<TabsTrigger value="profiles" className="flex-1">
								Profiles
							</TabsTrigger>
							<TabsTrigger value="permissions" className="flex-1">
								Versions
							</TabsTrigger>
						</TabsList>

						<TabsContent value="account" className="mt-4">
							<form onSubmit={handleEditSubmit} className="space-y-4">
								{editingUser && (
									<div className="bg-surface-container grid grid-cols-2 gap-3 rounded-[16px] px-4 py-3 text-xs">
										<div>
											<div className="text-on-surface-variant text-[10px] font-semibold tracking-wider uppercase">
												Created
											</div>
											<div className="text-on-surface mt-0.5 font-semibold tabular-nums">
												{formatDateTime(editingUser.created_date) ?? "Unknown"}
											</div>
										</div>
										<div>
											<div className="text-on-surface-variant text-[10px] font-semibold tracking-wider uppercase">
												Last Active
											</div>
											<div className="text-on-surface mt-0.5 font-semibold tabular-nums">
												{formatDateTime(editingUser.last_login_date) ?? "Never"}
											</div>
										</div>
									</div>
								)}
								<div className="space-y-1.5">
									<Label htmlFor="username" className="text-muted-foreground text-xs font-medium">
										Username
									</Label>
									<Input
										id="username"
										value={editForm.username}
										disabled={!canEditUsers}
										onChange={e => setEditForm(prev => ({ ...prev, username: e.target.value }))}
										required
									/>
								</div>
								<div className="space-y-1.5">
									<Label className="text-on-surface-variant text-xs font-medium">PCBID / Keychip Serials</Label>
									{editingUser?.arcades.length ? (
										<div className="bg-surface-container max-h-56 space-y-3 overflow-y-auto rounded-[20px] p-4">
											{editingUser.arcades.map(arcade => (
												<div
													key={`${arcade.id}-${arcade.machineId ?? "none"}`}
													className="bg-surface-container-low space-y-2.5 rounded-[14px] p-3"
												>
													<div className="text-on-surface flex items-center gap-1.5 text-xs font-semibold">
														<BuildingsIcon className="text-on-surface-variant size-4 shrink-0" />
														<span className="truncate">{getArcadeLabel(arcade)}</span>
													</div>
													{arcade.machineId !== null ? (
														<div className="space-y-2">
															<div className="space-y-1">
																<Label className="text-on-surface-variant text-[11px]">PCBID</Label>
																<div className="flex items-center gap-2">
																	<Input
																		value={pcbidEdits[arcade.machineId] ?? ""}
																		onChange={event =>
																			setPcbidEdits(current => ({
																				...current,
																				[arcade.machineId as number]: event.target.value
																			}))
																		}
																		className="h-9 font-mono text-xs"
																		placeholder="PCBID"
																	/>
																	<Button
																		type="button"
																		variant="tonal"
																		size="sm"
																		className="h-9 w-28 shrink-0 text-xs"
																		disabled={
																			updateMachinePcbidMutation.isPending ||
																			pcbidEdits[arcade.machineId] === (arcade.pcbid ?? "")
																		}
																		onClick={() =>
																			updateMachinePcbidMutation.mutate({
																				arcadeId: arcade.id,
																				machineId: arcade.machineId as number,
																				pcbid: pcbidEdits[arcade.machineId as number]
																			})
																		}
																	>
																		Save PCBID
																	</Button>
																</div>
															</div>
															<div className="space-y-1">
																<Label className="text-on-surface-variant text-[11px]">Machine Serial</Label>
																<div className="flex items-center gap-2">
																	<Input
																		value={serialEdits[arcade.machineId] ?? ""}
																		onChange={event =>
																			setSerialEdits(current => ({
																				...current,
																				[arcade.machineId as number]: event.target.value
																			}))
																		}
																		className="h-9 font-mono text-xs"
																		placeholder="Machine Serial"
																	/>
																	<Button
																		type="button"
																		variant="tonal"
																		size="sm"
																		className="h-9 w-28 shrink-0 text-xs"
																		disabled={
																			updateMachineSerialMutation.isPending ||
																			!serialEdits[arcade.machineId] ||
																			serialEdits[arcade.machineId] === arcade.serial
																		}
																		onClick={() =>
																			updateMachineSerialMutation.mutate({
																				arcadeId: arcade.id,
																				machineId: arcade.machineId as number,
																				serial: serialEdits[arcade.machineId as number]
																			})
																		}
																	>
																		Save Serial
																	</Button>
																</div>
															</div>
														</div>
													) : (
														<span className="text-on-surface-variant text-xs">No PCBID or keychip serial assigned</span>
													)}
												</div>
											))}
										</div>
									) : (
										<p className="text-on-surface-variant text-xs">No arcades assigned.</p>
									)}
								</div>
								<div className="flex justify-end gap-2 pt-2">
									<Button type="button" variant="tonal" size="sm" onClick={() => setEditingUser(null)}>
										Close
									</Button>
									{canEditUsers && (
										<Button type="submit" size="sm" disabled={updateMutation.isPending}>
											{updateMutation.isPending ? "Saving..." : "Save Changes"}
										</Button>
									)}
								</div>
							</form>
						</TabsContent>

						<TabsContent value="access" className="mt-4">
							{editingUser && <AdminUserAccess userId={editingUser.id} />}
						</TabsContent>

						<TabsContent value="profiles" className="mt-4">
							{editingUser && <AdminGameProfiles userId={editingUser.id} />}
						</TabsContent>

						<TabsContent value="permissions" className="mt-4">
							{editingUser && <AdminVersionPermissions userId={editingUser.id} />}
						</TabsContent>
					</Tabs>
				</DialogContent>
			</Dialog>

			<AlertDialog open={pruneDialogOpen} onOpenChange={setPruneDialogOpen}>
				<AlertDialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
					<AlertDialogHeader>
						<AlertDialogTitle className="text-destructive flex items-center gap-2">
							<ShieldWarningIcon className="size-[18px]" />
							Prune Inactive Users
						</AlertDialogTitle>
						<AlertDialogDescription>
							This permanently deletes users with no CHUNITHM, ONGEKI, or maimai player name. Review the deletion chain
							below before confirming.
						</AlertDialogDescription>
					</AlertDialogHeader>
					{prunePreviewQuery.isFetching ? (
						<div className="text-muted-foreground py-8 text-center text-sm">Building deletion preview...</div>
					) : prunePreviewQuery.isError ? (
						<div className="text-destructive py-8 text-center text-sm">Failed to build deletion preview.</div>
					) : prunePreviewQuery.data?.users.length ? (
						<div className="space-y-3">
							<div className="text-foreground text-sm font-medium tabular-nums">
								{prunePreviewQuery.data.total} user{prunePreviewQuery.data.total === 1 ? "" : "s"} will be deleted
							</div>
							<div className="bg-surface-container max-h-80 space-y-3 overflow-y-auto rounded-[20px] p-4">
								{prunePreviewQuery.data.users.map(user => (
									<div key={user.id} className="bg-surface-container-low space-y-1 rounded-[14px] p-3">
										<div className="text-sm font-medium">
											{getUserLabel(user.username, user.id)} (ID {user.id})
										</div>
										<div className="text-muted-foreground text-xs">Deletion chain:</div>
										<ul className="text-muted-foreground list-inside list-disc text-xs">
											<li>User account and authentication data</li>
											{user.linkedData.map(item => (
												<li key={item.table}>
													{item.table} ({item.count} row{item.count === 1 ? "" : "s"})
												</li>
											))}
											{user.keychips.length > 0 ? (
												user.keychips.map(keychip => (
													<li key={keychip.serial}>
														Keychip {keychip.serial} and its owned arcade
														{keychip.arcadeName ? ` (${keychip.arcadeName})` : ""}
													</li>
												))
											) : (
												<li>No owned keychip</li>
											)}
											<li>Final aime_user record</li>
										</ul>
									</div>
								))}
							</div>
						</div>
					) : (
						<div className="bg-surface-container text-on-surface-variant rounded-[20px] p-6 text-center text-sm">
							No inactive users found.
						</div>
					)}
					<AlertDialogFooter>
						<AlertDialogCancel disabled={pruneMutation.isPending}>Cancel</AlertDialogCancel>
						<AlertDialogAction
							className="bg-destructive hover:bg-destructive/90 text-white"
							disabled={pruneMutation.isPending || !prunePreviewQuery.data?.users.length}
							onClick={event => {
								event.preventDefault()
								const users = prunePreviewQuery.data?.users ?? []
								if (users.length) pruneMutation.mutate(users.map(user => user.id))
							}}
						>
							{pruneMutation.isPending ? "Pruning..." : "Confirm Prune"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			<AlertDialog open={!!deletingUser} onOpenChange={open => !open && setDeletingUser(null)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle className="text-destructive flex items-center gap-2">
							<ShieldWarningIcon className="size-[18px]" />
							Cascade Delete User
						</AlertDialogTitle>
						<AlertDialogDescription>
							Permanently delete{" "}
							<strong className="text-foreground">
								{deletingUser ? getUserLabel(deletingUser.username, deletingUser.id) : ""}
							</strong>
							? This action cannot be undone.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<div className="bg-error-container/50 text-on-surface-variant rounded-[20px] p-4 text-xs">
						<p className="text-on-surface mb-1.5 font-semibold">This will irrevocably remove:</p>
						<ul className="list-inside list-disc space-y-1">
							<li>User account and authentication data</li>
							<li>All registered Aime cards</li>
							<li>All arcade ownerships</li>
							<li>All associated gameplay data, profiles, and scores</li>
						</ul>
					</div>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
						<AlertDialogAction
							className="bg-destructive hover:bg-destructive/90 text-white"
							disabled={deleteMutation.isPending}
							onClick={e => {
								e.preventDefault()
								if (deletingUser) deleteMutation.mutate(deletingUser.id)
							}}
						>
							{deleteMutation.isPending ? "Deleting..." : "Delete User"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</Container>
	)
}

export default AdminUsers
