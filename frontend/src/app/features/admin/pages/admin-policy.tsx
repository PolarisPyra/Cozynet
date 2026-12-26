import { useState } from "react"

import {
	ArrowCounterClockwiseIcon,
	ArrowsClockwiseIcon,
	CheckCircleIcon,
	CrownSimpleIcon,
	FloppyDiskIcon,
	GameControllerIcon,
	GlobeIcon,
	PencilSimpleIcon,
	PlusIcon,
	ProhibitIcon,
	ShieldCheckIcon,
	ShieldStarIcon,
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
	useSyncAllnetFeed,
	useUpdateAdminVersionPolicy,
	useUpsertAdminPreset
} from "@/app/features/admin/hooks"
import Header from "@/app/shared/components/common/header"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/components/primitives/badge"
import { Button } from "@/components/primitives/button"
import { FilterChip } from "@/components/primitives/filter-chip"
import { Input } from "@/components/primitives/input"
import { Label } from "@/components/primitives/label"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectSeparator,
	SelectTrigger,
	SelectValue
} from "@/components/composed/select"
import { Switch } from "@/components/primitives/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/primitives/tabs"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useVersionCatalog } from "@/app/shared/hooks/use-version-catalog"
import { useViewportGrid, useViewportTable } from "@/app/shared/hooks/use-viewport-layout"
import { Pagination } from "@/app/shared/components/common/pagination"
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

const POLICY_GRID_EDIT_CLASS =
	"lg:grid-cols-[minmax(160px,1.1fr)_minmax(150px,1.2fr)_minmax(150px,1.2fr)_minmax(116px,0.85fr)_minmax(116px,0.85fr)_96px] xl:grid-cols-[minmax(200px,1.1fr)_minmax(180px,1.2fr)_minmax(180px,1.2fr)_minmax(124px,0.85fr)_minmax(124px,0.85fr)_104px]"

const POLICY_GRID_VIEW_CLASS =
	"lg:grid-cols-[minmax(160px,1.1fr)_minmax(150px,1.2fr)_minmax(150px,1.2fr)_minmax(116px,0.85fr)_minmax(116px,0.85fr)] xl:grid-cols-[minmax(200px,1.1fr)_minmax(180px,1.2fr)_minmax(180px,1.2fr)_minmax(124px,0.85fr)_minmax(124px,0.85fr)]"

const POLICY_CONTROL_CLASS =
	"bg-surface-container-highest hover:bg-surface-container-highest focus-visible:bg-surface-container-highest m3-state-layer border border-outline-variant/45"

