import { useState } from "react"

import { ClockIcon, ProhibitIcon, ShieldCheckIcon, TrashIcon } from "@phosphor-icons/react"

import {
	useAdminUserRestrictions,
	useCreateUserRestriction,
	useHasCapability,
	useRevokeUserRestriction
} from "@/app/features/admin/hooks"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { EmptyState } from "@/app/shared/pages/layout/layout"
import {
	PERMISSION_GAME_KEYS,
	PERMISSION_GAMES,
	type PermissionGameKey,
	isPermissionGameKey
} from "@/app/shared/utils/permissions"
import {
	DIANA_RESTRICTION_SCOPES,
	type DianaRestrictionScope,
	RESTRICTION_SCOPE_LABELS
} from "@/app/shared/utils/rbac"

import { getExpiryInputFromHours } from "../types"

interface Props {
	userId: number
	canModerateTarget: boolean
}

const formatTimestamp = (ts: string | null) => {
	if (!ts) return null
	const d = new Date(ts)
	if (Number.isNaN(d.getTime())) return ts
	return d.toLocaleString(undefined, {
		year: "numeric",
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit"
	})
}

export function UserRestrictionsTab({ userId, canModerateTarget }: Props) {
	const canModerate = useHasCapability("users.moderate") && canModerateTarget
	const { data: restrictions = [], isLoading, error } = useAdminUserRestrictions(userId)
	const createMutation = useCreateUserRestriction()
	const revokeMutation = useRevokeUserRestriction()

	const [scope, setScope] = useState<DianaRestrictionScope>("global")
	const [game, setGame] = useState<string>("none")
	const [reason, setReason] = useState("")
	const [note, setNote] = useState("")
	const [expiresAt, setExpiresAt] = useState("")
	const [revokingId, setRevokingId] = useState<number | null>(null)
	const [revokeReason, setRevokeReason] = useState("")

	const scopeNeedsGame = scope === "game"
	const scopeAllowsGame =
		scope === "game" || scope === "leaderboard" || scope === "score_import" || scope === "rivals"

	const activeList = restrictions.filter(r => r.isActive)
	const historyList = restrictions.filter(r => !r.isActive)

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		if (!reason.trim()) return
		const resolvedGame =
			scopeAllowsGame && game !== "none" && isPermissionGameKey(game) ? (game as PermissionGameKey) : null
		if (scopeNeedsGame && !resolvedGame) return

		createMutation.mutate(
			{
				userId,
				scope,
				game: resolvedGame,
				reason: reason.trim(),
				note: note.trim() || null,
				expiresAt: expiresAt.trim() ? new Date(expiresAt).toISOString() : null
			},
			{
				onSuccess: () => {
					setReason("")
					setNote("")
					setExpiresAt("")
				}
			}
		)
	}

	return (
		<div className="space-y-5">
			{canModerate && (
				<form onSubmit={handleSubmit} className="bg-surface-container space-y-4 rounded-[20px] p-4">
					<div>
						<h3 className="font-display text-on-surface text-sm font-semibold">Add Restriction</h3>
						<p className="text-on-surface-variant text-xs">
							{RESTRICTION_SCOPE_LABELS[scope].description}
						</p>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label htmlFor="restr-scope" className="text-on-surface-variant text-xs font-medium">
								Scope
							</Label>
							<Select
								value={scope}
								onValueChange={v => {
									const next = v as DianaRestrictionScope
									setScope(next)
									if (next === "game" && game === "none") setGame("chunithm")
									if (next === "global" || next === "web" || next === "cabinet") setGame("none")
								}}
							>
								<SelectTrigger id="restr-scope" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{DIANA_RESTRICTION_SCOPES.map(s => (
										<SelectItem key={s} value={s}>
											{RESTRICTION_SCOPE_LABELS[s].label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						{scopeAllowsGame && (
							<div className="space-y-1.5">
								<Label htmlFor="restr-game" className="text-on-surface-variant text-xs font-medium">
									Game {scopeNeedsGame ? "(required)" : "(optional)"}
								</Label>
								<Select value={game} onValueChange={setGame}>
									<SelectTrigger id="restr-game" className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{!scopeNeedsGame && <SelectItem value="none">All Games</SelectItem>}
										{PERMISSION_GAME_KEYS.map(k => (
											<SelectItem key={k} value={k}>
												{PERMISSION_GAMES[k].label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						)}
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label htmlFor="restr-reason" className="text-on-surface-variant text-xs font-medium">
								Reason (shown to user)
							</Label>
							<Input
								id="restr-reason"
								required
								maxLength={255}
								value={reason}
								onChange={e => setReason(e.target.value)}
								placeholder="e.g. Suspected score tampering"
								className="text-xs"
							/>
						</div>

						<div className="space-y-1.5">
							<Label htmlFor="restr-expires" className="text-on-surface-variant text-xs font-medium">
								Expires At (leave blank for permanent)
							</Label>
							<Input
								id="restr-expires"
								type="datetime-local"
								value={expiresAt}
								onChange={e => setExpiresAt(e.target.value)}
								className="text-xs"
							/>
						</div>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-1.5">
							<span className="text-on-surface-variant text-[11px]">Duration:</span>
							{[
								{ label: "1h", hours: 1 },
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
									onClick={() => setExpiresAt(getExpiryInputFromHours(opt.hours))}
								>
									{opt.label}
								</Button>
							))}
						</div>
					</div>

					<div className="flex flex-col gap-3 sm:flex-row sm:items-end">
						<div className="flex-1 space-y-1.5">
							<Label htmlFor="restr-note" className="text-on-surface-variant text-xs font-medium">
								Staff Note (internal, optional)
							</Label>
							<Input
								id="restr-note"
								maxLength={512}
								value={note}
								onChange={e => setNote(e.target.value)}
								placeholder="Ticket link or evidence reference"
								className="text-xs"
							/>
						</div>
						<Button
							type="submit"
							size="sm"
							variant="destructive"
							disabled={createMutation.isPending || !reason.trim()}
						>
							<ProhibitIcon className="size-4" />
							{createMutation.isPending ? "Applying..." : "Apply Restriction"}
						</Button>
					</div>
				</form>
			)}

			{isLoading ? (
				<div className="flex h-36 items-center justify-center">
					<Spinner size={24} />
				</div>
			) : error ? (
				<div className="bg-error-container text-on-error-container rounded-[16px] p-4 text-xs">
					Failed to load restrictions.
				</div>
			) : restrictions.length === 0 ? (
				<EmptyState
					icon={<ShieldCheckIcon className="size-10" />}
					title="Clean Standing"
					description="This user has no active or historical restrictions."
				/>
			) : (
				<div className="space-y-4">
					{activeList.length > 0 && (
						<div className="space-y-2">
							<h4 className="font-display text-on-surface px-1 text-xs font-semibold uppercase tracking-wide">
								Active Restrictions ({activeList.length})
							</h4>
							{activeList.map(r => (
								<div key={r.id} className="bg-surface-container space-y-2.5 rounded-[16px] p-3.5">
									<div className="flex flex-wrap items-start justify-between gap-2">
										<div className="min-w-0 space-y-1">
											<div className="flex flex-wrap items-center gap-1.5">
												<Badge variant="destructive" className="h-5.5 rounded-md px-2 text-[11px] font-bold">
													{RESTRICTION_SCOPE_LABELS[r.scope]?.label ?? r.scope}
												</Badge>
												{r.game && (
													<Badge variant="outline" className="h-5.5 rounded-md px-2 text-[11px]">
														{PERMISSION_GAMES[r.game]?.label ?? r.game}
													</Badge>
												)}
												{r.expiresAt ? (
													<Badge variant="secondary" className="h-5.5 gap-1 rounded-md text-[10px]">
														<ClockIcon className="size-3" />
														Until {formatTimestamp(r.expiresAt)}
													</Badge>
												) : (
													<Badge variant="secondary" className="h-5.5 rounded-md text-[10px]">
														Permanent
													</Badge>
												)}
											</div>
											<p className="text-on-surface text-xs font-medium">{r.reason}</p>
											{r.note && (
												<p className="text-on-surface-variant text-[11px]">Staff note: {r.note}</p>
											)}
											<p className="text-on-surface-variant text-[11px] opacity-80">
												Issued {formatTimestamp(r.createdAt)}
												{r.createdByUsername ? ` by ${r.createdByUsername}` : ""}
											</p>
										</div>

										{canModerate && revokingId !== r.id && (
											<Button
												type="button"
												size="sm"
												variant="tonal"
												onClick={() => {
													setRevokingId(r.id)
													setRevokeReason("")
												}}
											>
												<TrashIcon className="size-3.5" />
												Revoke
											</Button>
										)}
									</div>

									{canModerate && revokingId === r.id && (
										<div className="border-outline-variant/40 flex flex-wrap items-center gap-2 border-t pt-2.5">
											<Input
												value={revokeReason}
												onChange={e => setRevokeReason(e.target.value)}
												placeholder="Optional revoke reason (e.g. Appeal accepted)"
												className="h-8 flex-1 text-xs"
												maxLength={255}
											/>
											<Button
												type="button"
												size="sm"
												variant="ghost"
												className="h-8 text-xs"
												onClick={() => setRevokingId(null)}
											>
												Cancel
											</Button>
											<Button
												type="button"
												size="sm"
												className="h-8 text-xs"
												disabled={revokeMutation.isPending}
												onClick={() =>
													revokeMutation.mutate(
														{
															userId,
															restrictionId: r.id,
															revokeReason: revokeReason.trim() || null
														},
														{ onSuccess: () => setRevokingId(null) }
													)
												}
											>
												Confirm Revoke
											</Button>
										</div>
									)}
								</div>
							))}
						</div>
					)}

					{historyList.length > 0 && (
						<div className="space-y-2">
							<h4 className="font-display text-on-surface-variant px-1 text-xs font-semibold uppercase tracking-wide">
								History ({historyList.length})
							</h4>
							{historyList.map(r => (
								<div key={r.id} className="bg-surface-container-low space-y-1 rounded-[14px] p-3 opacity-80">
									<div className="flex flex-wrap items-center gap-1.5">
										<Badge variant="secondary" className="h-5 rounded-md px-1.5 text-[10px]">
											{RESTRICTION_SCOPE_LABELS[r.scope]?.label ?? r.scope}
										</Badge>
										{r.game && (
											<Badge variant="outline" className="h-5 rounded-md px-1.5 text-[10px]">
												{PERMISSION_GAMES[r.game]?.label ?? r.game}
											</Badge>
										)}
										<Badge variant="outline" className="h-5 rounded-md px-1.5 text-[10px]">
											{r.revokedAt ? "Revoked" : "Expired"}
										</Badge>
									</div>
									<p className="text-on-surface text-xs">{r.reason}</p>
									<p className="text-on-surface-variant text-[11px]">
										Issued {formatTimestamp(r.createdAt)}
										{r.createdByUsername ? ` by ${r.createdByUsername}` : ""}
										{r.revokedAt
											? ` · Revoked ${formatTimestamp(r.revokedAt)}${r.revokedByUsername ? ` by ${r.revokedByUsername}` : ""}${r.revokeReason ? ` (${r.revokeReason})` : ""}`
											: r.expiresAt
												? ` · Expired ${formatTimestamp(r.expiresAt)}`
												: ""}
									</p>
								</div>
							))}
						</div>
					)}
				</div>
			)}
		</div>
	)
}
