import { useState } from "react"

import { ClockIcon, DesktopIcon, PlusIcon, ProhibitIcon, SparkleIcon, TrashIcon } from "@phosphor-icons/react"

import {
	type AdminAccessPreset,
	type AdminArcadeRecord,
	useAdminPresets,
	useApplyArcadePreset,
	useDeleteArcadeVersionRule,
	useHasCapability,
	useUpdateMachineRestriction,
	useUpsertArcadeVersionRule
} from "@/app/features/admin/hooks"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle
} from "@/app/shared/components/ui/dialog"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { ScrollArea } from "@/app/shared/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { Switch } from "@/app/shared/components/ui/switch"
import { useVersionCatalog } from "@/app/shared/hooks/use-version-catalog"
import {
	ALL_VERSIONS,
	formatVersionOptionLabel,
	isPermissionGameKey,
	PERMISSION_GAME_KEYS,
	PERMISSION_GAMES,
	type PermissionGameKey
} from "@/app/shared/utils/permissions"

import { getArcadeLabel } from "../types"

interface Props {
	arcade: AdminArcadeRecord | null
	onClose: () => void
}

export function ArcadeRulesDialog({ arcade, onClose }: Props) {
	if (!arcade) return null
	const dialogKey = `${arcade.id}:${arcade.machineId}:${arcade.machineRestriction?.updatedAt ?? "none"}`
	return <ArcadeRulesDialogInner key={dialogKey} arcade={arcade} onClose={onClose} />
}

const PREVIEW_ROLE_SLUGS = new Set(["preview", "admin", "owner"])

const isCabinetPreset = (preset: AdminAccessPreset): boolean =>
	preset.versions.some(v => v.gameAccess) || preset.roles.some(r => PREVIEW_ROLE_SLUGS.has(r.slug))

