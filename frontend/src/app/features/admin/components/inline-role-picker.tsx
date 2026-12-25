import { useState } from "react"

import { CaretDownIcon, ShieldCheckIcon, SlidersHorizontalIcon } from "@phosphor-icons/react"

import {
	type AdminRoleDefinition,
	useAssignUserRole,
	useHasCapability,
	useRevokeUserRole
} from "@/app/features/admin/hooks"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/shared/components/ui/popover"
import { Switch } from "@/app/shared/components/ui/switch"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { ROLE_BADGE_STYLES } from "@/app/shared/utils/rbac"

interface Props {
	userId: number
	username: string | null
	userRoles: string[]
	userMaxRank: number
	allRoles: AdminRoleDefinition[]
	onOpenFullAccess: () => void
}

export function InlineRolePicker({
	userId,
	username,
	userRoles,
	userMaxRank,
	allRoles,
	onOpenFullAccess
}: Props) {
	const [open, setOpen] = useState(false)
	const { user: currentUser } = useAuth()
	const canManageRoles = useHasCapability("users.roles.manage")
	const canManageSystemRoles = useHasCapability("roles.system.manage")
	const assignRoleMutation = useAssignUserRole()
	const revokeRoleMutation = useRevokeUserRole()

	const actorRank = currentUser?.maxRank ?? 0
	const isSelf = currentUser?.userId === userId
	const canManageTarget = canManageRoles && !isSelf && (canManageSystemRoles || actorRank > userMaxRank)
	const isMutating = assignRoleMutation.isPending || revokeRoleMutation.isPending

	const effectiveRoles = userRoles.length > 0 ? userRoles : ["member"]
	const roleSet = new Set(effectiveRoles)

	const handleToggle = (role: AdminRoleDefinition, checked: boolean) => {
		if (checked) {
			assignRoleMutation.mutate({ userId, roleSlug: role.slug })
		} else {
			revokeRoleMutation.mutate({ userId, roleId: role.id })
		}
	}

	const badges = (
		<span className="inline-flex flex-wrap items-center gap-1">
			{effectiveRoles.map(roleSlug => (
				<Badge
					key={roleSlug}
					variant="outline"
					className={`h-5.5 gap-1 rounded-md px-2 text-[11px] font-bold capitalize ${ROLE_BADGE_STYLES[roleSlug] ?? ""}`}
				>
					{(roleSlug === "owner" || roleSlug === "admin") && <ShieldCheckIcon className="size-3.5" />}
					{roleSlug}
				</Badge>
			))}
		</span>
	)

	if (!canManageTarget || allRoles.length === 0) {
		return (
			<button
				type="button"
				onClick={onOpenFullAccess}
				className="focus-visible:ring-primary/50 inline-flex items-center gap-1 rounded-md text-left transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2"
				title="View roles & access"
			>
				{badges}
			</button>
		)
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					className="hover:bg-surface-container-high focus-visible:ring-primary/50 group inline-flex cursor-pointer items-center gap-1 rounded-lg p-1 -m-1 text-left transition-colors focus:outline-none focus-visible:ring-2"
					title="Assign or revoke roles"
				>
					{badges}
					<CaretDownIcon className="text-on-surface-variant size-3.5 shrink-0 opacity-60 transition-opacity group-hover:opacity-100" />
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-72 p-3">
				<div className="space-y-2.5">
					<div className="flex items-center justify-between gap-2">
						<div className="min-w-0">
							<h4 className="font-display text-on-surface truncate text-xs font-semibold">
								Roles for {username || `User #${userId}`}
							</h4>
							<p className="text-on-surface-variant text-[11px]">
								Preview, Admin, and Owner grant n-0 access.
							</p>
						</div>
					</div>

					<div className="space-y-1.5">
						{allRoles.map(role => {
							const hasRole = roleSet.has(role.slug)
							const actorCanTouchRole = canManageSystemRoles || role.rank < actorRank
							const isOnlyMember = hasRole && role.slug === "member" && effectiveRoles.length === 1
							const disabled = isMutating || !actorCanTouchRole || isOnlyMember

							return (
								<label
									key={role.id}
									className={`bg-surface-container flex items-center justify-between gap-2.5 rounded-[12px] px-2.5 py-2 ${
										disabled ? "opacity-60" : "cursor-pointer"
									}`}
								>
									<div className="min-w-0">
										<div className="flex items-center gap-1.5">
											<span className="text-on-surface text-xs font-semibold">{role.name}</span>
											<span className="text-on-surface-variant font-mono text-[10px]">r{role.rank}</span>
										</div>
										<p className="text-on-surface-variant truncate text-[11px]" title={role.description}>
											{role.description}
										</p>
									</div>
									<Switch
										checked={hasRole}
										disabled={disabled}
										onCheckedChange={checked => handleToggle(role, checked)}
									/>
								</label>
							)
						})}
					</div>

					<div className="border-outline-variant/40 border-t pt-2">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-8 w-full justify-start gap-2 text-xs"
							onClick={() => {
								setOpen(false)
								onOpenFullAccess()
							}}
						>
							<SlidersHorizontalIcon className="size-3.5" />
							Overrides, Expiry &amp; Notes...
						</Button>
					</div>
				</div>
			</PopoverContent>
		</Popover>
	)
}
