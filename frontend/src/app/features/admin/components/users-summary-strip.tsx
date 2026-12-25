import {
	KeyIcon,
	LockSimpleIcon,
	ProhibitIcon,
	ShieldCheckIcon,
	UserMinusIcon,
	UsersThreeIcon
} from "@phosphor-icons/react"

import { cn } from "@/app/shared/utils"

import type { UserQuickFilter, UserWithDetails } from "../types"
import { isUserInactive } from "../types"

interface Props {
	users: UserWithDetails[]
	activeFilter: UserQuickFilter
	onChangeFilter: (filter: UserQuickFilter) => void
}

export function UsersSummaryStrip({ users, activeFilter, onChangeFilter }: Props) {
	const totalCount = users.length
	const restrictedCount = users.filter(
		u =>
			Boolean(u.isRestricted) ||
			Boolean(u.isBanned) ||
			(u.activeRestrictions?.length ?? 0) > 0 ||
			u.cards.some(c => Boolean(c.is_banned))
	).length
	const lockedCount = users.filter(u => u.cards.some(c => Boolean(c.is_locked))).length
	const staffCount = users.filter(u => {
		const roles = u.roles ?? []
		return roles.some(r => r !== "member") || (u.maxRank ?? 0) > 0
	}).length
	const versionRulesCount = users.filter(u => (u.versionPermissionCount ?? 0) > 0).length
	const inactiveCount = users.filter(isUserInactive).length

	const pills: {
		id: UserQuickFilter
		label: string
		count: number
		icon: React.ElementType
		tone?: "default" | "danger" | "warning" | "accent"
	}[] = [
		{ id: "all", label: "All Users", count: totalCount, icon: UsersThreeIcon },
		{ id: "restricted", label: "Restricted", count: restrictedCount, icon: ProhibitIcon, tone: "danger" },
		{ id: "locked", label: "Locked", count: lockedCount, icon: LockSimpleIcon, tone: "warning" },
		{ id: "staff", label: "Staff & Preview", count: staffCount, icon: ShieldCheckIcon, tone: "accent" },
		{ id: "version_rules", label: "Version Rules", count: versionRulesCount, icon: KeyIcon },
		{ id: "inactive", label: "No Profiles", count: inactiveCount, icon: UserMinusIcon }
	]

	return (
		<div className="flex shrink-0 flex-wrap items-center gap-2">
			{pills.map(pill => {
				const Icon = pill.icon
				const active = activeFilter === pill.id
				return (
					<button
						key={pill.id}
						type="button"
						onClick={() => onChangeFilter(active && pill.id !== "all" ? "all" : pill.id)}
						className={cn(
							"m3-effects-fast inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
							active
								? "bg-secondary-container text-on-secondary-container border-primary/30"
								: "bg-surface-container hover:bg-surface-container-high text-on-surface-variant border-transparent"
						)}
					>
						<Icon
							className={cn(
								"size-3.5 shrink-0",
								pill.tone === "danger" && pill.count > 0 && "text-destructive",
								pill.tone === "warning" && pill.count > 0 && "text-amber-400",
								pill.tone === "accent" && "text-primary"
							)}
						/>
						<span>{pill.label}</span>
						<span
							className={cn(
								"rounded-full px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums",
								active
									? "bg-on-secondary-container/15 text-on-secondary-container"
									: "bg-surface-container-highest text-on-surface"
							)}
						>
							{pill.count}
						</span>
					</button>
				)
			})}
		</div>
	)
}
