import { useMemo, useState } from "react"

import { ClockIcon, PlusIcon, ShieldCheckIcon, TrashIcon } from "@phosphor-icons/react"

import {
	useAdminRoles,
	useAdminUserAccess,
	useAssignUserRole,
	useDeleteCapabilityOverride,
	useHasCapability,
	useRevokeUserRole,
	useUpsertCapabilityOverride,
	useUserCapabilities
} from "@/app/features/admin/hooks"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { CAPABILITY_LABELS, DIANA_CAPABILITIES, type DianaCapability, ROLE_BADGE_STYLES } from "@/app/shared/utils/rbac"

import { getExpiryInputFromHours } from "../types"

interface Props {
	userId: number
}

const isExpired = (expiresAt: string | null) => {
	if (!expiresAt) return false
	const ts = Date.parse(expiresAt)
	return !Number.isNaN(ts) && ts <= Date.now()
}

const formatExpiry = (expiresAt: string | null) => {
	if (!expiresAt) return null
	const d = new Date(expiresAt)
	if (Number.isNaN(d.getTime())) return expiresAt
	return d.toLocaleString(undefined, {
		year: "numeric",
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit"
	})
}

export function AdminUserAccess({ userId }: Props) {
	const { user: currentUser } = useAuth()
	const canManageRoles = useHasCapability("users.roles.manage")
	const canManageSystemRoles = useHasCapability("roles.system.manage")
	const actorCapabilities = useUserCapabilities()
	const actorRank = currentUser?.maxRank ?? 0
	const isSelf = currentUser?.userId === userId

	const { data: allRoles = [], isLoading: rolesLoading } = useAdminRoles()
	const { data: access, isLoading: accessLoading, error } = useAdminUserAccess(userId)

	const assignRoleMutation = useAssignUserRole()
	const revokeRoleMutation = useRevokeUserRole()
	const upsertOverrideMutation = useUpsertCapabilityOverride()
	const deleteOverrideMutation = useDeleteCapabilityOverride()

	const [selectedRoleSlug, setSelectedRoleSlug] = useState<string>("preview")
	const [roleExpiresAt, setRoleExpiresAt] = useState("")
	const [roleNote, setRoleNote] = useState("")

	const [selectedCap, setSelectedCap] = useState<DianaCapability>("versions.preview")
	const [capEffect, setCapEffect] = useState<"allow" | "deny">("allow")
	const [capExpiresAt, setCapExpiresAt] = useState("")
	const [capNote, setCapNote] = useState("")

	const canManageTarget = useMemo(() => {
		if (!canManageRoles || isSelf || !access) return false
		if (canManageSystemRoles) return true
		return actorRank > access.maxRank
	}, [canManageRoles, isSelf, access, canManageSystemRoles, actorRank])

	const assignableRoles = useMemo(() => {
		return allRoles.filter(role => canManageSystemRoles || role.rank < actorRank)
	}, [allRoles, canManageSystemRoles, actorRank])

	const assignableCapabilities = useMemo(() => {
		return DIANA_CAPABILITIES.filter(
			cap => canManageSystemRoles || (cap !== "roles.system.manage" && actorCapabilities.has(cap))
		)
	}, [canManageSystemRoles, actorCapabilities])

	if (rolesLoading || accessLoading) {
		return (
			<div className="flex h-40 items-center justify-center">
				<Spinner size={24} />
			</div>
		)
	}

	if (error || !access) {
		return (
			<div className="bg-error-container text-on-error-container rounded-[16px] p-4 text-xs">
				Failed to load user roles and capabilities.
			</div>
		)
	}

	const handleAssignRole = (e: React.FormEvent) => {
		e.preventDefault()
		if (!selectedRoleSlug) return
		assignRoleMutation.mutate(
			{
				userId,
				roleSlug: selectedRoleSlug,
				expiresAt: roleExpiresAt.trim() ? new Date(roleExpiresAt).toISOString() : null,
				note: roleNote.trim() || null
			},
			{
				onSuccess: () => {
					setRoleExpiresAt("")
					setRoleNote("")
				}
			}
		)
	}

	const handleUpsertOverride = (e: React.FormEvent) => {
		e.preventDefault()
		upsertOverrideMutation.mutate(
			{
				userId,
				capability: selectedCap,
				effect: capEffect,
				expiresAt: capExpiresAt.trim() ? new Date(capExpiresAt).toISOString() : null,
				note: capNote.trim() || null
			},
			{
				onSuccess: () => {
					setCapExpiresAt("")
					setCapNote("")
				}
			}
		)
	}

	return (
		<div className="space-y-5">
			<div className="bg-surface-container space-y-3 rounded-[20px] p-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h3 className="font-display text-on-surface text-sm font-semibold">Assigned Roles</h3>
						<p className="text-on-surface-variant text-xs">
							Preview, Admin, and Owner grant n-0 access. Member and Moderator stay on n-1 unless granted preview or
							explicit version permissions.
						</p>
					</div>
					<Badge variant="outline" className="font-mono text-[11px] tabular-nums">
						Rank {access.maxRank}
					</Badge>
				</div>

				<div className="space-y-2">
					{access.roles.map(role => {
						const expired = isExpired(role.expiresAt)
						const expiryLabel = formatExpiry(role.expiresAt)
						const canRevokeThisRole =
							canManageTarget &&
							(canManageSystemRoles || role.rank < actorRank) &&
							!(role.slug === "member" && access.roles.length === 1)

						return (
							<div
								key={role.roleId}
								className="bg-surface-container-low flex flex-wrap items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5"
							>
								<div className="min-w-0 space-y-0.5">
									<div className="flex flex-wrap items-center gap-1.5">
										<Badge
											variant="outline"
											className={`h-5.5 rounded-md px-2 text-[11px] font-bold capitalize ${ROLE_BADGE_STYLES[role.slug] ?? ""}`}
										>
											{role.name}
										</Badge>
										<span className="text-on-surface-variant font-mono text-[11px]">rank {role.rank}</span>
										{expired ? (
											<Badge variant="destructive" className="h-5 gap-1 rounded-md text-[10px]">
												<ClockIcon className="size-3" />
												Expired
											</Badge>
										) : expiryLabel ? (
											<Badge variant="secondary" className="h-5 gap-1 rounded-md text-[10px]">
												<ClockIcon className="size-3" />
												Until {expiryLabel}
											</Badge>
										) : null}
									</div>
									<p className="text-on-surface-variant text-xs">{role.description}</p>
									{(role.note || role.grantedByUsername) && (
										<div className="text-on-surface-variant flex flex-wrap gap-x-3 text-[11px] opacity-80">
											{role.note && <span>Note: {role.note}</span>}
											{role.grantedByUsername && <span>Granted by {role.grantedByUsername}</span>}
										</div>
									)}
								</div>

								{canRevokeThisRole && (
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										aria-label={`Revoke ${role.name} role`}
										disabled={revokeRoleMutation.isPending}
										onClick={() => revokeRoleMutation.mutate({ userId, roleId: role.roleId })}
										className="text-on-surface-variant hover:text-destructive shrink-0"
									>
										<TrashIcon className="size-4" />
									</Button>
								)}
							</div>
						)
					})}
				</div>

				{canManageTarget && assignableRoles.length > 0 && (
					<form onSubmit={handleAssignRole} className="border-outline-variant/40 space-y-3 border-t pt-3">
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
							<div className="space-y-1.5">
								<Label htmlFor="assign-role-select" className="text-on-surface-variant text-xs font-medium">
									Add or Update Role
								</Label>
								<Select value={selectedRoleSlug} onValueChange={setSelectedRoleSlug}>
									<SelectTrigger id="assign-role-select" className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{assignableRoles.map(role => (
											<SelectItem key={role.slug} value={role.slug}>
												{role.name} (rank {role.rank})
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1.5">
								<Label htmlFor="assign-role-expires" className="text-on-surface-variant text-xs font-medium">
									Expires At (optional)
								</Label>
								<Input
									id="assign-role-expires"
									type="datetime-local"
									value={roleExpiresAt}
									onChange={e => setRoleExpiresAt(e.target.value)}
									className="text-xs"
								/>
							</div>
							<div className="space-y-1.5">
								<Label htmlFor="assign-role-note" className="text-on-surface-variant text-xs font-medium">
									Note (optional)
								</Label>
								<Input
									id="assign-role-note"
									maxLength={255}
									value={roleNote}
									onChange={e => setRoleNote(e.target.value)}
									placeholder="e.g. Preview tester"
									className="text-xs"
								/>
							</div>
						</div>
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex flex-wrap items-center gap-1.5">
								<span className="text-on-surface-variant text-[11px]">Quick expiry:</span>
								{[
									{ label: "24h", hours: 24 },
									{ label: "7d", hours: 24 * 7 },
									{ label: "30d", hours: 24 * 30 },
									{ label: "Permanent", hours: null }
								].map(opt => (
									<Button
										key={opt.label}
										type="button"
										variant="tonal"
										size="sm"
										className="h-6 px-2 text-[11px]"
										onClick={() => setRoleExpiresAt(getExpiryInputFromHours(opt.hours))}
									>
										{opt.label}
									</Button>
								))}
							</div>
							<Button type="submit" size="sm" disabled={assignRoleMutation.isPending}>
								<PlusIcon className="size-4" />
								{assignRoleMutation.isPending ? "Saving..." : "Assign Role"}
							</Button>
						</div>
					</form>
				)}

				{!canManageTarget && canManageRoles && (
					<p className="text-on-surface-variant text-xs">
						{isSelf
							? "You cannot modify your own roles or capability overrides."
							: "You can only modify roles for users ranked below you."}
					</p>
				)}
			</div>

			<div className="bg-surface-container space-y-3 rounded-[20px] p-4">
				<div>
					<h3 className="font-display text-on-surface text-sm font-semibold">Capability Overrides</h3>
					<p className="text-on-surface-variant text-xs">
						Fine-grained per-user allow or deny rules. Explicit deny always overrides role grants.
					</p>
				</div>

				{access.overrides.length > 0 ? (
					<div className="space-y-2">
						{access.overrides.map(override => {
							const expired = isExpired(override.expiresAt)
							const expiryLabel = formatExpiry(override.expiresAt)
							const meta = CAPABILITY_LABELS[override.capability]
							const canRemove =
								canManageTarget &&
								(canManageSystemRoles ||
									(override.capability !== "roles.system.manage" && actorCapabilities.has(override.capability)))

							return (
								<div
									key={override.capability}
									className="bg-surface-container-low flex flex-wrap items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5"
								>
									<div className="min-w-0 space-y-0.5">
										<div className="flex flex-wrap items-center gap-1.5">
											<Badge
												variant={override.effect === "deny" ? "destructive" : "default"}
												className="h-5 rounded-md px-1.5 text-[10px] font-bold uppercase"
											>
												{override.effect}
											</Badge>
											<span className="text-on-surface font-mono text-xs font-semibold">{override.capability}</span>
											{meta && <span className="text-on-surface-variant text-xs">({meta.label})</span>}
											{expired ? (
												<Badge variant="destructive" className="h-5 gap-1 rounded-md text-[10px]">
													<ClockIcon className="size-3" />
													Expired
												</Badge>
											) : expiryLabel ? (
												<Badge variant="secondary" className="h-5 gap-1 rounded-md text-[10px]">
													<ClockIcon className="size-3" />
													Until {expiryLabel}
												</Badge>
											) : null}
										</div>
										{(override.note || override.grantedByUsername) && (
											<div className="text-on-surface-variant flex flex-wrap gap-x-3 text-[11px] opacity-80">
												{override.note && <span>Note: {override.note}</span>}
												{override.grantedByUsername && <span>Set by {override.grantedByUsername}</span>}
											</div>
										)}
									</div>
									{canRemove && (
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											aria-label={`Remove override for ${override.capability}`}
											disabled={deleteOverrideMutation.isPending}
											onClick={() =>
												deleteOverrideMutation.mutate({ userId, capability: override.capability })
											}
											className="text-on-surface-variant hover:text-destructive shrink-0"
										>
											<TrashIcon className="size-4" />
										</Button>
									)}
								</div>
							)
						})}
					</div>
				) : (
					<p className="text-on-surface-variant text-xs">No per-user capability overrides set.</p>
				)}

				{canManageTarget && assignableCapabilities.length > 0 && (
					<form onSubmit={handleUpsertOverride} className="border-outline-variant/40 space-y-3 border-t pt-3">
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<div className="space-y-1.5">
								<Label htmlFor="override-cap" className="text-on-surface-variant text-xs font-medium">
									Capability
								</Label>
								<Select value={selectedCap} onValueChange={v => setSelectedCap(v as DianaCapability)}>
									<SelectTrigger id="override-cap" className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{assignableCapabilities.map(cap => (
											<SelectItem key={cap} value={cap}>
												{CAPABILITY_LABELS[cap].label} ({cap})
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1.5">
								<Label htmlFor="override-effect" className="text-on-surface-variant text-xs font-medium">
									Effect
								</Label>
								<Select value={capEffect} onValueChange={v => setCapEffect(v as "allow" | "deny")}>
									<SelectTrigger id="override-effect" className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="allow">Allow (grant)</SelectItem>
										<SelectItem value="deny">Deny (block even if granted by role)</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<div className="space-y-1.5">
								<Label htmlFor="override-expires" className="text-on-surface-variant text-xs font-medium">
									Expires At (optional)
								</Label>
								<Input
									id="override-expires"
									type="datetime-local"
									value={capExpiresAt}
									onChange={e => setCapExpiresAt(e.target.value)}
									className="text-xs"
								/>
							</div>
							<div className="space-y-1.5">
								<Label htmlFor="override-note" className="text-on-surface-variant text-xs font-medium">
									Note (optional)
								</Label>
								<Input
									id="override-note"
									maxLength={255}
									value={capNote}
									onChange={e => setCapNote(e.target.value)}
									placeholder="Reason for override"
									className="text-xs"
								/>
							</div>
						</div>
						<div className="flex justify-end">
							<Button type="submit" size="sm" variant="tonal" disabled={upsertOverrideMutation.isPending}>
								<PlusIcon className="size-4" />
								{upsertOverrideMutation.isPending ? "Saving..." : "Save Override"}
							</Button>
						</div>
					</form>
				)}
			</div>

			<div className="bg-surface-container space-y-2.5 rounded-[20px] p-4">
				<div className="flex items-center gap-2">
					<ShieldCheckIcon className="text-primary size-4" />
					<h3 className="font-display text-on-surface text-sm font-semibold">Effective Capabilities</h3>
				</div>
				{access.effectiveCapabilities.length > 0 ? (
					<div className="flex flex-wrap gap-1.5">
						{access.effectiveCapabilities.map(cap => (
							<Badge
								key={cap}
								variant={cap === "versions.preview" ? "default" : "secondary"}
								className="h-6 rounded-md px-2 font-mono text-[11px]"
								title={CAPABILITY_LABELS[cap]?.description}
							>
								{cap}
							</Badge>
						))}
					</div>
				) : (
					<p className="text-on-surface-variant text-xs">
						Standard member access (n-1 public versions only, no elevated capabilities).
					</p>
				)}
			</div>
		</div>
	)
}
