import { useState } from "react"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
	BuildingsIcon,
	CheckCircleIcon,
	CreditCardIcon,
	DesktopIcon,
	FloppyDiskIcon,
	GlobeIcon,
	LockSimpleIcon,
	LockSimpleOpenIcon,
	PlusIcon,
	ProhibitIcon,
	TrashIcon
} from "@phosphor-icons/react"
import { toast } from "sonner"

import {
	type AdminUserSummary,
	useHasCapability,
	useLockUserCard,
	useUnbindUserCard
} from "@/app/features/admin/hooks"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { api } from "@/app/shared/utils"
import { PERMISSION_GAMES } from "@/app/shared/utils/permissions"

import { getArcadeLabel } from "../types"

interface Props {
	summary: AdminUserSummary
	canModerateTarget: boolean
}

const SOURCE_LABELS: Record<string, string> = {
	public_n1: "Public n-1",
	preview_role: "Preview / Staff",
	version_grant: "Explicit Grant",
	explicit_deny: "Explicit Deny",
	restricted: "Restricted",
	ungated: "Ungated"
}

export function UserOverviewTab({ summary, canModerateTarget }: Props) {
	const tabKey = [
		summary.user.id,
		summary.user.username ?? "",
		summary.user.email ?? "",
		summary.arcades.map(a => `${a.machineId ?? ""}:${a.serial ?? ""}:${a.pcbid ?? ""}`).join("|")
	].join("::")
	return <UserOverviewTabInner key={tabKey} summary={summary} canModerateTarget={canModerateTarget} />
}

