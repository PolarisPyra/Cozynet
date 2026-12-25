import { useEffect, useState } from "react"

import {
	GameControllerIcon,
	KeyIcon,
	ProhibitIcon,
	ShieldCheckIcon,
	SignOutIcon,
	UserIcon
} from "@phosphor-icons/react"

import {
	useAdminUserSummary,
	useHasCapability,
	useRevokeUserSessions
} from "@/app/features/admin/hooks"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { ScrollArea } from "@/app/shared/components/ui/scroll-area"
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle
} from "@/app/shared/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/shared/components/ui/tabs"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { type PermissionGameKey } from "@/app/shared/utils/permissions"
import { RESTRICTION_SCOPE_LABELS, ROLE_BADGE_STYLES } from "@/app/shared/utils/rbac"

import { AdminGameProfiles } from "./admin-game-profiles"
import { AdminUserAccess } from "./admin-user-access"
import { AdminVersionPermissions } from "./admin-version-permissions"
import { UserOverviewTab } from "./user-overview-tab"
import { UserRestrictionsTab } from "./user-restrictions-tab"

export type UserInspectorTab = "overview" | "access" | "restrictions" | "versions" | "profiles"

interface Props {
	userId: number | null
	activeTab: UserInspectorTab
	onTabChange: (tab: UserInspectorTab) => void
	selectedGame?: PermissionGameKey | null
	onSelectGame?: (game: PermissionGameKey | null) => void
	onClose: () => void
}

