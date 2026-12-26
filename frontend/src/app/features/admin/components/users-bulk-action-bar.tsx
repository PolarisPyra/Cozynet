import { useState } from "react"

import {
	KeyIcon,
	ProhibitIcon,
	ShieldCheckIcon,
	SignOutIcon,
	SparkleIcon,
	XIcon
} from "@phosphor-icons/react"

import {
	type AdminAccessPreset,
	type AdminRoleDefinition,
	useAdminBulkAction,
	useHasCapability
} from "@/app/features/admin/hooks"
import { Button } from "@/components/primitives/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from "@/components/composed/dialog"
import { Input } from "@/components/primitives/input"
import { Label } from "@/components/primitives/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/composed/select"
import { Switch } from "@/components/primitives/switch"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { useVersionCatalog } from "@/app/shared/hooks/use-version-catalog"
import {
	ALL_VERSIONS,
	formatVersionOptionLabel,
	PERMISSION_GAME_KEYS,
	PERMISSION_GAMES,
	type PermissionGameKey
} from "@/app/shared/utils/permissions"
import {
	DIANA_RESTRICTION_SCOPES,
	type DianaRestrictionScope,
	RESTRICTION_SCOPE_LABELS
} from "@/app/shared/utils/rbac"

import { getExpiryInputFromHours } from "../types"

interface Props {
	selectedUserIds: number[]
	allRoles: AdminRoleDefinition[]
	presets: AdminAccessPreset[]
	onClearSelection: () => void
}

type BulkDialogKind = "role" | "preset" | "version" | "restrict" | null