function ArcadeRulesDialogInner({ arcade, onClose }: { arcade: AdminArcadeRecord; onClose: () => void }) {
	const canManage = useHasCapability("arcades.manage")
	const upsertRule = useUpsertArcadeVersionRule()
	const deleteRule = useDeleteArcadeVersionRule()
	const applyPreset = useApplyArcadePreset()
	const updateMachineRestriction = useUpdateMachineRestriction()
	const { data: presets = [] } = useAdminPresets(canManage)

	const cabinetPresets = presets.filter(isCabinetPreset)

	const mr = arcade.machineRestriction
	// Machine restriction form state
	const [isDisabled, setIsDisabled] = useState(Boolean(mr?.isDisabled))
	const [machineGame, setMachineGame] = useState<string>(mr?.game ?? "none")
	const [machineMaxRom, setMachineMaxRom] = useState(
		mr?.maxRomVersion !== null && mr?.maxRomVersion !== undefined ? String(mr.maxRomVersion) : ""
	)
	const [machineReason, setMachineReason] = useState(mr?.reason ?? "")
	const [machineExpires, setMachineExpires] = useState(mr?.expiresAt ? mr.expiresAt.slice(0, 16) : "")

	// Preset assignment form state
	const [selectedPresetId, setSelectedPresetId] = useState("")
	const [presetExpires, setPresetExpires] = useState("")
	const [presetNote, setPresetNote] = useState("")

	// Arcade version rule form state
	const [ruleGame, setRuleGame] = useState<PermissionGameKey>("chunithm")
	const [ruleVersion, setRuleVersion] = useState(String(ALL_VERSIONS))
	const [ruleEffect, setRuleEffect] = useState<"allow" | "deny" | "cap">("cap")
	const [ruleMaxRom, setRuleMaxRom] = useState("")
	const [ruleExpires, setRuleExpires] = useState("")
	const [ruleNote, setRuleNote] = useState("")

	const { getVersions, getVersionLabel, getRomHint } = useVersionCatalog()
	const versionOptions = getVersions(ruleGame)

	const handleSaveMachine = (e: React.FormEvent) => {
		e.preventDefault()
		const parsedRom = machineMaxRom.trim() ? Number(machineMaxRom.trim()) : null
		updateMachineRestriction.mutate({
			machineId: arcade.machineId,
			isDisabled,
			game:
				machineGame !== "none" && isPermissionGameKey(machineGame)
					? (machineGame as PermissionGameKey)
					: null,
			maxRomVersion: parsedRom,
			reason: machineReason.trim() || null,
			expiresAt: machineExpires.trim() ? new Date(machineExpires).toISOString() : null
		})
	}

	const handleClearMachine = () => {
		updateMachineRestriction.mutate(
			{
				machineId: arcade.machineId,
				isDisabled: false,
				game: null,
				maxRomVersion: null,
				reason: null,
				expiresAt: null
			},
			{
				onSuccess: () => {
					setIsDisabled(false)
					setMachineGame("none")
					setMachineMaxRom("")
					setMachineReason("")
					setMachineExpires("")
				}
			}
		)
	}

	const selectedPreset = cabinetPresets.find(p => String(p.id) === selectedPresetId) ?? null

	const handleApplyPreset = (e: React.FormEvent) => {
		e.preventDefault()
		const pid = Number(selectedPresetId)
		if (!Number.isInteger(pid) || pid <= 0) return
		applyPreset.mutate(
			{
				arcadeId: arcade.id,
				presetId: pid,
				expiresAt: presetExpires.trim() ? new Date(presetExpires).toISOString() : null,
				note: presetNote.trim() || null
			},
			{
				onSuccess: () => {
					setSelectedPresetId("")
					setPresetExpires("")
					setPresetNote("")
				}
			}
		)
	}

	const handleAddRule = (e: React.FormEvent) => {
		e.preventDefault()
		const parsedVer = Number(ruleVersion)
		const parsedRom = ruleMaxRom.trim() ? Number(ruleMaxRom.trim()) : null
		if (ruleEffect === "cap" && !parsedRom) return
		upsertRule.mutate(
			{
				arcadeId: arcade.id,
				game: ruleGame,
				version: parsedVer,
				effect: ruleEffect,
				maxRomVersion: parsedRom,
				expiresAt: ruleExpires.trim() ? new Date(ruleExpires).toISOString() : null,
				note: ruleNote.trim() || null
			},
			{
				onSuccess: () => {
					setRuleMaxRom("")
					setRuleExpires("")
					setRuleNote("")
				}
			}
		)
	}

	return (
		<Dialog open={!!arcade} onOpenChange={open => !open && onClose()}>
			<DialogContent className="max-h-[90vh] p-0 sm:max-w-2xl">
				<DialogHeader className="border-outline-variant/40 border-b px-6 pt-5 pb-4">
					<DialogTitle className="flex items-center gap-2">
						<DesktopIcon className="text-primary size-5" />
						{getArcadeLabel(arcade)}
					</DialogTitle>
					<DialogDescription className="font-mono text-xs">
						Serial: {arcade.serial}
						{arcade.pcbid ? ` · PCBID: ${arcade.pcbid}` : ""}
						{arcade.ownerUsername ? ` · Owner: ${arcade.ownerUsername}` : ""}
					</DialogDescription>
				</DialogHeader>

				<ScrollArea className="max-h-[72vh]">
					<div className="space-y-5 p-6">
						{/* Machine Restriction */}
						<form onSubmit={handleSaveMachine} className="bg-surface-container space-y-3.5 rounded-[20px] p-4">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<div>
									<h3 className="font-display text-on-surface text-sm font-semibold">
										Machine Restriction (Keychip #{arcade.machineId})
									</h3>
									<p className="text-on-surface-variant text-xs">
										Hard-disable this cabinet or enforce a machine-level ROM ceiling.
									</p>
								</div>
								{arcade.machineRestriction && canManage && (
									<Button
										type="button"
										size="sm"
										variant="ghost"
										className="text-xs"
										disabled={updateMachineRestriction.isPending}
										onClick={handleClearMachine}
									>
										Clear Restriction
									</Button>
								)}
							</div>

							<label className="bg-surface-container-low flex cursor-pointer items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5">
								<div>
									<div className="text-on-surface text-xs font-semibold">Disable Machine</div>
									<div className="text-on-surface-variant text-[11px]">
										Rejects ALL.Net, AimeDB, ChimeDB, and e-amuse requests for this serial
									</div>
								</div>
								<Switch checked={isDisabled} disabled={!canManage} onCheckedChange={setIsDisabled} />
							</label>

							<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
								<div className="space-y-1.5">
									<Label className="text-xs">Game Scope (optional)</Label>
									<Select value={machineGame} disabled={!canManage} onValueChange={setMachineGame}>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="none">All Games</SelectItem>
											{PERMISSION_GAME_KEYS.map(k => (
												<SelectItem key={k} value={k}>
													{PERMISSION_GAMES[k].label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1.5">
									<Label className="text-xs">Max ROM Version (optional)</Label>
									<Input
										type="number"
										min={1}
										max={99999}
										disabled={!canManage}
										value={machineMaxRom}
										onChange={e => setMachineMaxRom(e.target.value)}
										placeholder="e.g. 254"
										className="font-mono text-xs"
									/>
								</div>
								<div className="space-y-1.5">
									<Label className="text-xs">Expires At (optional)</Label>
									<Input
										type="datetime-local"
										disabled={!canManage}
										value={machineExpires}
										onChange={e => setMachineExpires(e.target.value)}
										className="text-xs"
									/>
								</div>
							</div>

							<div className="flex flex-col gap-3 sm:flex-row sm:items-end">
								<div className="flex-1 space-y-1.5">
									<Label className="text-xs">Reason (optional)</Label>
									<Input
										maxLength={255}
										disabled={!canManage}
										value={machineReason}
										onChange={e => setMachineReason(e.target.value)}
										placeholder="e.g. Unverified test cabinet"
										className="text-xs"
									/>
								</div>
								{canManage && (
									<Button
										type="submit"
										size="sm"
										variant={isDisabled ? "destructive" : "default"}
										disabled={updateMachineRestriction.isPending}
									>
										<ProhibitIcon className="size-4" />
										{updateMachineRestriction.isPending ? "Saving..." : "Save Machine Rule"}
									</Button>
								)}
							</div>
						</form>

						{/* Apply Access Preset */}
						{canManage && cabinetPresets.length > 0 && (
							<form onSubmit={handleApplyPreset} className="bg-surface-container space-y-3 rounded-[20px] p-4">
								<div className="flex items-center gap-2">
									<SparkleIcon className="text-primary size-4 shrink-0" />
									<div>
										<h3 className="font-display text-on-surface text-sm font-semibold">Apply Access Preset</h3>
										<p className="text-on-surface-variant text-xs">
											One-click apply cabinet rules or full n-0 preview access to this arcade.
										</p>
									</div>
								</div>

								<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
									<div className="space-y-1.5">
										<Label className="text-xs">Preset</Label>
										<Select value={selectedPresetId} onValueChange={setSelectedPresetId}>
											<SelectTrigger className="w-full">
												<SelectValue placeholder="Choose a preset..." />
											</SelectTrigger>
											<SelectContent>
												{cabinetPresets.map(p => (
													<SelectItem key={p.id} value={String(p.id)}>
														{p.name}
														{p.defaultDurationDays ? ` (${p.defaultDurationDays}d)` : ""}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
									<div className="space-y-1.5">
										<Label className="text-xs">Expires At (optional)</Label>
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
											placeholder={selectedPreset ? `Preset: ${selectedPreset.name}` : "Reason"}
											className="text-xs"
										/>
									</div>
								</div>

								<div className="flex flex-wrap items-center justify-between gap-2">
									<p className="text-on-surface-variant text-[11px]">
										{selectedPreset
											? selectedPreset.description ||
												(selectedPreset.roles.some(r => PREVIEW_ROLE_SLUGS.has(r.slug))
													? "Grants cabinet allow rules across all 5 games."
													: `Applies ${selectedPreset.versions.filter(v => v.gameAccess).length} cabinet version rule(s).`)
											: "Select a preset to preview what will be applied."}
									</p>
									<Button
										type="submit"
										size="sm"
										variant="tonal"
										disabled={!selectedPresetId || applyPreset.isPending}
									>
										<SparkleIcon className="size-3.5" />
										{applyPreset.isPending ? "Applying..." : "Apply Preset"}
									</Button>
								</div>
							</form>
						)}

						{/* Arcade Version Rules */}
						<div className="bg-surface-container space-y-3.5 rounded-[20px] p-4">
							<div>
								<h3 className="font-display text-on-surface text-sm font-semibold">
									Arcade Version Rules ({arcade.versionRules.length})
								</h3>
								<p className="text-on-surface-variant text-xs">
									Precedence on cabinet login: Deny &gt; Cap (ROM ceiling) &gt; Allow.
								</p>
							</div>

							{arcade.versionRules.length === 0 ? (
								<p className="text-on-surface-variant text-xs">No arcade-level version rules configured.</p>
							) : (
								<div className="space-y-2">
									{arcade.versionRules.map(rule => (
										<div
											key={rule.id}
											className="bg-surface-container-low flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3.5 py-2.5"
										>
											<div className="min-w-0 space-y-0.5">
												<div className="flex flex-wrap items-center gap-1.5">
													<Badge
														variant={
															rule.effect === "deny"
																? "destructive"
																: rule.effect === "cap"
																	? "secondary"
																	: "default"
														}
														className="h-5 rounded-md px-1.5 text-[10px] font-bold uppercase"
													>
														{rule.effect}
													</Badge>
													<span className="text-on-surface text-xs font-semibold">
														{PERMISSION_GAMES[rule.game]?.label ?? rule.game}
													</span>
													<span className="text-on-surface-variant text-xs">
														· {getVersionLabel(rule.game, rule.version)}
													</span>
													{rule.maxRomVersion !== null && (
														<Badge variant="outline" className="h-5 rounded-md font-mono text-[10px]">
															ROM &le; {rule.maxRomVersion}
														</Badge>
													)}
													{rule.expiresAt && (
														<Badge variant="secondary" className="h-5 gap-1 rounded-md text-[10px]">
															<ClockIcon className="size-3" />
															Until {new Date(rule.expiresAt).toLocaleDateString()}
														</Badge>
													)}
												</div>
												{rule.note && <p className="text-on-surface-variant text-[11px]">{rule.note}</p>}
											</div>
											{canManage && (
												<Button
													type="button"
													size="icon-sm"
													variant="ghost"
													aria-label="Delete rule"
													className="text-on-surface-variant hover:text-destructive"
													disabled={deleteRule.isPending}
													onClick={() => deleteRule.mutate({ arcadeId: arcade.id, ruleId: rule.id })}
												>
													<TrashIcon className="size-4" />
												</Button>
											)}
										</div>
									))}
								</div>
							)}

							{canManage && (
								<form onSubmit={handleAddRule} className="border-outline-variant/40 space-y-3 border-t pt-3">
									<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
										<div className="space-y-1.5">
											<Label className="text-xs">Game</Label>
											<Select
												value={ruleGame}
												onValueChange={v => {
													setRuleGame(v as PermissionGameKey)
													setRuleVersion(String(ALL_VERSIONS))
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
											<Select value={ruleVersion} onValueChange={setRuleVersion}>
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
											<Select value={ruleEffect} onValueChange={v => setRuleEffect(v as "allow" | "deny" | "cap")}>
												<SelectTrigger className="w-full">
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="cap">Cap (max ROM)</SelectItem>
													<SelectItem value="allow">Allow</SelectItem>
													<SelectItem value="deny">Deny</SelectItem>
												</SelectContent>
											</Select>
										</div>
									</div>

									<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
										<div className="space-y-1.5">
											<Label className="text-xs">
												Max ROM {ruleEffect === "cap" ? "(required)" : "(optional)"}
											</Label>
											<Input
												type="number"
												min={1}
												max={99999}
												required={ruleEffect === "cap"}
												value={ruleMaxRom}
												onChange={e => setRuleMaxRom(e.target.value)}
												placeholder={getRomHint(ruleGame)}
												className="font-mono text-xs"
											/>
										</div>
										<div className="space-y-1.5">
											<Label className="text-xs">Expires At (optional)</Label>
											<Input
												type="datetime-local"
												value={ruleExpires}
												onChange={e => setRuleExpires(e.target.value)}
												className="text-xs"
											/>
										</div>
										<div className="space-y-1.5">
											<Label className="text-xs">Note (optional)</Label>
											<Input
												maxLength={255}
												value={ruleNote}
												onChange={e => setRuleNote(e.target.value)}
												placeholder="Reason"
												className="text-xs"
											/>
										</div>
									</div>

									<div className="flex justify-end">
										<Button type="submit" size="sm" variant="tonal" disabled={upsertRule.isPending}>
											<PlusIcon className="size-4" />
											{upsertRule.isPending ? "Saving..." : "Save Arcade Rule"}
										</Button>
									</div>
								</form>
							)}
						</div>
					</div>
				</ScrollArea>
			</DialogContent>
		</Dialog>
	)
}