export function UserInspectorSheet({
	userId,
	activeTab,
	onTabChange,
	selectedGame = null,
	onSelectGame,
	onClose
}: Props) {
	const [cachedUserId, setCachedUserId] = useState<number | null>(userId)
	if (userId !== null && userId !== cachedUserId) {
		setCachedUserId(userId)
	}

	useEffect(() => {
		if (userId !== null) return
		const timer = window.setTimeout(() => setCachedUserId(null), 260)
		return () => window.clearTimeout(timer)
	}, [userId])

	const displayUserId = userId ?? cachedUserId

	const { user: currentUser } = useAuth()
	const canModerate = useHasCapability("users.moderate")
	const canManageSystemRoles = useHasCapability("roles.system.manage")
	const { data: summary, isLoading, error } = useAdminUserSummary(displayUserId)
	const revokeSessionsMutation = useRevokeUserSessions()

	const actorRank = currentUser?.maxRank ?? 0
	const isSelf = currentUser?.userId === displayUserId
	const canModerateTarget = Boolean(
		summary && !isSelf && (canManageSystemRoles || actorRank > summary.maxRank)
	)

	return (
		<Sheet open={userId !== null} onOpenChange={open => !open && onClose()}>
			<SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-3xl">
				<SheetHeader className="border-outline-variant/40 border-b px-5 pt-5 pb-4 pr-14">
					<div className="min-w-0 space-y-1.5">
						<SheetTitle className="truncate">
							{summary?.user.username || (displayUserId ? `User #${displayUserId}` : "User Inspector")}
						</SheetTitle>
						<SheetDescription className="flex flex-wrap items-center gap-2 text-xs">
							{displayUserId && (
								<Badge variant="outline" className="font-mono text-[11px] leading-none tabular-nums">
									ID #{displayUserId}
								</Badge>
							)}
							{summary && (
								<>
									<span
										className="bg-on-surface-variant/70 size-1.5 shrink-0 rounded-full"
										aria-hidden="true"
									/>
									<span className="inline-flex flex-wrap items-center gap-1.5">
										<span className="text-on-surface-variant text-[11px] font-medium leading-none">
											{summary.roles.length > 1 ? "Roles:" : "Role:"}
										</span>
										{(summary.roles.length > 0 ? summary.roles : ["member"]).map(slug => (
											<Badge
												key={slug}
												variant="outline"
												className={`h-5 rounded-full px-2 text-[11px] leading-none font-semibold capitalize ${ROLE_BADGE_STYLES[slug] ?? ""}`}
											>
												{slug}
											</Badge>
										))}
									</span>
								</>
							)}
							{summary?.restrictions.map(r => (
								<Badge key={r.id} variant="destructive" className="h-5 rounded-full px-2 text-[11px] leading-none">
									{RESTRICTION_SCOPE_LABELS[r.scope]?.label ?? r.scope}
								</Badge>
							))}
							{!summary && !displayUserId && <span>Loading account summary...</span>}
						</SheetDescription>
					</div>
				</SheetHeader>

				{displayUserId !== null && (
					<Tabs
						value={activeTab}
						onValueChange={v => onTabChange(v as UserInspectorTab)}
						className="flex min-h-0 flex-1 flex-col"
					>
						<div className="border-outline-variant/30 shrink-0 overflow-x-auto border-b px-5 py-2.5">
							<TabsList className="grid w-full min-w-[580px] grid-cols-5 sm:min-w-0">
								<TabsTrigger value="overview" className="w-full gap-1.5 px-2 text-xs leading-none">
									<UserIcon className="size-3.5 shrink-0" />
									Overview
								</TabsTrigger>
								<TabsTrigger value="access" className="w-full gap-1.5 px-2 text-xs leading-none">
									<ShieldCheckIcon className="size-3.5 shrink-0" />
									Roles &amp; Access
								</TabsTrigger>
								<TabsTrigger value="restrictions" className="w-full gap-1.5 px-2 text-xs leading-none">
									<ProhibitIcon className="size-3.5 shrink-0" />
									Restrictions
									{summary && summary.restrictions.length > 0 && (
										<Badge variant="destructive" className="ml-0.5 h-4 rounded-full px-1.5 text-[10px] leading-none">
											{summary.restrictions.length}
										</Badge>
									)}
								</TabsTrigger>
								<TabsTrigger value="versions" className="w-full gap-1.5 px-2 text-xs leading-none">
									<KeyIcon className="size-3.5 shrink-0" />
									Version Rules
								</TabsTrigger>
								<TabsTrigger value="profiles" className="w-full gap-1.5 px-2 text-xs leading-none">
									<GameControllerIcon className="size-3.5 shrink-0" />
									Profiles
								</TabsTrigger>
							</TabsList>
						</div>

						<ScrollArea className="min-h-0 flex-1">
							<div className="p-5">
								<TabsContent value="overview" className="mt-0">
									{isLoading ? (
										<div className="flex h-48 items-center justify-center">
											<Spinner size={26} />
										</div>
									) : error || !summary ? (
										<div className="bg-error-container text-on-error-container rounded-[16px] p-4 text-xs">
											Failed to load user summary.
										</div>
									) : (
										<UserOverviewTab summary={summary} canModerateTarget={canModerateTarget} />
									)}
								</TabsContent>

								<TabsContent value="access" className="mt-0">
									<AdminUserAccess userId={displayUserId} />
								</TabsContent>

								<TabsContent value="restrictions" className="mt-0">
									<UserRestrictionsTab userId={displayUserId} canModerateTarget={canModerateTarget} />
								</TabsContent>

								<TabsContent value="versions" className="mt-0">
									<AdminVersionPermissions userId={displayUserId} />
								</TabsContent>

								<TabsContent value="profiles" className="mt-0">
									<AdminGameProfiles
										userId={displayUserId}
										selectedGame={selectedGame}
										onSelectGame={onSelectGame}
									/>
								</TabsContent>
							</div>
						</ScrollArea>
					</Tabs>
				)}

				{displayUserId && canModerate && (isSelf || canModerateTarget) && (
					<SheetFooter className="border-outline-variant/40 mt-0 shrink-0 flex-row items-center justify-end border-t px-5 py-3.5">
						<Button
							type="button"
							size="sm"
							className="h-9 shrink-0 gap-1.5 border border-red-700/80 bg-red-900 text-xs leading-none text-white hover:bg-red-800"
							disabled={revokeSessionsMutation.isPending}
							onClick={() => revokeSessionsMutation.mutate(displayUserId)}
						>
							<SignOutIcon className="size-3.5 shrink-0" />
							<span className="leading-none">
								{revokeSessionsMutation.isPending ? "Revoking..." : "Force Logout"}
							</span>
						</Button>
					</SheetFooter>
				)}
			</SheetContent>
		</Sheet>
	)
}
