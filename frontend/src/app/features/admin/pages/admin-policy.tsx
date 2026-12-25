import { useState } from "react"

import {
	CheckCircleIcon,
	FloppyDiskIcon,
	PencilSimpleIcon,
	PlusIcon,
	ProhibitIcon,
	SlidersHorizontalIcon,
	SparkleIcon,
	TrashIcon
} from "@phosphor-icons/react"

import {
	type AdminAccessPreset,
	type AdminFeedObservation,
	type AdminVersionPolicy,
	useAdminPresets,
	useAdminVersionCatalog,
	useAdminVersionPolicies,
	useDeleteAdminPreset,
	useHasCapability,
	useUpdateAdminVersionPolicy,
	useUpsertAdminPreset
} from "@/app/features/admin/hooks"
import Header from "@/app/shared/components/common/header"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Checkbox } from "@/app/shared/components/ui/checkbox"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectSeparator,
	SelectTrigger,
	SelectValue
} from "@/app/shared/components/ui/select"
import { Switch } from "@/app/shared/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/shared/components/ui/tabs"
import { useVersionCatalog } from "@/app/shared/hooks/use-version-catalog"
import { Body, Container } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"
import {
	buildRomHintFromCatalog,
	buildRomOptionsFromCatalog,
	formatGameRom,
	formatVersionOptionLabel,
	type GameVersionCatalogEntry,
	getRetailTierFromList,
	getVersionCatalogEntryFromList,
	PERMISSION_GAME_KEYS,
	PERMISSION_GAMES,
	type PermissionGameKey
} from "@/app/shared/utils/permissions"
import { DIANA_ROLE_SLUGS, ROLE_BADGE_STYLES } from "@/app/shared/utils/rbac"

import {
	type PromotePrefill,
	PromoteReleaseDialog,
	RetailFeedStrip,
	VersionCatalogPanel
} from "../components/version-catalog-panel"

const CUSTOM_ROM_OPTION = "__custom__"

