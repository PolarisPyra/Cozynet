import { useMemo, useState } from "react"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
	ArrowsLeftRightIcon,
	BinaryIcon,
	BuildingsIcon,
	MagnifyingGlassIcon,
	PasswordIcon,
	ShuffleIcon,
	SlidersHorizontalIcon,
	XIcon
} from "@phosphor-icons/react"
import { toast } from "sonner"

import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger
} from "@/app/shared/components/ui/dialog"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportTable } from "@/app/shared/hooks/use-viewport-layout"
import { Body, Container } from "@/app/shared/pages/layout/layout"
import { api } from "@/app/shared/utils"

import { ArcadeRulesDialog } from "../components/arcade-rules-dialog"
import { KeychipGenerator } from "../components/keychip-generator"
import { type AdminArcadeRecord, useAdminArcades, useHasCapability } from "../hooks"
import { type UserWithDetails, getArcadeLabel, getUserLabel } from "../types"

type RulesFilter = "all" | "with_rules" | "version_rules" | "without_rules"
type StatusFilter = "all" | "normal" | "disabled" | "rom_capped"
type AssignmentFilter = "all" | "assigned" | "unassigned" | "has_pcbid" | "no_pcbid"

const generatePcbid = () => {
	const bytes = new Uint8Array(16)
	crypto.getRandomValues(bytes)
	const formatVariant = bytes[0] & 1
	const randomPart = Array.from(bytes.subarray(1), byte => (byte & 0x0f).toString(16)).join("")
	return `0120${formatVariant}${randomPart}`.toUpperCase()
}

