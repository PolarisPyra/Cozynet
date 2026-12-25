import { useMemo, useState } from "react"

import { ClockIcon, DesktopIcon, GlobeIcon, KeyIcon, PlusIcon, SparkleIcon, TrashIcon } from "@phosphor-icons/react"

import {
	useAdminPresets,
	useApplyPresetToUser,
	useHasCapability
} from "@/app/features/admin/hooks"
import {
	type AdminVersionPermission,
	useAdminVersionPermissions,
	useDeleteAdminVersionPermission,
	useUpdateAdminVersionPermission,
	useUpsertAdminVersionPermission
} from "@/app/features/admin/hooks/use-admin-version-permissions"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { Switch } from "@/app/shared/components/ui/switch"
import { EmptyState } from "@/app/shared/pages/layout/layout"
import { useVersionCatalog } from "@/app/shared/hooks/use-version-catalog"
import {
	ALL_VERSIONS,
	formatVersionOptionLabel,
	isPermissionGameKey,
	PERMISSION_GAME_KEYS,
	PERMISSION_GAMES,
	type PermissionGameKey
} from "@/app/shared/utils/permissions"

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

export function AdminVersionPermissions({ userId }: Props) {
	const canManageVersions = useHasCapability("versions.manage")
	const canManageRoles = useHasCapability("users.roles.manage")
	const { data: permissions = [], isLoading, error } = useAdminVersionPermissions(userId)
	const { data: presets = [] } = useAdminPresets(canManageVersions || canManageRoles)
	const upsertMutation = useUpsertAdminVersionPermission()
	const updateMutation = useUpdateAdminVersionPermission()
	const deleteMutation = useDeleteAdminVersionPermission()
	const applyPresetMutation = useApplyPresetToUser()

	const [game, setGame] = useState<PermissionGameKey>("idac")
	const [version, setVersion] = useState<string>(String(ALL_VERSIONS))
	const [effect, setEffect] = useState<"allow" | "deny">("allow")
	const [maxRomVersion, setMaxRomVersion] = useState("")
	const [webAccess, setWebAccess] = useState(true)
	const [gameAccess, setGameAccess] = useState(true)
	const [expiresAt, setExpiresAt] = useState("")
	const [note, setNote] = useState("")

	const { getVersions, getVersionLabel, getRomHint } = useVersionCatalog()
	const versionOptions = useMemo(() => getVersions(game), [getVersions, game])

	const groupedPermissions = useMemo(() => {
		const groups = new Map<string, AdminVersionPermission[]>()
		for (const perm of permissions) {
			const list = groups.get(perm.game)
			if (list) list.push(perm)
			else groups.set(perm.game, [perm])
		}
		return [...groups.entries()]
	}, [permissions])

	const applicablePresets = useMemo(() => {
		return presets.filter(p => {
			if (p.roles.length > 0 && !canManageRoles) return false
			if (p.versions.length > 0 && !canManageVersions) return false
			return true
		})
	}, [presets, canManageRoles, canManageVersions])

	const handleGameChange = (nextGame: string) => {
		if (!isPermissionGameKey(nextGame)) return
		setGame(nextGame)
		setVersion(String(ALL_VERSIONS))
	}

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		const parsedVersion = Number(version)
		if (!Number.isInteger(parsedVersion)) return

		const trimmedRom = maxRomVersion.trim()
		const parsedRom = trimmedRom === "" ? null : Number(trimmedRom)
		if (parsedRom !== null && (!Number.isInteger(parsedRom) || parsedRom < 1)) return

		upsertMutation.mutate(
			{
				userId,
				game,
				version: parsedVersion,
				effect,
				maxRomVersion: parsedRom,
				webAccess,
				gameAccess,
				expiresAt: expiresAt.trim() ? new Date(expiresAt).toISOString() : null,
				note: note.trim() || null
			},
			{
				onSuccess: () => {
					setMaxRomVersion("")
					setExpiresAt("")
					setNote("")
				}
			}
		)
	}

	return (
		<div className="space-y-5">
			{applicablePresets.length > 0 && (
				<div className="bg-surface-container space-y-2.5 rounded-[20px] p-4">
					<div className="flex items-center gap-2">
						<SparkleIcon className="text-primary size-4" />
						<h3 className="font-display text-on-surface text-sm font-semibold">Quick Presets</h3>
					</div>
					<div className="flex flex-wrap gap-2">
						{applicablePresets.map(preset => (
							<Button
								key={preset.id}
								type="button"
								size="sm"
								variant="tonal"
								className="h-8 text-xs"
								disabled={applyPresetMutation.isPending}
								title={preset.description || undefined}
								onClick={() => applyPresetMutation.mutate({ userId, presetId: preset.id })}
							>
								<SparkleIcon className="size-3.5" />
								{preset.name}
								{preset.defaultDurationDays ? ` (${preset.defaultDurationDays}d)` : ""}
							</Button>
						))}
					</div>
				</div>
			)}

			{canManageVersions && (
				<form onSubmit={handleSubmit} className="bg-surface-container space-y-4 rounded-[20px] p-4">
					<div>
						<h3 className="font-display text-on-surface text-sm font-semibold">Add or Update Version Rule</h3>
						<p className="text-on-surface-variant text-xs">
							Allow rules grant access above public n-1 caps. Explicit Deny rules override Preview role and public
							access for that game/version.
						</p>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
						<div className="space-y-1.5">
							<Label htmlFor="perm-game" className="text-on-surface-variant text-xs font-medium">
								Game
							</Label>
							<Select value={game} onValueChange={handleGameChange}>
								<SelectTrigger id="perm-game" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{PERMISSION_GAME_KEYS.map(key => (
										<SelectItem key={key} value={key}>
											{PERMISSION_GAMES[key].label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="space-y-1.5">
							<Label htmlFor="perm-version" className="text-on-surface-variant text-xs font-medium">
								Version
							</Label>
							<Select value={version} onValueChange={setVersion}>
								<SelectTrigger id="perm-version" className="w-full">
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
							<Label htmlFor="perm-effect" className="text-on-surface-variant text-xs font-medium">
								Effect
							</Label>
							<Select value={effect} onValueChange={v => setEffect(v as "allow" | "deny")}>
								<SelectTrigger id="perm-effect" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="allow">Allow (grant)</SelectItem>
									<SelectItem value="deny">Deny (block)</SelectItem>
								</SelectContent>
							</Select>
						</div>

						<div className="space-y-1.5">
							<Label htmlFor="perm-max-rom" className="text-on-surface-variant text-xs font-medium">
								Max ROM (optional)
							</Label>
							<Input
								id="perm-max-rom"
								type="number"
								min={1}
								max={99999}
								value={maxRomVersion}
								onChange={e => setMaxRomVersion(e.target.value)}
								placeholder={getRomHint(game)}
								className="font-mono text-xs"
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label htmlFor="perm-expires" className="text-on-surface-variant text-xs font-medium">
								Expires At (optional)
							</Label>
							<Input
								id="perm-expires"
								type="datetime-local"
								value={expiresAt}
								onChange={e => setExpiresAt(e.target.value)}
								className="text-xs"
							/>
							<div className="flex flex-wrap gap-1.5 pt-0.5">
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
										onClick={() => setExpiresAt(getExpiryInputFromHours(opt.hours))}
									>
										{opt.label}
									</Button>
								))}
							</div>
						</div>

						<div className="space-y-1.5">
							<Label htmlFor="perm-note" className="text-on-surface-variant text-xs font-medium">
								Note (optional)
							</Label>
							<Input
								id="perm-note"
								maxLength={255}
								value={note}
								onChange={e => setNote(e.target.value)}
								placeholder="e.g. Season 6 beta cab"
								className="text-xs"
							/>
						</div>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-4 pt-1">
						<div className="flex flex-wrap items-center gap-5">
							<label className="flex cursor-pointer items-center gap-2.5">
								<Switch checked={webAccess} onCheckedChange={setWebAccess} />
								<div>
									<div className="text-on-surface text-xs font-semibold">Web Access</div>
									<div className="text-on-surface-variant text-[11px]">Web UI &amp; gated packs</div>
								</div>
							</label>

							<label className="flex cursor-pointer items-center gap-2.5">
								<Switch checked={gameAccess} onCheckedChange={setGameAccess} />
								<div>
									<div className="text-on-surface text-xs font-semibold">Cabinet Access</div>
									<div className="text-on-surface-variant text-[11px]">Owned arcades above cap</div>
								</div>
							</label>
						</div>

						<Button
							type="submit"
							size="sm"
							variant={effect === "deny" ? "destructive" : "default"}
							disabled={upsertMutation.isPending || (!webAccess && !gameAccess)}
						>
							<PlusIcon className="size-4" />
							{upsertMutation.isPending ? "Saving..." : effect === "deny" ? "Save Deny Rule" : "Save Allow Rule"}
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
					Failed to load version permissions.
				</div>
			) : groupedPermissions.length === 0 ? (
				<EmptyState
					icon={<KeyIcon className="size-10" />}
					title="No Version Rules"
					description="This user currently follows their role defaults and public n-1 caps."
				/>
			) : (
				<div className="space-y-4">
					{groupedPermissions.map(([gameKey, grants]) => {
						const label = isPermissionGameKey(gameKey) ? PERMISSION_GAMES[gameKey].label : gameKey
						return (
							<div key={gameKey} className="space-y-2">
								<div className="flex items-center gap-2 px-1">
									<span className="font-display text-on-surface text-xs font-semibold tracking-wide uppercase">
										{label}
									</span>
									<Badge variant="secondary" className="h-5 rounded-md px-1.5 text-[10px] tabular-nums">
										{grants.length}
									</Badge>
								</div>

								<div className="space-y-2">
									{grants.map(grant => {
										const expired = isExpired(grant.expiresAt)
										const expiryLabel = formatExpiry(grant.expiresAt)
										const isDeny = grant.effect === "deny"
										return (
											<div
												key={grant.id}
												className="bg-surface-container flex flex-col gap-3 rounded-[16px] p-3.5 sm:flex-row sm:items-center sm:justify-between"
											>
												<div className="min-w-0 space-y-1">
													<div className="flex flex-wrap items-center gap-1.5">
														<Badge
															variant={isDeny ? "destructive" : "default"}
															className="h-5 rounded-md px-1.5 text-[10px] font-bold uppercase"
														>
															{grant.effect}
														</Badge>
														<span className="text-on-surface text-sm font-semibold">
															{getVersionLabel(grant.game, grant.version)}
														</span>
														{grant.maxRomVersion !== null && (
															<Badge variant="outline" className="h-5 rounded-md font-mono text-[10px]">
																ROM &le; {grant.maxRomVersion}
															</Badge>
														)}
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

													{(grant.note || grant.grantedByUsername) && (
														<div className="text-on-surface-variant flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
															{grant.note && <span className="truncate">{grant.note}</span>}
															{grant.grantedByUsername && (
																<span className="text-[11px] opacity-80">
																	Set by {grant.grantedByUsername}
																</span>
															)}
														</div>
													)}
												</div>

												<div className="flex shrink-0 flex-wrap items-center gap-4">
													<label className="flex cursor-pointer items-center gap-2">
														<GlobeIcon className="text-on-surface-variant size-4" />
														<span className="text-on-surface-variant text-xs font-medium">Web</span>
														<Switch
															checked={grant.webAccess}
															disabled={
																!canManageVersions ||
																updateMutation.isPending ||
																(grant.webAccess && !grant.gameAccess)
															}
															onCheckedChange={checked =>
																updateMutation.mutate({
																	userId,
																	permId: grant.id,
																	data: { webAccess: checked }
																})
															}
														/>
													</label>

													<label className="flex cursor-pointer items-center gap-2">
														<DesktopIcon className="text-on-surface-variant size-4" />
														<span className="text-on-surface-variant text-xs font-medium">Cab</span>
														<Switch
															checked={grant.gameAccess}
															disabled={
																!canManageVersions ||
																updateMutation.isPending ||
																(grant.gameAccess && !grant.webAccess)
															}
															onCheckedChange={checked =>
																updateMutation.mutate({
																	userId,
																	permId: grant.id,
																	data: { gameAccess: checked }
																})
															}
														/>
													</label>

													{canManageVersions && (
														<Button
															type="button"
															variant="ghost"
															size="icon-sm"
															aria-label="Remove rule"
															disabled={deleteMutation.isPending}
															onClick={() => deleteMutation.mutate({ userId, permId: grant.id })}
															className="text-on-surface-variant hover:text-destructive"
														>
															<TrashIcon className="size-4" />
														</Button>
													)}
												</div>
											</div>
										)
									})}
								</div>
							</div>
						)
					})}
				</div>
			)}
		</div>
	)
}