function PolicyCard({
	policy,
	catalogEntries,
	canEdit
}: {
	policy: AdminVersionPolicy
	catalogEntries: readonly GameVersionCatalogEntry[]
	canEdit: boolean
}) {
	const updateMutation = useUpdateAdminVersionPolicy()
	const gameMeta = PERMISSION_GAMES[policy.game]
	const romOptions = buildRomOptionsFromCatalog(policy.game, catalogEntries)
	const romHint = buildRomHintFromCatalog(policy.game, catalogEntries)

	const [internalVer, setInternalVer] = useState(String(policy.publicMaxInternalVersion))
	const [romVer, setRomVer] = useState(String(policy.publicMaxRomVersion))
	const [forceCustomRom, setForceCustomRom] = useState(false)
	const [webGate, setWebGate] = useState(policy.enforceWebGate)
	const [cabGate, setCabGate] = useState(policy.enforceCabinetGate)

	const parsedInternal = Number(internalVer)
	const parsedRom = Number(romVer)
	const isValid =
		Number.isInteger(parsedInternal) &&
		parsedInternal >= 0 &&
		parsedInternal <= 999 &&
		Number.isInteger(parsedRom) &&
		parsedRom >= 1 &&
		parsedRom <= 99999

	const isDirty =
		parsedInternal !== policy.publicMaxInternalVersion ||
		parsedRom !== policy.publicMaxRomVersion ||
		webGate !== policy.enforceWebGate ||
		cabGate !== policy.enforceCabinetGate

	const retailN1 = getRetailTierFromList(catalogEntries, "n-1")
	const retailN0 = getRetailTierFromList(catalogEntries, "n-0")
	const selectedCatalogEntry = Number.isInteger(parsedInternal)
		? getVersionCatalogEntryFromList(catalogEntries, parsedInternal)
		: undefined
	const isRomMismatched =
		selectedCatalogEntry !== undefined && Number.isInteger(parsedRom) && parsedRom !== selectedCatalogEntry.jpMaxRom
	const isAtRetailN1 =
		retailN1 !== undefined &&
		parsedInternal === retailN1.internalVersion &&
		parsedRom === retailN1.jpMaxRom

	const hasMatchingRomOption = romOptions.some(opt => String(opt.value) === romVer)
	const useCustomRom = forceCustomRom || (romOptions.length > 0 && !hasMatchingRomOption)
	const romSelectValue = !useCustomRom && hasMatchingRomOption ? romVer : CUSTOM_ROM_OPTION

	const handleInternalChange = (value: string) => {
		setInternalVer(value)
		const matched = getVersionCatalogEntryFromList(catalogEntries, Number(value))
		if (matched) {
			setForceCustomRom(false)
			setRomVer(String(matched.jpMaxRom))
		}
	}

	const handleRomSelectChange = (value: string) => {
		if (value === CUSTOM_ROM_OPTION) {
			setForceCustomRom(true)
			return
		}
		setForceCustomRom(false)
		setRomVer(value)
	}

	const handleResetRetailN1 = () => {
		if (!retailN1) return
		setInternalVer(String(retailN1.internalVersion))
		setRomVer(String(retailN1.jpMaxRom))
		setForceCustomRom(false)
	}

	const handleSyncRomToInternal = () => {
		if (!selectedCatalogEntry) return
		setRomVer(String(selectedCatalogEntry.jpMaxRom))
		setForceCustomRom(false)
	}

	const handleSave = (e: React.FormEvent) => {
		e.preventDefault()
		if (!isValid || !canEdit) return
		updateMutation.mutate({
			game: policy.game,
			data: {
				publicMaxInternalVersion: parsedInternal,
				publicMaxRomVersion: parsedRom,
				enforceWebGate: webGate,
				enforceCabinetGate: cabGate
			}
		})
	}

	return (
		<form onSubmit={handleSave} className="bg-surface-container space-y-4 rounded-[24px] p-5">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex min-w-0 items-center gap-3">
					<div className="bg-surface-container-high text-on-surface flex size-9 shrink-0 items-center justify-center rounded-xl">
						<SlidersHorizontalIcon className="size-4.5 shrink-0" />
					</div>
					<div className="flex min-w-0 flex-col justify-center">
						<h2 className="font-display text-on-surface truncate text-base leading-tight font-semibold">
							{gameMeta.label}
						</h2>
						<p className="text-on-surface-variant mt-0.5 truncate text-xs leading-tight">
							{retailN1 && retailN0
								? `Retail n-1: ${retailN1.name}${retailN1.romRange ? ` (${retailN1.romRange})` : ""} · n-0: ${retailN0.name}${retailN0.romRange ? ` (${retailN0.romRange})` : ""}`
								: policy.updatedAt
									? `Updated ${new Date(policy.updatedAt).toLocaleString()}${policy.updatedByUsername ? ` by ${policy.updatedByUsername}` : ""}`
									: "Default seeded n-1 policy"}
						</p>
					</div>
				</div>
				<div className="flex items-center gap-1.5">
					<span
						className={cn(
							"inline-flex h-6 min-w-[82px] shrink-0 items-center justify-center rounded-full border px-2.5 text-[11px] leading-none font-semibold whitespace-nowrap transition-colors",
							webGate
								? "border-blue-700/80 bg-blue-900 text-white"
								: "border-outline-variant/50 bg-surface-container-highest text-on-surface-variant"
						)}
					>
						Web {webGate ? "Gated" : "Open"}
					</span>
					<span
						className={cn(
							"inline-flex h-6 min-w-[82px] shrink-0 items-center justify-center rounded-full border px-2.5 text-[11px] leading-none font-semibold whitespace-nowrap transition-colors",
							cabGate
								? "border-red-700/80 bg-red-900 text-white"
								: "border-outline-variant/50 bg-surface-container-highest text-on-surface-variant"
						)}
					>
						Cab {cabGate ? "Gated" : "Open"}
					</span>
				</div>
			</div>

			<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
				<div className="space-y-1.5">
					<Label htmlFor={`internal-${policy.game}`} className="text-on-surface-variant text-xs font-medium">
						Public Max Internal Version (web cap)
					</Label>
					{catalogEntries.length > 0 ? (
						<Select value={internalVer} onValueChange={handleInternalChange} disabled={!canEdit}>
							<SelectTrigger id={`internal-${policy.game}`} className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{catalogEntries.map(opt => (
									<SelectItem key={opt.internalVersion} value={String(opt.internalVersion)}>
										{formatVersionOptionLabel(opt)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					) : (
						<Input
							id={`internal-${policy.game}`}
							type="number"
							min={0}
							max={999}
							value={internalVer}
							disabled={!canEdit}
							onChange={e => setInternalVer(e.target.value)}
							className="font-mono text-xs"
						/>
					)}
				</div>

				<div className="space-y-1.5">
					<Label htmlFor={`rom-${policy.game}`} className="text-on-surface-variant text-xs font-medium">
						Public Max ROM Version (cabinet cap)
					</Label>
					<Select value={romSelectValue} onValueChange={handleRomSelectChange} disabled={!canEdit}>
						<SelectTrigger id={`rom-${policy.game}`} className="w-full">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{romOptions.map(opt => (
								<SelectItem key={opt.value} value={String(opt.value)}>
									{opt.label}
								</SelectItem>
							))}
							<SelectSeparator />
							<SelectItem value={CUSTOM_ROM_OPTION}>
								{useCustomRom && Number.isInteger(parsedRom) && parsedRom > 0
									? `Custom ${formatGameRom(policy.game, parsedRom)}`
									: "Custom version..."}
							</SelectItem>
						</SelectContent>
					</Select>
					{useCustomRom && (
						<Input
							id={`rom-custom-${policy.game}`}
							type="number"
							min={1}
							max={99999}
							value={romVer}
							disabled={!canEdit}
							onChange={e => setRomVer(e.target.value)}
							placeholder={romHint}
							className="font-mono text-xs"
						/>
					)}
				</div>
			</div>

			{isRomMismatched && selectedCatalogEntry && (
				<div className="bg-surface-container-low flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3.5 py-2.5">
					<div className="flex min-w-0 items-center gap-2 text-xs">
						<span className="inline-flex h-5 shrink-0 items-center rounded-full border border-amber-700/80 bg-amber-900 px-2 text-[10px] leading-none font-semibold text-white">
							Override
						</span>
						<span className="text-on-surface-variant truncate">
							Cabinet cap (
							<span className="text-on-surface font-mono tabular-nums">
								&le; {formatGameRom(policy.game, parsedRom)}
							</span>
							) differs from {selectedCatalogEntry.name} (
							<span className="text-on-surface font-mono tabular-nums">
								&le; {formatGameRom(policy.game, selectedCatalogEntry.jpMaxRom)}
							</span>
							)
						</span>
					</div>
					{canEdit && (
						<Button
							type="button"
							size="sm"
							variant="ghost"
							onClick={handleSyncRomToInternal}
							className="h-7 shrink-0 text-xs leading-none"
						>
							Match ROM
						</Button>
					)}
				</div>
			)}

			<div className="flex flex-wrap items-center justify-between gap-4 pt-1">
				<div className="flex flex-wrap items-center gap-6">
					<label className="flex cursor-pointer items-center gap-2.5">
						<Switch checked={webGate} disabled={!canEdit} onCheckedChange={setWebGate} className="shrink-0" />
						<div className="flex flex-col justify-center">
							<div className="text-on-surface text-xs leading-tight font-semibold">Enforce Web Gate</div>
							<div className="text-on-surface-variant mt-0.5 text-[11px] leading-tight">
								Require Preview role or grant above internal cap
							</div>
						</div>
					</label>
					<label className="flex cursor-pointer items-center gap-2.5">
						<Switch checked={cabGate} disabled={!canEdit} onCheckedChange={setCabGate} className="shrink-0" />
						<div className="flex flex-col justify-center">
							<div className="text-on-surface text-xs leading-tight font-semibold">Enforce Cabinet Gate</div>
							<div className="text-on-surface-variant mt-0.5 text-[11px] leading-tight">
								Require Preview role or grant above ROM cap
							</div>
						</div>
					</label>
				</div>

				{canEdit && (
					<div className="flex items-center gap-2">
						{retailN1 && !isAtRetailN1 && (
							<Button
								type="button"
								size="sm"
								variant="ghost"
								onClick={handleResetRetailN1}
								className="h-9 text-xs leading-none"
							>
								Reset to Retail n-1
							</Button>
						)}
						<Button
							type="submit"
							size="sm"
							disabled={!isDirty || !isValid || updateMutation.isPending}
							className="inline-flex h-9 items-center justify-center gap-1.5 leading-none"
						>
							<FloppyDiskIcon className="size-3.5 shrink-0" />
							<span className="leading-none">{updateMutation.isPending ? "Saving..." : "Save Policy"}</span>
						</Button>
					</div>
				)}
			</div>
		</form>
	)
}

interface DraftVersionRule {
	game: PermissionGameKey
	version: number
	maxRomVersion: number | null
	effect: "allow" | "deny"
	webAccess: boolean
	gameAccess: boolean
}

function AccessPresetsPanel({ canEdit }: { canEdit: boolean }) {
	const { data: presets = [], isLoading, error } = useAdminPresets()
	const { getVersions, getVersionLabel } = useVersionCatalog()
	const upsertMutation = useUpsertAdminPreset()
	const deleteMutation = useDeleteAdminPreset()

	const [slug, setSlug] = useState("")
	const [name, setName] = useState("")
	const [description, setDescription] = useState("")
	const [durationDays, setDurationDays] = useState("")
	const [selectedRoles, setSelectedRoles] = useState<string[]>([])
	const [versionRules, setVersionRules] = useState<DraftVersionRule[]>([])

	// Draft rule builder controls
	const [ruleGame, setRuleGame] = useState<PermissionGameKey>("chunithm")
	const [ruleVersion, setRuleVersion] = useState("-1")
	const [ruleMaxRom, setRuleMaxRom] = useState("")
	const [ruleEffect, setRuleEffect] = useState<"allow" | "deny">("allow")
	const [ruleWeb, setRuleWeb] = useState(true)
	const [ruleCab, setRuleCab] = useState(true)

	const ruleVersionOptions = getVersions(ruleGame)

	const resetForm = () => {
		setSlug("")
		setName("")
		setDescription("")
		setDurationDays("")
		setSelectedRoles([])
		setVersionRules([])
	}

	const loadPresetForEdit = (preset: AdminAccessPreset) => {
		setSlug(preset.slug)
		setName(preset.name)
		setDescription(preset.description)
		setDurationDays(preset.defaultDurationDays ? String(preset.defaultDurationDays) : "")
		setSelectedRoles(preset.roles.map(r => r.slug))
		setVersionRules(
			preset.versions.map(v => ({
				game: v.game,
				version: v.version,
				maxRomVersion: v.maxRomVersion,
				effect: v.effect,
				webAccess: v.webAccess,
				gameAccess: v.gameAccess
			}))
		)
	}

	const toggleRole = (roleSlug: string) => {
		setSelectedRoles(prev => (prev.includes(roleSlug) ? prev.filter(r => r !== roleSlug) : [...prev, roleSlug]))
	}

	const addVersionRule = () => {
		if (!ruleWeb && !ruleCab) return
		const parsedVersion = Number(ruleVersion)
		if (!Number.isInteger(parsedVersion) || parsedVersion < -1 || parsedVersion > 999) return
		const parsedRom = ruleMaxRom.trim() ? Number(ruleMaxRom.trim()) : null
		if (parsedRom !== null && (!Number.isInteger(parsedRom) || parsedRom < 1 || parsedRom > 99999)) return

		setVersionRules(prev => {
			const filtered = prev.filter(r => !(r.game === ruleGame && r.version === parsedVersion))
			return [
				...filtered,
				{
					game: ruleGame,
					version: parsedVersion,
					maxRomVersion: parsedRom,
					effect: ruleEffect,
					webAccess: ruleWeb,
					gameAccess: ruleCab
				}
			]
		})
		setRuleMaxRom("")
	}

	const removeVersionRule = (game: PermissionGameKey, version: number) => {
		setVersionRules(prev => prev.filter(r => !(r.game === game && r.version === version)))
	}

	const slugValid = /^[a-z0-9][a-z0-9_-]*$/.test(slug.trim()) && slug.trim().length >= 2
	const canSubmit =
		canEdit && slugValid && name.trim().length > 0 && (selectedRoles.length > 0 || versionRules.length > 0)

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		if (!canSubmit) return
		const parsedDuration = durationDays.trim() ? Number(durationDays.trim()) : null
		if (parsedDuration !== null && (!Number.isInteger(parsedDuration) || parsedDuration < 1 || parsedDuration > 3650)) {
			return
		}
		upsertMutation.mutate(
			{
				slug: slug.trim(),
				name: name.trim(),
				description: description.trim(),
				defaultDurationDays: parsedDuration,
				roleSlugs: selectedRoles,
				versions: versionRules
			},
			{ onSuccess: resetForm }
		)
	}

	return (
		<div className="space-y-4">
			<div className="bg-surface-container-low rounded-[20px] px-4 py-3 text-xs">
				<p className="text-on-surface-variant">
					Access presets bundle roles and version rules into reusable one-click grants that can be applied from the
					user inspector or bulk actions bar.
				</p>
			</div>

			{canEdit && (
				<form onSubmit={handleSubmit} className="bg-surface-container space-y-4 rounded-[24px] p-5">
					<div className="flex items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<SparkleIcon className="text-primary size-5" />
							<h2 className="font-display text-on-surface text-base font-semibold">Create or Update Preset</h2>
						</div>
						{(slug || name || selectedRoles.length > 0 || versionRules.length > 0) && (
							<Button type="button" variant="ghost" size="sm" onClick={resetForm}>
								Clear
							</Button>
						)}
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
						<div className="space-y-1.5">
							<Label htmlFor="preset-slug" className="text-on-surface-variant text-xs font-medium">
								Slug
							</Label>
							<Input
								id="preset-slug"
								value={slug}
								onChange={e => setSlug(e.target.value.toLowerCase())}
								placeholder="e.g. preview-30d"
								className="font-mono text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="preset-name" className="text-on-surface-variant text-xs font-medium">
								Display Name
							</Label>
							<Input
								id="preset-name"
								value={name}
								onChange={e => setName(e.target.value)}
								placeholder="e.g. Preview Tester (30d)"
								className="text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="preset-duration" className="text-on-surface-variant text-xs font-medium">
								Default Duration (days, optional)
							</Label>
							<Input
								id="preset-duration"
								type="number"
								min={1}
								max={3650}
								value={durationDays}
								onChange={e => setDurationDays(e.target.value)}
								placeholder="Permanent"
								className="font-mono text-xs"
							/>
						</div>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="preset-desc" className="text-on-surface-variant text-xs font-medium">
							Description
						</Label>
						<Input
							id="preset-desc"
							value={description}
							onChange={e => setDescription(e.target.value)}
							placeholder="Short description of what this preset grants"
							className="text-xs"
						/>
					</div>

					<div className="space-y-2">
						<Label className="text-on-surface-variant text-xs font-medium">Included Roles</Label>
						<div className="flex flex-wrap gap-2">
							{DIANA_ROLE_SLUGS.filter(r => r !== "member").map(roleSlug => {
								const checked = selectedRoles.includes(roleSlug)
								return (
									<label
										key={roleSlug}
										className={cn(
											"flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors",
											checked
												? ROLE_BADGE_STYLES[roleSlug]
												: "border-outline-variant/50 bg-surface-container-low text-on-surface-variant"
										)}
									>
										<Checkbox checked={checked} onCheckedChange={() => toggleRole(roleSlug)} />
										<span className="capitalize">{roleSlug}</span>
									</label>
								)
							})}
						</div>
					</div>

					<div className="space-y-2.5">
						<Label className="text-on-surface-variant text-xs font-medium">Included Version Rules</Label>
						<div className="bg-surface-container-low space-y-3 rounded-[16px] p-3">
							<div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
								<Select
									value={ruleGame}
									onValueChange={val => {
										setRuleGame(val as PermissionGameKey)
										setRuleVersion("-1")
									}}
								>
									<SelectTrigger className="text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{PERMISSION_GAME_KEYS.map(g => (
											<SelectItem key={g} value={g}>
												{PERMISSION_GAMES[g].label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>

								<Select value={ruleVersion} onValueChange={setRuleVersion}>
									<SelectTrigger className="text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="-1">All Versions (*)</SelectItem>
										{ruleVersionOptions.map(opt => (
											<SelectItem key={opt.internalVersion} value={String(opt.internalVersion)}>
												{formatVersionOptionLabel(opt)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>

								<Select value={ruleEffect} onValueChange={val => setRuleEffect(val as "allow" | "deny")}>
									<SelectTrigger className="text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="allow">Allow</SelectItem>
										<SelectItem value="deny">Deny</SelectItem>
									</SelectContent>
								</Select>

								<Input
									type="number"
									min={1}
									max={99999}
									value={ruleMaxRom}
									onChange={e => setRuleMaxRom(e.target.value)}
									placeholder="Max ROM (opt)"
									className="font-mono text-xs"
								/>
							</div>

							<div className="flex flex-wrap items-center justify-between gap-3">
								<div className="flex items-center gap-4 text-xs">
									<label className="flex cursor-pointer items-center gap-1.5">
										<Checkbox checked={ruleWeb} onCheckedChange={v => setRuleWeb(Boolean(v))} />
										<span>Web Access</span>
									</label>
									<label className="flex cursor-pointer items-center gap-1.5">
										<Checkbox checked={ruleCab} onCheckedChange={v => setRuleCab(Boolean(v))} />
										<span>Cabinet Access</span>
									</label>
								</div>
								<Button
									type="button"
									variant="secondary"
									size="sm"
									disabled={!ruleWeb && !ruleCab}
									onClick={addVersionRule}
								>
									<PlusIcon className="size-3.5" />
									Add Rule
								</Button>
							</div>
						</div>

						{versionRules.length > 0 && (
							<div className="flex flex-wrap gap-1.5">
								{versionRules.map(rule => (
									<Badge
										key={`${rule.game}:${rule.version}`}
										variant="secondary"
										className={cn(
											"h-7 gap-1.5 rounded-lg pr-1.5 pl-2.5 text-xs",
											rule.effect === "deny"
												? "bg-error-container text-on-error-container"
												: "bg-secondary-container text-on-secondary-container"
										)}
									>
										{rule.effect === "deny" ? (
											<ProhibitIcon className="size-3.5" />
										) : (
											<CheckCircleIcon className="size-3.5" />
										)}
										<span>
											{PERMISSION_GAMES[rule.game].label}: {getVersionLabel(rule.game, rule.version)}
											{rule.maxRomVersion ? ` (<= ${formatGameRom(rule.game, rule.maxRomVersion)})` : ""}
										</span>
										<span className="opacity-70">
											[{rule.webAccess && rule.gameAccess ? "Web+Cab" : rule.webAccess ? "Web" : "Cab"}]
										</span>
										<button
											type="button"
											onClick={() => removeVersionRule(rule.game, rule.version)}
											className="hover:bg-on-surface/10 ml-0.5 rounded p-0.5"
											aria-label="Remove rule"
										>
											<TrashIcon className="size-3" />
										</button>
									</Badge>
								))}
							</div>
						)}
					</div>

					<div className="flex justify-end">
						<Button type="submit" size="sm" disabled={!canSubmit || upsertMutation.isPending}>
							<FloppyDiskIcon className="size-4" />
							{upsertMutation.isPending ? "Saving..." : "Save Preset"}
						</Button>
					</div>
				</form>
			)}

			{isLoading ? (
				<div className="flex h-36 items-center justify-center">
					<Spinner size={24} />
				</div>
			) : error ? (
				<div className="bg-error-container text-on-error-container rounded-[16px] p-4 text-sm">
					Failed to load access presets.
				</div>
			) : presets.length === 0 ? (
				<div className="bg-surface-container-low text-on-surface-variant rounded-[20px] p-6 text-center text-sm">
					No access presets configured yet.
				</div>
			) : (
				<div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
					{presets.map(preset => (
						<div key={preset.id} className="bg-surface-container space-y-3 rounded-[22px] p-4">
							<div className="flex items-start justify-between gap-2">
								<div className="min-w-0">
									<div className="flex flex-wrap items-center gap-2">
										<h3 className="font-display text-on-surface text-sm font-semibold">{preset.name}</h3>
										<code className="bg-surface-container-highest text-on-surface-variant rounded px-1.5 py-0.5 font-mono text-[11px]">
											{preset.slug}
										</code>
										{preset.defaultDurationDays && (
											<Badge variant="outline" className="h-5 rounded-md text-[10px]">
												{preset.defaultDurationDays}d default
											</Badge>
										)}
									</div>
									{preset.description && (
										<p className="text-on-surface-variant mt-1 text-xs">{preset.description}</p>
									)}
								</div>
								{canEdit && (
									<div className="flex shrink-0 items-center gap-1">
										<Button
											type="button"
											variant="ghost"
											size="icon"
											className="size-8"
											onClick={() => loadPresetForEdit(preset)}
											aria-label={`Edit ${preset.name}`}
										>
											<PencilSimpleIcon className="size-4" />
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="icon"
											className="text-error hover:bg-error-container/50 size-8"
											disabled={deleteMutation.isPending}
											onClick={() => deleteMutation.mutate(preset.id)}
											aria-label={`Delete ${preset.name}`}
										>
											<TrashIcon className="size-4" />
										</Button>
									</div>
								)}
							</div>

							<div className="flex flex-wrap gap-1.5">
								{preset.roles.map(role => (
									<Badge
										key={role.roleId}
										variant="outline"
										className={cn("h-6 rounded-md text-[11px] capitalize", ROLE_BADGE_STYLES[role.slug])}
									>
										{role.name}
									</Badge>
								))}
								{preset.versions.map(v => (
									<Badge
										key={v.id}
										variant="secondary"
										className={cn(
											"h-6 gap-1 rounded-md text-[11px]",
											v.effect === "deny"
												? "bg-error-container text-on-error-container"
												: "bg-secondary-container text-on-secondary-container"
										)}
									>
										{v.effect === "deny" ? "Deny" : "Allow"} {PERMISSION_GAMES[v.game].label}{" "}
										{getVersionLabel(v.game, v.version)}
										{v.maxRomVersion ? ` <= ${formatGameRom(v.game, v.maxRomVersion)}` : ""} (
										{v.webAccess && v.gameAccess ? "Web+Cab" : v.webAccess ? "Web" : "Cab"})
									</Badge>
								))}
							</div>
						</div>
					))}
				</div>
			)}
		</div>
	)
}

const AdminPolicy = () => {
	const canEdit = useHasCapability("policy.manage")
	const { data: policies = [], isLoading, error } = useAdminVersionPolicies()
	const { data: catalogData } = useAdminVersionCatalog()

	const [promoteOpen, setPromoteOpen] = useState(false)
	const [promotePrefill, setPromotePrefill] = useState<PromotePrefill | null>(null)

	const handleOpenPromote = (prefill: PromotePrefill | null) => {
		setPromotePrefill(prefill)
		setPromoteOpen(true)
	}

	const handlePromoteFromObservation = (obs: AdminFeedObservation) => {
		const latest = catalogData?.byGame[obs.game]?.[0]
		const nextInternal = latest ? latest.internalVersion + 1 : 0
		const isDirect = PERMISSION_GAMES[obs.game].isDirectVersion
		handleOpenPromote({
			game: obs.game,
			internalVersion: nextInternal,
			name: obs.observedTitle,
			primaryGameCode: obs.gameCode,
			jpMinRom: obs.observedRom,
			jpMaxRom: isDirect ? obs.observedRom : obs.observedRom + 4,
			releasedAt: obs.observedDate ?? ""
		})
	}

	return (
		<Container>
			<Header title="Policy & Presets" />
			<Body size="wide" className="gap-4">
				<Tabs defaultValue="policy" className="w-full space-y-4">
					<TabsList className="inline-grid grid-cols-3">
						<TabsTrigger value="policy" className="w-full">
							Version Policy
						</TabsTrigger>
						<TabsTrigger value="catalog" className="w-full">
							Version Catalog
						</TabsTrigger>
						<TabsTrigger value="presets" className="w-full">
							Access Presets
						</TabsTrigger>
					</TabsList>

					<TabsContent value="policy" className="space-y-4">
						<RetailFeedStrip
							canEdit={canEdit}
							observations={catalogData?.observations ?? []}
							onPromoteFromObservation={handlePromoteFromObservation}
						/>

						{isLoading ? (
							<div className="flex h-48 items-center justify-center">
								<Spinner size={28} />
							</div>
						) : error ? (
							<div className="bg-error-container text-on-error-container rounded-[16px] p-4 text-sm">
								Failed to load game version policies.
							</div>
						) : (
							<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
								{policies.map(policy => (
									<PolicyCard
										key={`${policy.game}:${policy.publicMaxInternalVersion}:${policy.publicMaxRomVersion}:${policy.enforceWebGate}:${policy.enforceCabinetGate}`}
										policy={policy}
										catalogEntries={catalogData?.byGame[policy.game] ?? []}
										canEdit={canEdit}
									/>
								))}
							</div>
						)}
					</TabsContent>

					<TabsContent value="catalog">
						<VersionCatalogPanel canEdit={canEdit} onOpenPromote={handleOpenPromote} />
					</TabsContent>

					<TabsContent value="presets">
						<AccessPresetsPanel canEdit={canEdit} />
					</TabsContent>
				</Tabs>

				<PromoteReleaseDialog
					open={promoteOpen}
					prefill={promotePrefill}
					onClose={() => {
						setPromoteOpen(false)
						setPromotePrefill(null)
					}}
				/>
			</Body>
		</Container>
	)
}

export default AdminPolicy