const AdminArcades = () => {
	const queryClient = useQueryClient()
	const canManageArcades = useHasCapability("arcades.manage")
	const canReadUsers = useHasCapability("users.read")

	const { data: arcades = [], isLoading, error } = useAdminArcades(true)
	const { data: usersData } = useQuery({
		queryKey: ["admin", "users"],
		enabled: canReadUsers && canManageArcades,
		queryFn: async () => {
			const res = await api.admin.users.$get()
			if (!res.ok) throw new Error("Failed to fetch users")
			return await res.json()
		}
	})
	const allUsers = useMemo(() => (usersData?.users as unknown as UserWithDetails[]) || [], [usersData])

	const [search, setSearch] = useState("")
	const [rulesFilter, setRulesFilter] = useState<RulesFilter>("all")
	const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
	const [assignmentFilter, setAssignmentFilter] = useState<AssignmentFilter>("all")
	const [selectedArcadeId, setSelectedArcadeId] = useState<number | null>(null)
	const [selectedMachineId, setSelectedMachineId] = useState<number | null>(null)
	const [keychipOpen, setKeychipOpen] = useState(false)
	const [pcbidOpen, setPcbidOpen] = useState(false)
	const [pcbidForm, setPcbidForm] = useState({ userId: "", pcbid: "" })
	const [transferArcade, setTransferArcade] = useState<AdminArcadeRecord | null>(null)
	const [transferUserId, setTransferUserId] = useState("")

	const activeArcade = useMemo(
		() => arcades.find(a => a.id === selectedArcadeId && a.machineId === selectedMachineId) ?? null,
		[arcades, selectedArcadeId, selectedMachineId]
	)

	const hasActiveFilters =
		search.trim().length > 0 || rulesFilter !== "all" || statusFilter !== "all" || assignmentFilter !== "all"

	const resetFilters = () => {
		setSearch("")
		setRulesFilter("all")
		setStatusFilter("all")
		setAssignmentFilter("all")
	}

	const filteredArcades = useMemo(() => {
		const q = search.trim().toLowerCase()
		return arcades.filter(a => {
			const hasAnyRule = a.versionRules.length > 0 || Boolean(a.machineRestriction)
			if (rulesFilter === "with_rules" && !hasAnyRule) return false
			if (rulesFilter === "version_rules" && a.versionRules.length === 0) return false
			if (rulesFilter === "without_rules" && hasAnyRule) return false

			const isDisabled = Boolean(a.machineRestriction?.isDisabled)
			const hasRomCap = !isDisabled && Boolean(a.machineRestriction?.maxRomVersion)
			if (statusFilter === "disabled" && !isDisabled) return false
			if (statusFilter === "rom_capped" && !hasRomCap) return false
			if (statusFilter === "normal" && (isDisabled || hasRomCap)) return false

			if (assignmentFilter === "assigned" && !a.ownerUser) return false
			if (assignmentFilter === "unassigned" && Boolean(a.ownerUser)) return false
			if (assignmentFilter === "has_pcbid" && !a.pcbid) return false
			if (assignmentFilter === "no_pcbid" && Boolean(a.pcbid)) return false

			if (!q) return true
			return (
				a.serial.toLowerCase().includes(q) ||
				(a.pcbid && a.pcbid.toLowerCase().includes(q)) ||
				(a.name && a.name.toLowerCase().includes(q)) ||
				(a.nickname && a.nickname.toLowerCase().includes(q)) ||
				(a.ownerUsername && a.ownerUsername.toLowerCase().includes(q)) ||
				String(a.id).includes(q)
			)
		})
	}, [arcades, search, rulesFilter, statusFilter, assignmentFilter])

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
		paged: paginatedArcades
	} = usePagination(filteredArcades, pageSize, [search, rulesFilter, statusFilter, assignmentFilter])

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
			toast.success(`PCBID assigned: ${result.pcbid}`)
			setPcbidOpen(false)
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: err => toast.error(err instanceof Error ? err.message : "Failed to generate PCBID")
	})

	const transferOwnerMutation = useMutation({
		mutationFn: async ({ arcadeId, userId }: { arcadeId: number; userId: number }) => {
			const res = await api.admin.arcades[":id"].owner.$post({
				param: { id: arcadeId.toString() },
				json: { userId }
			})
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to transfer arcade owner")
			}
			return await res.json()
		},
		onSuccess: result => {
			toast.success(`Arcade reassigned to ${result.username || `User #${result.userId}`}`)
			setTransferArcade(null)
			setTransferUserId("")
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: err => toast.error(err instanceof Error ? err.message : "Failed to transfer arcade owner")
	})

	return (
		<Container>
			<Header title="Arcades & Machines" />
			<Body size="wide" className="gap-3.5">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5">
					<div className="flex flex-1 flex-wrap items-center gap-2">
						<div className="relative min-w-[240px] flex-1 sm:max-w-sm">
							<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
							<Input
								value={search}
								onChange={e => setSearch(e.target.value)}
								placeholder="Search serial, PCBID, arcade name, owner..."
								className="h-9 rounded-full pr-8 pl-9 text-xs"
							/>
							{search && (
								<button
									type="button"
									aria-label="Clear search"
									onClick={() => setSearch("")}
									className="text-on-surface-variant hover:text-on-surface absolute top-1/2 right-2.5 -translate-y-1/2"
								>
									<XIcon className="size-3.5" />
								</button>
							)}
						</div>

						<Select value={rulesFilter} onValueChange={v => setRulesFilter(v as RulesFilter)}>
							<SelectTrigger size="sm" className="h-9 w-[156px] rounded-full text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">All rules</SelectItem>
								<SelectItem value="with_rules">With rules</SelectItem>
								<SelectItem value="version_rules">Version rules only</SelectItem>
								<SelectItem value="without_rules">Without rules</SelectItem>
							</SelectContent>
						</Select>

						<Select value={statusFilter} onValueChange={v => setStatusFilter(v as StatusFilter)}>
							<SelectTrigger size="sm" className="h-9 w-[142px] rounded-full text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">All statuses</SelectItem>
								<SelectItem value="normal">Normal</SelectItem>
								<SelectItem value="rom_capped">ROM capped</SelectItem>
								<SelectItem value="disabled">Disabled</SelectItem>
							</SelectContent>
						</Select>

						<Select value={assignmentFilter} onValueChange={v => setAssignmentFilter(v as AssignmentFilter)}>
							<SelectTrigger size="sm" className="h-9 w-[156px] rounded-full text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">All machines</SelectItem>
								<SelectItem value="assigned">Assigned owner</SelectItem>
								<SelectItem value="unassigned">Unassigned</SelectItem>
								<SelectItem value="has_pcbid">Has PCBID</SelectItem>
								<SelectItem value="no_pcbid">No PCBID</SelectItem>
							</SelectContent>
						</Select>

						{hasActiveFilters && (
							<Button type="button" variant="ghost" size="sm" className="h-8 px-2.5 text-xs" onClick={resetFilters}>
								<XIcon className="size-3.5" />
								Clear
							</Button>
						)}
					</div>

					{canManageArcades && (
						<div className="flex flex-wrap items-center gap-2">
							<Dialog open={keychipOpen} onOpenChange={setKeychipOpen}>
								<DialogTrigger asChild>
									<Button variant="tonal" size="sm" className="h-9 text-xs">
										<PasswordIcon className="size-4" />
										Generate Keychip
									</Button>
								</DialogTrigger>
								<DialogContent className="sm:max-w-md">
									<DialogHeader>
										<DialogTitle>Keychip Generator</DialogTitle>
										<DialogDescription>Create and register a new arcade and cabinet keychip.</DialogDescription>
									</DialogHeader>
									<div className="pt-2">
										<KeychipGenerator />
									</div>
								</DialogContent>
							</Dialog>

							<Dialog open={pcbidOpen} onOpenChange={setPcbidOpen}>
								<DialogTrigger asChild>
									<Button
										variant="tonal"
										size="sm"
										className="h-9 text-xs"
										onClick={() =>
											setPcbidForm({ userId: allUsers[0]?.id.toString() ?? "", pcbid: generatePcbid() })
										}
									>
										<BinaryIcon className="size-4" />
										Generate PCBID
									</Button>
								</DialogTrigger>
								<DialogContent className="sm:max-w-md">
									<DialogHeader>
										<DialogTitle>PCBID Generator</DialogTitle>
										<DialogDescription>Assign a Bemani PCBID to a user&apos;s machine.</DialogDescription>
									</DialogHeader>
									<form
										className="space-y-4 pt-2"
										onSubmit={e => {
											e.preventDefault()
											const uid = Number(pcbidForm.userId)
											if (!Number.isInteger(uid) || uid <= 0 || !pcbidForm.pcbid.trim()) return
											generatePcbidMutation.mutate({ userId: uid, pcbid: pcbidForm.pcbid.trim() })
										}}
									>
										<div className="space-y-1.5">
											<Label className="text-xs">Target User</Label>
											<Select
												value={pcbidForm.userId}
												onValueChange={v => setPcbidForm(prev => ({ ...prev, userId: v }))}
											>
												<SelectTrigger className="w-full">
													<SelectValue placeholder="Select user" />
												</SelectTrigger>
												<SelectContent>
													{allUsers.map(u => (
														<SelectItem key={u.id} value={String(u.id)}>
															{getUserLabel(u.username, u.id)} (#{u.id})
														</SelectItem>
													))}
												</SelectContent>
											</Select>
										</div>
										<div className="space-y-1.5">
											<Label className="text-xs">PCBID</Label>
											<div className="flex gap-2">
												<Input
													value={pcbidForm.pcbid}
													onChange={e =>
														setPcbidForm(prev => ({ ...prev, pcbid: e.target.value.toUpperCase() }))
													}
													className="font-mono text-xs"
													required
												/>
												<Button
													type="button"
													variant="tonal"
													size="sm"
													onClick={() => setPcbidForm(prev => ({ ...prev, pcbid: generatePcbid() }))}
												>
													<ShuffleIcon className="size-4" />
													Random
												</Button>
											</div>
										</div>
										<DialogFooter>
											<Button type="button" variant="tonal" onClick={() => setPcbidOpen(false)}>
												Cancel
											</Button>
											<Button type="submit" disabled={generatePcbidMutation.isPending}>
												{generatePcbidMutation.isPending ? "Saving..." : "Assign PCBID"}
											</Button>
										</DialogFooter>
									</form>
								</DialogContent>
							</Dialog>
						</div>
					)}
				</div>

				<div
					ref={containerRef}
					className="bg-surface-container-low flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px]"
				>
					<div className="min-h-0 flex-1 overflow-auto">
						{isLoading ? (
							<div className="flex h-48 items-center justify-center">
								<Spinner size={28} />
							</div>
						) : error ? (
							<div className="p-6 text-sm text-red-400">Failed to load arcades and machines.</div>
						) : (
							<Table containerClassName="rounded-none bg-transparent" className="min-w-[960px]">
								<TableHeader>
									<TableRow>
										<TableHead>Arcade</TableHead>
										<TableHead>Serial / Keychip</TableHead>
										<TableHead>PCBID</TableHead>
										<TableHead>Owner</TableHead>
										<TableHead>Machine Status</TableHead>
										<TableHead>Version Rules</TableHead>
										<TableHead className="text-right">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{paginatedArcades.length === 0 ? (
										<TableRow>
											<TableCell colSpan={7} className="text-on-surface-variant py-10 text-center text-sm">
												No arcades or machines found.
											</TableCell>
										</TableRow>
									) : (
										paginatedArcades.map(arcade => {
											const mr = arcade.machineRestriction
											return (
												<TableRow key={`${arcade.id}-${arcade.machineId}`}>
													<TableCell>
														<div className="flex max-w-[260px] items-center gap-2">
															<BuildingsIcon className="text-primary size-4 shrink-0" />
															<div className="min-w-0">
																<div className="font-display text-on-surface truncate text-sm leading-tight font-semibold">
																	{getArcadeLabel(arcade)}
																</div>
																<div className="text-on-surface-variant truncate font-mono text-[11px] leading-tight">
																	Arcade #{arcade.id} · Machine #{arcade.machineId}
																</div>
															</div>
														</div>
													</TableCell>
													<TableCell className="font-mono text-xs">{arcade.serial}</TableCell>
													<TableCell className="text-on-surface-variant font-mono text-xs">
														{arcade.pcbid || "—"}
													</TableCell>
													<TableCell className="text-xs">
														{arcade.ownerUsername ? (
															<span className="text-on-surface font-medium">{arcade.ownerUsername}</span>
														) : arcade.ownerUser ? (
															<span>User #{arcade.ownerUser}</span>
														) : (
															<span className="text-on-surface-variant">Unassigned</span>
														)}
													</TableCell>
													<TableCell>
														{mr?.isDisabled ? (
															<Badge
																variant="outline"
																className="h-6 rounded-full border-red-700/80 bg-red-900 px-2.5 text-[11px] leading-none font-semibold text-white"
															>
																Disabled
															</Badge>
														) : mr?.maxRomVersion ? (
															<Badge
																variant="outline"
																className="h-6 rounded-full border-blue-700/80 bg-blue-900 px-2.5 font-mono text-[11px] leading-none font-semibold text-white"
															>
																ROM &le; {mr.maxRomVersion}
															</Badge>
														) : (
															<span className="text-on-surface-variant text-xs">Normal</span>
														)}
													</TableCell>
													<TableCell>
														{arcade.versionRules.length > 0 ? (
															<Badge
																variant="outline"
																className="bg-surface-container-highest text-on-surface h-6 rounded-full px-2.5 font-mono text-[11px] leading-none"
															>
																{arcade.versionRules.length} rule{arcade.versionRules.length === 1 ? "" : "s"}
															</Badge>
														) : (
															<span className="text-on-surface-variant text-xs">Default</span>
														)}
													</TableCell>
													<TableCell className="text-right">
														<div className="inline-flex items-center gap-1.5">
															<Button
																size="sm"
																variant="tonal"
																className="h-8 text-xs"
																onClick={() => {
																	setSelectedArcadeId(arcade.id)
																	setSelectedMachineId(arcade.machineId)
																}}
															>
																<SlidersHorizontalIcon className="size-3.5" />
																Rules
															</Button>
															{canManageArcades && (
																<Button
																	size="sm"
																	variant="ghost"
																	className="h-8 text-xs"
																	onClick={() => {
																		setTransferArcade(arcade)
																		setTransferUserId("")
																	}}
																>
																	<ArrowsLeftRightIcon className="size-3.5" />
																	Transfer
																</Button>
															)}
														</div>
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

			<ArcadeRulesDialog
				arcade={activeArcade}
				onClose={() => {
					setSelectedArcadeId(null)
					setSelectedMachineId(null)
				}}
			/>

			<Dialog open={!!transferArcade} onOpenChange={open => !open && setTransferArcade(null)}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Transfer Arcade Ownership</DialogTitle>
						<DialogDescription>
							Reassign {transferArcade ? getArcadeLabel(transferArcade) : ""} ({transferArcade?.serial}) to a new
							owner.
						</DialogDescription>
					</DialogHeader>
					<form
						className="space-y-4 pt-2"
						onSubmit={e => {
							e.preventDefault()
							const uid = Number(transferUserId)
							if (!transferArcade || !Number.isInteger(uid) || uid <= 0) return
							transferOwnerMutation.mutate({ arcadeId: transferArcade.id, userId: uid })
						}}
					>
						<div className="space-y-1.5">
							<Label className="text-xs">New Owner</Label>
							<Select value={transferUserId} onValueChange={setTransferUserId}>
								<SelectTrigger className="w-full">
									<SelectValue placeholder="Choose new owner" />
								</SelectTrigger>
								<SelectContent>
									{allUsers
										.filter(u => u.id !== transferArcade?.ownerUser)
										.map(u => (
											<SelectItem key={u.id} value={String(u.id)}>
												{getUserLabel(u.username, u.id)} (#{u.id})
											</SelectItem>
										))}
								</SelectContent>
							</Select>
						</div>
						<DialogFooter>
							<Button type="button" variant="tonal" onClick={() => setTransferArcade(null)}>
								Cancel
							</Button>
							<Button type="submit" disabled={!transferUserId || transferOwnerMutation.isPending}>
								{transferOwnerMutation.isPending ? "Transferring..." : "Transfer Owner"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>
		</Container>
	)
}

export default AdminArcades
