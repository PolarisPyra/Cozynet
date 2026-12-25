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
	SheetHeader,
	SheetTitle
} from "@/app/shared/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/shared/components/ui/tabs"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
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
	onClose: () => void
}

export function UserInspectorSheet({ userId, activeTab, onTabChange, onClose }: Props) {
	const { user: currentUser } = useAuth()
	const canModerate = useHasCapability("users.moderate")
	const canManageSystemRoles = useHasCapability("roles.system.manage")
	const { data: summary, isLoading, error } = useAdminUserSummary(userId)
	const revokeSessionsMutation = useRevokeUserSessions()

	const actorRank = currentUser?.maxRank ?? 0
	const isSelf = currentUser?.userId === userId
	const canModerateTarget = Boolean(
		summary && !isSelf && (canManageSystemRoles || actorRank > summary.maxRank)
	)

	return (
		<Sheet open={userId !== null} onOpenChange={open => !open && onClose()}>
			<SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-3xl">
				<SheetHeader className="border-outline-variant/40 border-b px-5 pt-5 pb-4 pr-14">
					<div className="flex flex-wrap items-start justify-between gap-3">
						<div className="min-w-0 space-y-1">
							<div className="flex flex-wrap items-center gap-2">
								<SheetTitle className="truncate">
									{summary?.user.username || (userId ? `User #${userId}` : "User Inspector")}
								</SheetTitle>
								{userId && (
									<Badge variant="outline" className="font-mono text-[11px] tabular-nums">
										ID #{userId}
									</Badge>
								)}
							</div>
							<SheetDescription className="flex flex-wrap items-center gap-1.5 text-xs">
								{summary ? (
									<>
										{(summary.roles.length > 0 ? summary.roles : ["member"]).map(slug => (
											<Badge
												key={slug}
												variant="outline"
												className={`h-5 rounded-md px-1.5 text-[10px] font-bold capitalize ${ROLE_BADGE_STYLES[slug] ?? ""}`}
											>
												{slug}
											</Badge>
										))}
										{summary.restrictions.map(r => (
											<Badge key={r.id} variant="destructive" className="h-5 rounded-md px-1.5 text-[10px]">
												{RESTRICTION_SCOPE_LABELS[r.scope]?.label ?? r.scope}
											</Badge>
										))}
									</>
								) : (
									<span>Loading account summary...</span>
								)}
							</SheetDescription>
						</div>

						{userId && canModerate && (isSelf || canModerateTarget) && (
							<Button
								type="button"
								size="sm"
								variant="tonal"
								className="h-8 shrink-0 text-xs"
								disabled={revokeSessionsMutation.isPending}
								onClick={() => revokeSessionsMutation.mutate(userId)}
							>
								<SignOutIcon className="size-3.5" />
								{revokeSessionsMutation.isPending ? "Revoking..." : "Force Logout"}
							</Button>
						)}
					</div>
				</SheetHeader>

				{userId !== null && (
					<Tabs
						value={activeTab}
						onValueChange={v => onTabChange(v as UserInspectorTab)}
						className="flex min-h-0 flex-1 flex-col"
					>
						<div className="border-outline-variant/30 shrink-0 border-b px-5 py-2.5">
							<TabsList className="w-full justify-start overflow-x-auto">
								<TabsTrigger value="overview" className="gap-1.5 text-xs">
									<UserIcon className="size-3.5" />
									Overview
								</TabsTrigger>
								<TabsTrigger value="access" className="gap-1.5 text-xs">
									<ShieldCheckIcon className="size-3.5" />
									Roles &amp; Access
								</TabsTrigger>
								<TabsTrigger value="restrictions" className="gap-1.5 text-xs">
									<ProhibitIcon className="size-3.5" />
									Restrictions
									{summary && summary.restrictions.length > 0 && (
										<Badge variant="destructive" className="ml-0.5 h-4 rounded-full px-1.5 text-[10px]">
											{summary.restrictions.length}
										</Badge>
									)}
								</TabsTrigger>
								<TabsTrigger value="versions" className="gap-1.5 text-xs">
									<KeyIcon className="size-3.5" />
									Version Rules
								</TabsTrigger>
								<TabsTrigger value="profiles" className="gap-1.5 text-xs">
									<GameControllerIcon className="size-3.5" />
									Profiles &amp; Options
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
									<AdminUserAccess userId={userId} />
								</TabsContent>

								<TabsContent value="restrictions" className="mt-0">
									<UserRestrictionsTab userId={userId} canModerateTarget={canModerateTarget} />
								</TabsContent>

								<TabsContent value="versions" className="mt-0">
									<AdminVersionPermissions userId={userId} />
								</TabsContent>

								<TabsContent value="profiles" className="mt-0">
									<AdminGameProfiles userId={userId} />
								</TabsContent>
							</div>
						</ScrollArea>
					</Tabs>
				)}
			</SheetContent>
		</Sheet>
	)
}