function UserOverviewTabInner({ summary, canModerateTarget }: Props) {
	const queryClient = useQueryClient()
	const canEditUsers = useHasCapability("users.edit")
	const canModerate = useHasCapability("users.moderate") && canModerateTarget
	const canManageArcades = useHasCapability("arcades.manage")

	const userId = summary.user.id
	const [username, setUsername] = useState(summary.user.username ?? "")
	const [email, setEmail] = useState(summary.user.email ?? "")
	const [serialEdits, setSerialEdits] = useState<Record<number, string>>(() =>
		Object.fromEntries(summary.arcades.filter(a => a.machineId !== null).map(a => [a.machineId!, a.serial ?? ""]))
	)
	const [pcbidEdits, setPcbidEdits] = useState<Record<number, string>>(() =>
		Object.fromEntries(summary.arcades.filter(a => a.machineId !== null).map(a => [a.machineId!, a.pcbid ?? ""]))
	)

	const lockCardMutation = useLockUserCard()
	const unbindCardMutation = useUnbindUserCard()

	const updateAccountMutation = useMutation({
		mutationFn: async () => {
			const res = await api.admin.users[":id"].$put({
				param: { id: userId.toString() },
				json: { username, email }
			})
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to update account")
			}
			return await res.json()
		},
		onSuccess: () => {
			toast.success("Account updated")
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => toast.error(error instanceof Error ? error.message : "Failed to update account")
	})

	const updateSerialMutation = useMutation({
		mutationFn: async ({ arcadeId, machineId, serial }: { arcadeId: number; machineId: number; serial: string }) => {
			const res = await api.admin.arcades[":id"].machine[":machineId"].$put({
				param: { id: arcadeId.toString(), machineId: machineId.toString() },
				json: { serial }
			})
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to update serial")
			}
			return await res.json()
		},
		onSuccess: result => {
			toast.success(`Serial updated to ${result.serial}`)
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => toast.error(error instanceof Error ? error.message : "Failed to update serial")
	})

	const updatePcbidMutation = useMutation({
		mutationFn: async ({ arcadeId, machineId, pcbid }: { arcadeId: number; machineId: number; pcbid: string }) => {
			const res = await api.admin.arcades[":id"].machine[":machineId"].pcbid.$put({
				param: { id: arcadeId.toString(), machineId: machineId.toString() },
				json: { pcbid }
			})
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to update PCBID")
			}
			return await res.json()
		},
		onSuccess: result => {
			toast.success(`PCBID updated to ${result.pcbid}`)
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => toast.error(error instanceof Error ? error.message : "Failed to update PCBID")
	})

	const generateKeychipMutation = useMutation({
		mutationFn: async () => {
			const res = await api.admin.users[":id"].keychip.generate.$post({
				param: { id: userId.toString() }
			})
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to generate keychip")
			}
			return await res.json()
		},
		onSuccess: result => {
			toast.success(`Keychip ${result.keychipId} generated`)
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => toast.error(error instanceof Error ? error.message : "Failed to generate keychip")
	})

	return (
		<div className="space-y-5">
			{/* Effective n-0 Access Matrix */}
			<div className="bg-surface-container space-y-3 rounded-[20px] p-4">
				<div>
					<h3 className="font-display text-on-surface text-sm font-semibold">Effective n-0 Access Matrix</h3>
					<p className="text-on-surface-variant text-xs">
						Live result combining restrictions, version rules, roles, and public n-1 caps.
					</p>
				</div>
				<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
					{summary.effectiveAccess.map(row => (
						<div
							key={row.game}
							className="bg-surface-container-low flex items-center justify-between gap-2 rounded-[14px] px-3 py-2.5"
						>
							<div className="min-w-0">
								<div className="text-on-surface text-xs font-semibold">
									{PERMISSION_GAMES[row.game]?.label ?? row.game}
								</div>
								<div className="text-on-surface-variant text-[11px]">
									{SOURCE_LABELS[row.source] ?? row.source} · cap v{row.publicMaxInternalVersion} / ROM{" "}
									{row.publicMaxRomVersion}
								</div>
							</div>
							<div className="flex shrink-0 items-center gap-1.5">
								<Badge
									variant={row.webN0Allowed ? "default" : "secondary"}
									className="h-5.5 gap-1 rounded-md px-1.5 text-[10px]"
								>
									<GlobeIcon className="size-3" />
									{row.webN0Allowed ? "n-0" : "n-1"}
								</Badge>
								<Badge
									variant={row.cabN0Allowed ? "default" : "secondary"}
									className="h-5.5 gap-1 rounded-md px-1.5 text-[10px]"
								>
									<DesktopIcon className="size-3" />
									{row.cabN0Allowed ? "n-0" : "n-1"}
								</Badge>
							</div>
						</div>
					))}
				</div>
			</div>

			{/* Account Information */}
			<form
				onSubmit={e => {
					e.preventDefault()
					updateAccountMutation.mutate()
				}}
				className="bg-surface-container space-y-3 rounded-[20px] p-4"
			>
				<h3 className="font-display text-on-surface text-sm font-semibold">Account Details</h3>
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div className="space-y-1.5">
						<Label htmlFor="overview-username" className="text-on-surface-variant text-xs">
							Username
						</Label>
						<Input
							id="overview-username"
							value={username}
							disabled={!canEditUsers}
							onChange={e => setUsername(e.target.value)}
							className="text-xs"
						/>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor="overview-email" className="text-on-surface-variant text-xs">
							Email
						</Label>
						<Input
							id="overview-email"
							type="email"
							value={email}
							disabled={!canEditUsers}
							onChange={e => setEmail(e.target.value)}
							className="text-xs"
						/>
					</div>
				</div>
				{canEditUsers && (
					<div className="flex justify-end">
						<Button type="submit" size="sm" disabled={updateAccountMutation.isPending}>
							<FloppyDiskIcon className="size-4" />
							{updateAccountMutation.isPending ? "Saving..." : "Save Account"}
						</Button>
					</div>
				)}
			</form>

			{/* Cards (Aime + e-amuse) */}
			<div className="bg-surface-container space-y-3 rounded-[20px] p-4">
				<div className="flex items-center justify-between gap-2">
					<h3 className="font-display text-on-surface text-sm font-semibold">
						Registered Cards ({summary.cards.length})
					</h3>
				</div>
				{summary.cards.length === 0 ? (
					<p className="text-on-surface-variant text-xs">No Aime or e-amuse cards bound to this user.</p>
				) : (
					<div className="space-y-2">
						{summary.cards.map(card => {
							const locked = Boolean(card.is_locked)
							const banned = Boolean(card.is_banned)
							return (
								<div
									key={`${card.cardType}-${card.id}`}
									className="bg-surface-container-low flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3.5 py-2.5"
								>
									<div className="flex items-center gap-2.5">
										<CreditCardIcon className="text-on-surface-variant size-4 shrink-0" />
										<div>
											<div className="flex items-center gap-1.5">
												<span className="text-on-surface font-mono text-xs font-semibold">
													{card.access_code}
												</span>
												<Badge variant="outline" className="h-4.5 rounded px-1.5 text-[10px] uppercase">
													{card.cardType}
												</Badge>
												{banned && (
													<Badge variant="destructive" className="h-4.5 gap-0.5 rounded px-1.5 text-[10px]">
														<ProhibitIcon className="size-3" />
														Banned
													</Badge>
												)}
												{locked && (
													<Badge variant="secondary" className="h-4.5 gap-0.5 rounded px-1.5 text-[10px]">
														<LockSimpleIcon className="size-3" />
														Locked
													</Badge>
												)}
											</div>
										</div>
									</div>

									{canModerate && (
										<div className="flex items-center gap-1.5">
											<Button
												type="button"
												size="sm"
												variant="tonal"
												className="h-7 px-2 text-xs"
												disabled={lockCardMutation.isPending}
												onClick={() =>
													lockCardMutation.mutate({
														userId,
														cardId: card.id,
														cardType: card.cardType,
														locked: !locked
													})
												}
											>
												{locked ? (
													<>
														<LockSimpleOpenIcon className="size-3.5" />
														Unlock
													</>
												) : (
													<>
														<LockSimpleIcon className="size-3.5" />
														Lock
													</>
												)}
											</Button>
											<Button
												type="button"
												size="icon-sm"
												variant="ghost"
												aria-label="Unbind card"
												className="text-on-surface-variant hover:text-destructive h-7 w-7"
												disabled={unbindCardMutation.isPending}
												onClick={() =>
													unbindCardMutation.mutate({
														userId,
														cardId: card.id,
														cardType: card.cardType
													})
												}
											>
												<TrashIcon className="size-3.5" />
											</Button>
										</div>
									)}
								</div>
							)
						})}
					</div>
				)}
			</div>

			{/* Arcades & Machines */}
			<div className="bg-surface-container space-y-3 rounded-[20px] p-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h3 className="font-display text-on-surface text-sm font-semibold">
						Owned Arcades &amp; Machines ({summary.arcades.length})
					</h3>
					{canManageArcades && (
						<Button
							type="button"
							size="sm"
							variant="tonal"
							className="h-7 text-xs"
							disabled={generateKeychipMutation.isPending}
							onClick={() => generateKeychipMutation.mutate()}
						>
							<PlusIcon className="size-3.5" />
							{generateKeychipMutation.isPending ? "Generating..." : "Generate Keychip"}
						</Button>
					)}
				</div>
				{summary.arcades.length === 0 ? (
					<p className="text-on-surface-variant text-xs">No arcades assigned to this user.</p>
				) : (
					<div className="space-y-2.5">
						{summary.arcades.map((arcade, idx) => (
							<div
								key={`${arcade.id}-${arcade.machineId ?? idx}`}
								className="bg-surface-container-low space-y-2.5 rounded-[14px] p-3"
							>
								<div className="flex items-center gap-2">
									<BuildingsIcon className="text-primary size-4 shrink-0" />
									<span className="text-on-surface text-xs font-semibold">{getArcadeLabel(arcade)}</span>
									<span className="text-on-surface-variant font-mono text-[11px]">#{arcade.id}</span>
								</div>
								{arcade.machineId !== null && (
									<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
										<div className="flex items-center gap-1.5">
											<Input
												value={serialEdits[arcade.machineId] ?? ""}
												disabled={!canManageArcades}
												onChange={e =>
													setSerialEdits(prev => ({
														...prev,
														[arcade.machineId!]: e.target.value.toUpperCase()
													}))
												}
												placeholder="Keychip serial"
												className="h-8 font-mono text-xs"
											/>
											{canManageArcades && (
												<Button
													type="button"
													size="sm"
													variant="tonal"
													className="h-8 shrink-0 px-2.5 text-xs"
													disabled={updateSerialMutation.isPending}
													onClick={() =>
														updateSerialMutation.mutate({
															arcadeId: arcade.id,
															machineId: arcade.machineId!,
															serial: serialEdits[arcade.machineId!] ?? ""
														})
													}
												>
													Save
												</Button>
											)}
										</div>
										<div className="flex items-center gap-1.5">
											<Input
												value={pcbidEdits[arcade.machineId] ?? ""}
												disabled={!canManageArcades}
												onChange={e =>
													setPcbidEdits(prev => ({
														...prev,
														[arcade.machineId!]: e.target.value.toUpperCase()
													}))
												}
												placeholder="PCBID"
												className="h-8 font-mono text-xs"
											/>
											{canManageArcades && (
												<Button
													type="button"
													size="sm"
													variant="tonal"
													className="h-8 shrink-0 px-2.5 text-xs"
													disabled={updatePcbidMutation.isPending}
													onClick={() =>
														updatePcbidMutation.mutate({
															arcadeId: arcade.id,
															machineId: arcade.machineId!,
															pcbid: pcbidEdits[arcade.machineId!] ?? ""
														})
													}
												>
													Save
												</Button>
											)}
										</div>
									</div>
								)}
							</div>
						))}
					</div>
				)}
			</div>

			{/* Recent Audit Trail */}
			<div className="bg-surface-container space-y-2.5 rounded-[20px] p-4">
				<h3 className="font-display text-on-surface text-sm font-semibold">Recent Admin Activity</h3>
				{summary.recentAudit.length === 0 ? (
					<p className="text-on-surface-variant text-xs">No recent audit entries targeting this user.</p>
				) : (
					<div className="space-y-1.5">
						{summary.recentAudit.slice(0, 8).map(entry => (
							<div
								key={entry.id}
								className="bg-surface-container-low flex flex-wrap items-center justify-between gap-2 rounded-[12px] px-3 py-2 text-xs"
							>
								<div className="flex min-w-0 items-center gap-2">
									<CheckCircleIcon className="text-on-surface-variant size-3.5 shrink-0" />
									<span className="text-on-surface font-mono font-semibold">{entry.action}</span>
									{entry.detail && (
										<span className="text-on-surface-variant truncate text-[11px]">{entry.detail}</span>
									)}
								</div>
								<span className="text-on-surface-variant shrink-0 text-[11px]">
									{entry.actorUsername ? `${entry.actorUsername} · ` : ""}
									{new Date(entry.createdAt).toLocaleString()}
								</span>
							</div>
						))}
					</div>
				)}
			</div>
		</div>
	)
}