export function UsersBulkActionBar({ selectedUserIds, allRoles, presets, onClearSelection }: Props) {
	const { user: currentUser } = useAuth()
	const canManageRoles = useHasCapability("users.roles.manage")
	const canManageSystemRoles = useHasCapability("roles.system.manage")
	const canManageVersions = useHasCapability("versions.manage")
	const canModerate = useHasCapability("users.moderate")
	const actorRank = currentUser?.maxRank ?? 0

	const bulkMutation = useAdminBulkAction()
	const { getVersions, getRomHint } = useVersionCatalog(selectedUserIds.length > 0)
	const [dialogKind, setDialogKind] = useState<BulkDialogKind>(null)

	// Role state
	const [roleMode, setRoleMode] = useState<"assign" | "revoke">("assign")
	const [roleSlug, setRoleSlug] = useState("preview")
	const [roleExpires, setRoleExpires] = useState("")
	const [roleNote, setRoleNote] = useState("")

	// Preset state
	const [presetId, setPresetId] = useState("")
	const [presetExpires, setPresetExpires] = useState("")
	const [presetNote, setPresetNote] = useState("")

	// Version rule state
	const [verGame, setVerGame] = useState<PermissionGameKey>("chunithm")
	const [verId, setVerId] = useState(String(ALL_VERSIONS))
	const [verEffect, setVerEffect] = useState<"allow" | "deny">("allow")
	const [verMaxRom, setVerMaxRom] = useState("")
	const [verWeb, setVerWeb] = useState(true)
	const [verCab, setVerCab] = useState(true)
	const [verExpires, setVerExpires] = useState("")
	const [verNote, setVerNote] = useState("")

	// Restrict state
	const [restrScope, setRestrScope] = useState<DianaRestrictionScope>("global")
	const [restrGame, setRestrGame] = useState<string>("none")
	const [restrReason, setRestrReason] = useState("")
	const [restrNote, setRestrNote] = useState("")
	const [restrExpires, setRestrExpires] = useState("")

	if (selectedUserIds.length === 0) return null

	const assignableRoles = allRoles.filter(r => canManageSystemRoles || r.rank < actorRank)
	const versionOptions = getVersions(verGame)

	const scopeNeedsGame = restrScope === "game"
	const scopeAllowsGame =
		restrScope === "game" || restrScope === "leaderboard" || restrScope === "score_import" || restrScope === "rivals"

	const onDone = () => {
		setDialogKind(null)
		onClearSelection()
	}

	const handleSubmitRole = (e: React.FormEvent) => {
		e.preventDefault()
		if (!roleSlug) return
		if (roleMode === "assign") {
			bulkMutation.mutate(
				{
					action: "assign_role",
					userIds: selectedUserIds,
					roleSlug,
					expiresAt: roleExpires.trim() ? new Date(roleExpires).toISOString() : null,
					note: roleNote.trim() || null
				},
				{ onSuccess: onDone }
			)
		} else {
			bulkMutation.mutate(
				{ action: "revoke_role", userIds: selectedUserIds, roleSlug },
				{ onSuccess: onDone }
			)
		}
	}

	const handleSubmitPreset = (e: React.FormEvent) => {
		e.preventDefault()
		const pid = Number(presetId)
		if (!Number.isInteger(pid) || pid <= 0) return
		bulkMutation.mutate(
			{
				action: "apply_preset",
				userIds: selectedUserIds,
				presetId: pid,
				...(presetExpires.trim() ? { expiresAt: new Date(presetExpires).toISOString() } : {}),
				note: presetNote.trim() || null
			},
			{ onSuccess: onDone }
		)
	}

	const handleSubmitVersion = (e: React.FormEvent) => {
		e.preventDefault()
		const parsedVer = Number(verId)
		const parsedRom = verMaxRom.trim() ? Number(verMaxRom.trim()) : null
		bulkMutation.mutate(
			{
				action: "upsert_version_rule",
				userIds: selectedUserIds,
				game: verGame,
				version: parsedVer,
				effect: verEffect,
				maxRomVersion: parsedRom,
				webAccess: verWeb,
				gameAccess: verCab,
				expiresAt: verExpires.trim() ? new Date(verExpires).toISOString() : null,
				note: verNote.trim() || null
			},
			{ onSuccess: onDone }
		)
	}

	const handleSubmitRestrict = (e: React.FormEvent) => {
		e.preventDefault()
		if (!restrReason.trim()) return
		const gameVal =
			scopeAllowsGame && restrGame !== "none" ? (restrGame as PermissionGameKey) : null
		if (scopeNeedsGame && !gameVal) return
		bulkMutation.mutate(
			{
				action: "restrict",
				userIds: selectedUserIds,
				scope: restrScope,
				game: gameVal,
				reason: restrReason.trim(),
				note: restrNote.trim() || null,
				expiresAt: restrExpires.trim() ? new Date(restrExpires).toISOString() : null
			},
			{ onSuccess: onDone }
		)
	}

	return (
		<>
			<div className="bg-surface-container-highest border-outline-variant/40 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[20px] border px-3.5 py-2 shadow-sm">
				<div className="flex items-center gap-2">
					<span className="bg-primary text-on-primary rounded-full px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums">
						{selectedUserIds.length}
					</span>
					<span className="text-on-surface text-xs font-semibold">
						user{selectedUserIds.length === 1 ? "" : "s"} selected
					</span>
				</div>

				<div className="flex flex-wrap items-center gap-1.5">
					{canManageRoles && assignableRoles.length > 0 && (
						<Button size="sm" variant="tonal" className="h-8 text-xs" onClick={() => setDialogKind("role")}>
							<ShieldCheckIcon className="size-3.5" />
							Role
						</Button>
					)}
					{(canManageRoles || canManageVersions) && presets.length > 0 && (
						<Button
							size="sm"
							variant="tonal"
							className="h-8 text-xs"
							onClick={() => {
								setPresetId(String(presets[0]?.id ?? ""))
								setDialogKind("preset")
							}}
						>
							<SparkleIcon className="size-3.5" />
							Apply Preset
						</Button>
					)}
					{canManageVersions && (
						<Button size="sm" variant="tonal" className="h-8 text-xs" onClick={() => setDialogKind("version")}>
							<KeyIcon className="size-3.5" />
							Version Rule
						</Button>
					)}
					{canModerate && (
						<Button
							size="sm"
							variant="tonal"
							className="text-error hover:bg-error-container hover:text-on-error-container h-8 text-xs"
							onClick={() => setDialogKind("restrict")}
						>
							<ProhibitIcon className="size-3.5" />
							Restrict
						</Button>
					)}
					{canModerate && (
						<Button
							size="sm"
							variant="tonal"
							className="h-8 text-xs"
							disabled={bulkMutation.isPending}
							onClick={() =>
								bulkMutation.mutate(
									{ action: "revoke_sessions", userIds: selectedUserIds },
									{ onSuccess: onClearSelection }
								)
							}
						>
							<SignOutIcon className="size-3.5" />
							Force Logout
						</Button>
					)}
					<Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={onClearSelection}>
						<XIcon className="size-4" />
					</Button>
				</div>
			</div>

			{/* Bulk Role Dialog */}
			<Dialog open={dialogKind === "role"} onOpenChange={open => !open && setDialogKind(null)}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Bulk Role Update</DialogTitle>
						<DialogDescription>
							Assign or revoke a role across {selectedUserIds.length} selected users.
						</DialogDescription>
					</DialogHeader>
					<form onSubmit={handleSubmitRole} className="space-y-4 pt-1">
						<div className="grid grid-cols-2 gap-3">
							<div className="space-y-1.5">
								<Label className="text-xs">Action</Label>
								<Select value={roleMode} onValueChange={v => setRoleMode(v as "assign" | "revoke")}>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="assign">Assign Role</SelectItem>
										<SelectItem value="revoke">Revoke Role</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1.5">
								<Label className="text-xs">Role</Label>
								<Select value={roleSlug} onValueChange={setRoleSlug}>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{assignableRoles.map(r => (
											<SelectItem key={r.slug} value={r.slug}>
												{r.name} (r{r.rank})
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>
						{roleMode === "assign" && (
							<>
								<div className="space-y-1.5">
									<Label className="text-xs">Expires At (optional)</Label>
									<Input
										type="datetime-local"
										value={roleExpires}
										onChange={e => setRoleExpires(e.target.value)}
										className="text-xs"
									/>
									<div className="flex flex-wrap gap-1.5 pt-1">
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
												onClick={() => setRoleExpires(getExpiryInputFromHours(opt.hours))}
											>
												{opt.label}
											</Button>
										))}
									</div>
								</div>
								<div className="space-y-1.5">
									<Label className="text-xs">Note (optional)</Label>
									<Input
										maxLength={255}
										value={roleNote}
										onChange={e => setRoleNote(e.target.value)}
										placeholder="Reason or cohort"
										className="text-xs"
									/>
								</div>
							</>
						)}
						<DialogFooter>
							<Button type="button" variant="tonal" onClick={() => setDialogKind(null)}>
								Cancel
							</Button>
							<Button type="submit" disabled={bulkMutation.isPending}>
								{bulkMutation.isPending ? "Applying..." : "Apply to Selected"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			{/* Bulk Preset Dialog */}
			<Dialog open={dialogKind === "preset"} onOpenChange={open => !open && setDialogKind(null)}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Apply Access Preset</DialogTitle>
						<DialogDescription>
							Apply a preset bundle to {selectedUserIds.length} selected users.
						</DialogDescription>
					</DialogHeader>
					<form onSubmit={handleSubmitPreset} className="space-y-4 pt-1">
						<div className="space-y-1.5">
							<Label className="text-xs">Preset</Label>
							<Select value={presetId} onValueChange={setPresetId}>
								<SelectTrigger className="w-full">
									<SelectValue placeholder="Choose a preset" />
								</SelectTrigger>
								<SelectContent>
									{presets.map(p => (
										<SelectItem key={p.id} value={String(p.id)}>
											{p.name} ({p.roles.length} roles, {p.versions.length} rules)
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1.5">
							<Label className="text-xs">Override Expiry (optional; leave blank for preset default)</Label>
							<Input
								type="datetime-local"
								value={presetExpires}
								onChange={e => setPresetExpires(e.target.value)}
								className="text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label className="text-xs">Note (optional)</Label>
							<Input
								maxLength={255}
								value={presetNote}
								onChange={e => setPresetNote(e.target.value)}
								placeholder="e.g. Beta tester wave 2"
								className="text-xs"
							/>
						</div>
						<DialogFooter>
							<Button type="button" variant="tonal" onClick={() => setDialogKind(null)}>
								Cancel
							</Button>
							<Button type="submit" disabled={bulkMutation.isPending || !presetId}>
								{bulkMutation.isPending ? "Applying..." : "Apply Preset"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			{/* Bulk Version Rule Dialog */}
			<Dialog open={dialogKind === "version"} onOpenChange={open => !open && setDialogKind(null)}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>Bulk Version Rule</DialogTitle>
						<DialogDescription>
							Create or update a version allow/deny rule for {selectedUserIds.length} selected users.
						</DialogDescription>
					</DialogHeader>
					<form onSubmit={handleSubmitVersion} className="space-y-4 pt-1">
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
							<div className="space-y-1.5">
								<Label className="text-xs">Game</Label>
								<Select
									value={verGame}
									onValueChange={v => {
										setVerGame(v as PermissionGameKey)
										setVerId(String(ALL_VERSIONS))
									}}
								>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{PERMISSION_GAME_KEYS.map(k => (
											<SelectItem key={k} value={k}>
												{PERMISSION_GAMES[k].label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1.5">
								<Label className="text-xs">Version</Label>
								<Select value={verId} onValueChange={setVerId}>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value={String(ALL_VERSIONS)}>All Versions</SelectItem>
										{versionOptions.map(opt => (
											<SelectItem key={opt.internalVersion} value={String(opt.internalVersion)}>
												{formatVersionOptionLabel(opt)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1.5">
								<Label className="text-xs">Effect</Label>
								<Select value={verEffect} onValueChange={v => setVerEffect(v as "allow" | "deny")}>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="allow">Allow</SelectItem>
										<SelectItem value="deny">Deny (override)</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<div className="space-y-1.5">
								<Label className="text-xs">Max ROM Version (optional)</Label>
								<Input
									type="number"
									min={1}
									max={99999}
									value={verMaxRom}
									onChange={e => setVerMaxRom(e.target.value)}
									placeholder={getRomHint(verGame)}
									className="font-mono text-xs"
								/>
							</div>
							<div className="space-y-1.5">
								<Label className="text-xs">Expires At (optional)</Label>
								<Input
									type="datetime-local"
									value={verExpires}
									onChange={e => setVerExpires(e.target.value)}
									className="text-xs"
								/>
							</div>
						</div>
						<div className="space-y-1.5">
							<Label className="text-xs">Note (optional)</Label>
							<Input
								maxLength={255}
								value={verNote}
								onChange={e => setVerNote(e.target.value)}
								placeholder="Reason for rule"
								className="text-xs"
							/>
						</div>
						<div className="flex items-center gap-6">
							<label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
								<Switch checked={verWeb} onCheckedChange={setVerWeb} />
								Web Access
							</label>
							<label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
								<Switch checked={verCab} onCheckedChange={setVerCab} />
								Cabinet Access
							</label>
						</div>
						<DialogFooter>
							<Button type="button" variant="tonal" onClick={() => setDialogKind(null)}>
								Cancel
							</Button>
							<Button type="submit" disabled={bulkMutation.isPending || (!verWeb && !verCab)}>
								{bulkMutation.isPending ? "Saving..." : "Save Rule"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			{/* Bulk Restrict Dialog */}
			<Dialog open={dialogKind === "restrict"} onOpenChange={open => !open && setDialogKind(null)}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Bulk Restrict Users</DialogTitle>
						<DialogDescription>
							Apply a scoped restriction to {selectedUserIds.length} selected users.
						</DialogDescription>
					</DialogHeader>
					<form onSubmit={handleSubmitRestrict} className="space-y-4 pt-1">
						<div className="space-y-1.5">
							<Label className="text-xs">Scope</Label>
							<Select
								value={restrScope}
								onValueChange={v => {
									const next = v as DianaRestrictionScope
									setRestrScope(next)
									if (next === "game" && restrGame === "none") setRestrGame("chunithm")
									if (next === "global" || next === "web" || next === "cabinet") setRestrGame("none")
								}}
							>
								<SelectTrigger className="w-full">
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
								<Label className="text-xs">Game {scopeNeedsGame ? "(required)" : "(optional)"}</Label>
								<Select value={restrGame} onValueChange={setRestrGame}>
									<SelectTrigger className="w-full">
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
						<div className="space-y-1.5">
							<Label className="text-xs">Reason (shown to user)</Label>
							<Input
								required
								maxLength={255}
								value={restrReason}
								onChange={e => setRestrReason(e.target.value)}
								placeholder="e.g. Score manipulation review"
								className="text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label className="text-xs">Duration / Expires At</Label>
							<Input
								type="datetime-local"
								value={restrExpires}
								onChange={e => setRestrExpires(e.target.value)}
								className="text-xs"
							/>
							<div className="flex flex-wrap gap-1.5 pt-1">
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
										onClick={() => setRestrExpires(getExpiryInputFromHours(opt.hours))}
									>
										{opt.label}
									</Button>
								))}
							</div>
						</div>
						<div className="space-y-1.5">
							<Label className="text-xs">Internal Staff Note (optional)</Label>
							<Input
								maxLength={512}
								value={restrNote}
								onChange={e => setRestrNote(e.target.value)}
								placeholder="Private context for admins"
								className="text-xs"
							/>
						</div>
						<DialogFooter>
							<Button type="button" variant="tonal" onClick={() => setDialogKind(null)}>
								Cancel
							</Button>
							<Button
								type="submit"
								variant="destructive"
								disabled={bulkMutation.isPending || !restrReason.trim()}
							>
								{bulkMutation.isPending ? "Applying..." : "Apply Restriction"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>
		</>
	)
}