const ROLE_FILTER_ICONS = {
	preview: SparkleIcon,
	moderator: ShieldStarIcon,
	admin: ShieldCheckIcon,
	owner: CrownSimpleIcon
} as const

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
		<form
			onSubmit={handleSave}
			className="bg-surface-container hover:bg-surface-container-high m3-effects-fast flex flex-col gap-2.5 rounded-[6px] px-4 py-3 first:rounded-t-[20px] last:rounded-b-[20px]"
		>
			<div
				className={cn(
					"grid grid-cols-1 items-center gap-3 lg:gap-4",
					canEdit ? POLICY_GRID_EDIT_CLASS : POLICY_GRID_VIEW_CLASS
				)}
			>
				<div className="flex min-w-0 items-center gap-2.5">
					<div className="bg-surface-container-highest text-on-surface flex size-8 shrink-0 items-center justify-center rounded-xl">
						<SlidersHorizontalIcon className="size-4 shrink-0" />
					</div>
					<h2 className="font-display text-on-surface truncate text-sm leading-none font-semibold">
						{gameMeta.label}
					</h2>
				</div>

				<div className="min-w-0 space-y-1 lg:space-y-0">
					<Label htmlFor={`internal-${policy.game}`} className="text-on-surface-variant text-[11px] font-medium lg:sr-only">
						Web Cap
					</Label>
					{catalogEntries.length > 0 ? (
						<Select value={internalVer} onValueChange={handleInternalChange} disabled={!canEdit}>
							<SelectTrigger
								id={`internal-${policy.game}`}
								size="sm"
								className={cn("h-9 w-full rounded-[12px] text-xs lg:max-w-[220px]", POLICY_CONTROL_CLASS)}
							>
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
							className={cn("h-9 w-full rounded-[12px] font-mono text-xs lg:max-w-[220px]", POLICY_CONTROL_CLASS)}
						/>
					)}
				</div>

				<div className="min-w-0 space-y-1 lg:space-y-0">
					<Label htmlFor={`rom-${policy.game}`} className="text-on-surface-variant text-[11px] font-medium lg:sr-only">
						Cabinet Cap
					</Label>
					<Select value={romSelectValue} onValueChange={handleRomSelectChange} disabled={!canEdit}>
						<SelectTrigger
							id={`rom-${policy.game}`}
							size="sm"
							className={cn("h-9 w-full rounded-[12px] text-xs lg:max-w-[220px]", POLICY_CONTROL_CLASS)}
						>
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
							className={cn("mt-1.5 h-8 w-full rounded-[10px] font-mono text-xs lg:max-w-[220px]", POLICY_CONTROL_CLASS)}
						/>
					)}
				</div>

				<label className="flex cursor-pointer items-center justify-between gap-2 lg:justify-start">
					<span className="text-on-surface-variant text-xs font-medium lg:hidden">Web Gate</span>
					<div className="flex items-center gap-2">
						<Switch checked={webGate} disabled={!canEdit} onCheckedChange={setWebGate} className="shrink-0" />
						<span
							className={cn(
								"inline-flex h-6 min-w-[62px] shrink-0 items-center justify-center rounded-full border px-2.5 text-[11px] leading-none font-semibold whitespace-nowrap transition-colors",
								webGate
									? "border-transparent bg-tone-info text-on-tone-info"
									: "border-outline-variant/50 bg-surface-container-highest text-on-surface-variant"
							)}
						>
							{webGate ? "Gated" : "Open"}
						</span>
					</div>
				</label>

				<label className="flex cursor-pointer items-center justify-between gap-2 lg:justify-start">
					<span className="text-on-surface-variant text-xs font-medium lg:hidden">Cabinet Gate</span>
					<div className="flex items-center gap-2">
						<Switch checked={cabGate} disabled={!canEdit} onCheckedChange={setCabGate} className="shrink-0" />
						<span
							className={cn(
								"inline-flex h-6 min-w-[62px] shrink-0 items-center justify-center rounded-full border px-2.5 text-[11px] leading-none font-semibold whitespace-nowrap transition-colors",
								cabGate
									? "border-transparent bg-tone-danger text-on-tone-danger"
									: "border-outline-variant/50 bg-surface-container-highest text-on-surface-variant"
							)}
						>
							{cabGate ? "Gated" : "Open"}
						</span>
					</div>
				</label>

				{canEdit && (
					<div className="flex items-center justify-end gap-1.5">
						{retailN1 && !isAtRetailN1 && (
							<Button
								type="button"
								size="icon"
								variant="ghost"
								onClick={handleResetRetailN1}
								title="Reset to Retail n-1"
								aria-label={`Reset ${gameMeta.label} to Retail n-1`}
								className="size-8 shrink-0"
							>
								<ArrowCounterClockwiseIcon className="size-3.5 shrink-0" />
							</Button>
						)}
						<Button
							type="submit"
							size="sm"
							disabled={!isDirty || !isValid || updateMutation.isPending}
							className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 px-3 text-xs leading-none"
						>
							<FloppyDiskIcon className="size-3.5 shrink-0" />
							<span className="leading-none">{updateMutation.isPending ? "Saving..." : "Save"}</span>
						</Button>
					</div>
				)}
			</div>

			{isRomMismatched && selectedCatalogEntry && (
				<div className="bg-surface-container-low flex flex-wrap items-center justify-between gap-2 rounded-[12px] px-3 py-1.5">
					<div className="flex min-w-0 items-center gap-2 text-xs">
						<span className="bg-tone-warning text-on-tone-warning inline-flex h-5 shrink-0 items-center rounded-full border border-transparent px-2 text-[10px] leading-none font-semibold">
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

	const {
		containerRef: presetsContainerRef,
		pageSize: presetsPageSize,
		gridStyle: presetsGridStyle
	} = useViewportGrid({
		minWidth: 320,
		minHeight: 148,
		gap: 12,
		minCols: 1,
		maxCols: canEdit ? 2 : 3,
		minRows: 2,
		maxRows: 6,
		fallback: 6
	})

	const {
		page: presetsPage,
		setPage: setPresetsPage,
		totalPages: presetsTotalPages,
		paged: paginatedPresets
	} = usePagination(presets, presetsPageSize)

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
		<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 xl:grid-cols-12">
			{canEdit && (
				<form
					onSubmit={handleSubmit}
					className="bg-surface-container flex min-h-0 flex-col justify-between gap-4 overflow-y-auto rounded-[24px] p-5 xl:col-span-6"
				>
					<div className="space-y-4">
						<div className="flex items-start justify-between gap-2">
							<div className="min-w-0">
								<div className="flex items-center gap-2">
									<SparkleIcon className="text-primary size-5 shrink-0" />
									<h2 className="font-display text-on-surface text-base leading-tight font-semibold">
										Create or Update Preset
									</h2>
								</div>
								<p className="text-on-surface-variant mt-1 text-xs">
									Bundle roles and version rules into reusable one-click grants for the user inspector and bulk
									actions.
								</p>
							</div>
							{(slug || name || selectedRoles.length > 0 || versionRules.length > 0) && (
								<Button type="button" variant="ghost" size="sm" onClick={resetForm} className="shrink-0">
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
									Duration (days)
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
									const RoleIcon = ROLE_FILTER_ICONS[roleSlug as keyof typeof ROLE_FILTER_ICONS]
									return (
										<FilterChip
											key={roleSlug}
											selected={checked}
											onSelectedChange={() => toggleRole(roleSlug)}
											icon={RoleIcon}
											selectedClassName={ROLE_BADGE_STYLES[roleSlug]}
											className="capitalize"
										>
											{roleSlug}
										</FilterChip>
									)
								})}
							</div>
						</div>

						<div className="space-y-2.5">
							<Label className="text-on-surface-variant text-xs font-medium">Included Version Rules</Label>
							<div className="bg-surface-container-low space-y-3 rounded-[16px] p-3">
								<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
									<Select
										value={ruleGame}
										onValueChange={val => {
											setRuleGame(val as PermissionGameKey)
											setRuleVersion("-1")
										}}
									>
										<SelectTrigger className="w-full text-xs">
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
										<SelectTrigger className="w-full text-xs">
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
										<SelectTrigger className="w-full text-xs">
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
									<div className="flex flex-wrap items-center gap-2">
										<FilterChip selected={ruleWeb} onSelectedChange={setRuleWeb} icon={GlobeIcon}>
											Web Access
										</FilterChip>
										<FilterChip selected={ruleCab} onSelectedChange={setRuleCab} icon={GameControllerIcon}>
											Cabinet Access
										</FilterChip>
									</div>
									<Button
										type="button"
										variant="secondary"
										size="sm"
										disabled={!ruleWeb && !ruleCab}
										onClick={addVersionRule}
									>
										<PlusIcon className="size-3.5 shrink-0" />
										<span className="leading-none">Add Rule</span>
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
												<ProhibitIcon className="size-3.5 shrink-0" />
											) : (
												<CheckCircleIcon className="size-3.5 shrink-0" />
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
												<TrashIcon className="size-3 shrink-0" />
											</button>
										</Badge>
									))}
								</div>
							)}
						</div>
					</div>

					<div className="flex justify-end pt-2">
						<Button type="submit" size="sm" disabled={!canSubmit || upsertMutation.isPending}>
							<FloppyDiskIcon className="size-4 shrink-0" />
							<span className="leading-none">{upsertMutation.isPending ? "Saving..." : "Save Preset"}</span>
						</Button>
					</div>
				</form>
			)}

			<div className={cn("flex min-h-0 flex-1 flex-col gap-3", canEdit ? "xl:col-span-6" : "xl:col-span-12")}>
				<div ref={presetsContainerRef} className="flex min-h-0 flex-1 flex-col">
					{isLoading ? (
						<div className="bg-surface-container-low flex flex-1 items-center justify-center rounded-[24px]">
							<Spinner size={24} />
						</div>
					) : error ? (
						<div className="bg-error-container text-on-error-container rounded-[16px] p-4 text-sm">
							Failed to load access presets.
						</div>
					) : presets.length === 0 ? (
						<div className="bg-surface-container-low text-on-surface-variant flex flex-1 items-center justify-center rounded-[24px] p-6 text-center text-sm">
							No access presets configured yet.
						</div>
					) : (
						<div
							style={presetsGridStyle}
							className={cn("grid min-h-0 flex-1 gap-3", !presetsGridStyle && "grid-cols-1 lg:grid-cols-2")}
						>
							{paginatedPresets.map(preset => (
								<div
									key={preset.id}
									className="bg-surface-container flex h-full min-w-0 flex-col justify-between gap-3 rounded-[22px] p-4"
								>
									<div className="flex items-start justify-between gap-2">
										<div className="min-w-0">
											<div className="flex flex-wrap items-center gap-2">
												<h3 className="font-display text-on-surface truncate text-sm font-semibold">
													{preset.name}
												</h3>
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
												<p className="text-on-surface-variant mt-1 line-clamp-2 text-xs">{preset.description}</p>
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
													<PencilSimpleIcon className="size-4 shrink-0" />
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
													<TrashIcon className="size-4 shrink-0" />
												</Button>
											</div>
										)}
									</div>

									<div className="flex flex-wrap gap-1.5">
										{preset.roles.map(role => (
											<Badge
												key={role.roleId}
												variant="outline"
												className={cn("h-6 rounded-full border-transparent px-2.5 text-[11px] leading-none capitalize", ROLE_BADGE_STYLES[role.slug])}
											>
												{role.name}
											</Badge>
										))}
										{preset.versions.map(v => (
											<Badge
												key={v.id}
												variant="secondary"
												className={cn(
													"h-6 gap-1 rounded-full px-2.5 text-[11px] leading-none",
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

				<div className="shrink-0">
					<Pagination page={presetsPage} totalPages={presetsTotalPages} onPageChange={setPresetsPage} />
				</div>
			</div>
		</div>
	)
}

const AdminPolicy = () => {
	const canEdit = useHasCapability("policy.manage")
	const { data: policies = [], isLoading, error } = useAdminVersionPolicies()
	const { data: catalogData } = useAdminVersionCatalog()
	const syncFeedMutation = useSyncAllnetFeed()
	const latestRetailCheck = catalogData?.observations?.[0]?.lastSeenAt ?? null

	const [promoteOpen, setPromoteOpen] = useState(false)
	const [promotePrefill, setPromotePrefill] = useState<PromotePrefill | null>(null)

	const { containerRef: policyContainerRef, pageSize: policyPageSize } = useViewportTable({
		rowHeight: 65,
		headerHeight: 48,
		minRows: 5,
		fallback: 10
	})
	const {
		page: policyPage,
		setPage: setPolicyPage,
		totalPages: policyTotalPages,
		paged: paginatedPolicies
	} = usePagination(policies, policyPageSize)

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
				<Tabs defaultValue="policy" className="flex min-h-0 w-full flex-1 flex-col gap-4">
					<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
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

						{canEdit && (
							<Button
								type="button"
								size="sm"
								variant="secondary"
								disabled={syncFeedMutation.isPending}
								onClick={() => syncFeedMutation.mutate()}
								className="inline-flex h-9 shrink-0 items-center gap-1.5 text-xs leading-none"
							>
								<ArrowsClockwiseIcon
									className={cn("size-3.5 shrink-0", syncFeedMutation.isPending && "animate-spin")}
								/>
								<span className="leading-none">
									{syncFeedMutation.isPending ? "Checking..." : "Check ALL.Net Feed"}
								</span>
							</Button>
						)}
					</div>

					<TabsContent
						value="policy"
						className="mt-0 min-h-0 flex-1 flex-col gap-4 data-[state=active]:flex"
					>
						<RetailFeedStrip
							canEdit={canEdit}
							observations={catalogData?.observations ?? []}
							onPromoteFromObservation={handlePromoteFromObservation}
						/>

						{isLoading ? (
							<div className="flex min-h-0 flex-1 items-center justify-center">
								<Spinner size={28} />
							</div>
						) : error ? (
							<div className="bg-error-container text-on-error-container rounded-[16px] p-4 text-sm">
								Failed to load game version policies.
							</div>
						) : (
							<div
								ref={policyContainerRef}
								className="bg-surface-container-low flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px] px-3 pt-2 pb-3"
							>
								<div
									className={cn(
										"font-display text-on-surface-variant hidden shrink-0 items-center gap-3 px-4 py-2 text-[11px] font-bold tracking-[0.06em] uppercase lg:grid lg:gap-4",
										canEdit ? POLICY_GRID_EDIT_CLASS : POLICY_GRID_VIEW_CLASS
									)}
								>
									<span>Game</span>
									<span>Web Cap</span>
									<span>Cabinet Cap</span>
									<span>Web Gate</span>
									<span>Cabinet Gate</span>
									{canEdit && <span className="text-right">Action</span>}
								</div>
								<div className="min-h-0 flex-1 overflow-y-auto">
									<div className="flex flex-col gap-[5px]">
										{paginatedPolicies.map(policy => (
											<PolicyCard
												key={`${policy.game}:${policy.publicMaxInternalVersion}:${policy.publicMaxRomVersion}:${policy.enforceWebGate}:${policy.enforceCabinetGate}`}
												policy={policy}
												catalogEntries={catalogData?.byGame[policy.game] ?? []}
												canEdit={canEdit}
											/>
										))}
									</div>
								</div>
							</div>
						)}

						<div className="shrink-0">
							<Pagination
								page={policyPage}
								totalPages={policyTotalPages}
								onPageChange={setPolicyPage}
								status={
									latestRetailCheck ? (
										<span className="bg-surface-container-low text-on-surface-variant inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs leading-none">
											<span>Last retail check:</span>
											<span className="text-on-surface font-mono tabular-nums">
												{new Date(latestRetailCheck).toLocaleString()}
											</span>
										</span>
									) : undefined
								}
							/>
						</div>
					</TabsContent>

					<TabsContent
						value="catalog"
						className="mt-0 min-h-0 flex-1 flex-col data-[state=active]:flex"
					>
						<VersionCatalogPanel canEdit={canEdit} onOpenPromote={handleOpenPromote} />
					</TabsContent>

					<TabsContent
						value="presets"
						className="mt-0 min-h-0 flex-1 flex-col data-[state=active]:flex"
					>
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
