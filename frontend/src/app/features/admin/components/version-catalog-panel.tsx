import { useMemo, useState } from "react"

import {
	ArrowsClockwiseIcon,
	MagnifyingGlassIcon,
	PencilSimpleIcon,
	PlusIcon,
	RocketLaunchIcon,
	TrashIcon
} from "@phosphor-icons/react"

import {
	type AdminFeedObservation,
	useAdminVersionCatalog,
	useDeleteAdminRomRange,
	usePromoteAdminRelease,
	useSyncAllnetFeed,
	useUpdateFeedObservation,
	useUpsertAdminRomRange,
	useUpsertAdminVersion
} from "@/app/features/admin/hooks"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle
} from "@/app/shared/components/ui/dialog"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { Switch } from "@/app/shared/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportTable } from "@/app/shared/hooks/use-viewport-layout"
import { cn } from "@/app/shared/utils"
import {
	formatRomCode,
	type GameRomRangeEntry,
	type GameVersionCatalogEntry,
	isPermissionGameKey,
	PERMISSION_GAME_KEYS,
	PERMISSION_GAMES,
	type PermissionGameKey,
	type RetailTier,
	type RomRegion
} from "@/app/shared/utils/permissions"

const RETAIL_TIER_OPTIONS: { value: RetailTier; label: string }[] = [
	{ value: "n-0", label: "n-0 (Latest)" },
	{ value: "n-1", label: "n-1 (Public Cap)" },
	{ value: "n-2", label: "n-2" },
	{ value: "legacy", label: "Legacy" },
	{ value: "upcoming", label: "Upcoming" }
]

const REGION_OPTIONS: RomRegion[] = ["JP", "INTL", "CN", "LEGACY"]

const TIER_PILL_STYLES: Record<RetailTier, string> = {
	"n-0": "border-red-700/80 bg-red-900 text-white",
	"n-1": "border-blue-700/80 bg-blue-900 text-white",
	"n-2": "border-transparent bg-secondary-container text-on-secondary-container",
	legacy: "border-transparent bg-surface-container-highest text-on-surface-variant",
	upcoming: "border-violet-700/80 bg-violet-900 text-white"
}

export interface PromotePrefill {
	game: PermissionGameKey
	internalVersion: number
	name: string
	primaryGameCode: string
	jpMinRom: number
	jpMaxRom: number
	releasedAt: string
}

export function PromoteReleaseDialog({
	open,
	prefill,
	onClose
}: {
	open: boolean
	prefill: PromotePrefill | null
	onClose: () => void
}) {
	if (!open) return null
	const key = prefill ? `${prefill.game}:${prefill.internalVersion}:${prefill.jpMinRom}` : "manual"
	return <PromoteReleaseDialogInner key={key} prefill={prefill} onClose={onClose} />
}

function PromoteReleaseDialogInner({ prefill, onClose }: { prefill: PromotePrefill | null; onClose: () => void }) {
	const { data: catalog } = useAdminVersionCatalog()
	const promoteMutation = usePromoteAdminRelease()

	const initialGame: PermissionGameKey = prefill?.game ?? "chunithm"
	const latestForInitial = catalog?.byGame[initialGame]?.[0]

	const [game, setGame] = useState<PermissionGameKey>(initialGame)
	const [internalVersion, setInternalVersion] = useState(
		String(prefill?.internalVersion ?? (latestForInitial ? latestForInitial.internalVersion + 1 : 0))
	)
	const [name, setName] = useState(prefill?.name ?? "")
	const [primaryGameCode, setPrimaryGameCode] = useState(
		prefill?.primaryGameCode ?? PERMISSION_GAMES[initialGame].defaultGameCode
	)
	const [jpMinRom, setJpMinRom] = useState(
		String(prefill?.jpMinRom ?? (latestForInitial ? latestForInitial.jpMaxRom + 1 : 100))
	)
	const [jpMaxRom, setJpMaxRom] = useState(
		String(prefill?.jpMaxRom ?? (latestForInitial ? latestForInitial.jpMaxRom + 5 : 104))
	)
	const [releasedAt, setReleasedAt] = useState(prefill?.releasedAt ?? "")
	const [isSupported, setIsSupported] = useState(false)
	const [syncPolicyToNewN1, setSyncPolicyToNewN1] = useState(true)

	const handleGameChange = (next: string) => {
		if (!isPermissionGameKey(next)) return
		setGame(next)
		setPrimaryGameCode(PERMISSION_GAMES[next].defaultGameCode)
		const latest = catalog?.byGame[next]?.[0]
		if (latest) {
			setInternalVersion(String(latest.internalVersion + 1))
			const isDirect = PERMISSION_GAMES[next].isDirectVersion
			setJpMinRom(String(isDirect ? latest.internalVersion + 1 : latest.jpMaxRom + 1))
			setJpMaxRom(String(isDirect ? latest.internalVersion + 1 : latest.jpMaxRom + 5))
		}
	}

	const parsedInternal = Number(internalVersion)
	const parsedMin = Number(jpMinRom)
	const parsedMax = Number(jpMaxRom)
	const valid =
		name.trim().length > 0 &&
		primaryGameCode.trim().length >= 2 &&
		Number.isInteger(parsedInternal) &&
		parsedInternal >= 0 &&
		Number.isInteger(parsedMin) &&
		Number.isInteger(parsedMax) &&
		parsedMin <= parsedMax

	const currentN0 = catalog?.byGame[game]?.find(v => v.retailTier === "n-0")

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		if (!valid) return
		promoteMutation.mutate(
			{
				game,
				internalVersion: parsedInternal,
				name: name.trim(),
				primaryGameCode: primaryGameCode.trim().toUpperCase(),
				jpMinRom: parsedMin,
				jpMaxRom: parsedMax,
				releasedAt: releasedAt.trim() || null,
				isSupported,
				syncPolicyToNewN1
			},
			{ onSuccess: onClose }
		)
	}

	return (
		<Dialog open onOpenChange={open => !open && onClose()}>
			<DialogContent className="bg-surface-container rounded-[20px] sm:max-w-lg">
				<DialogHeader>
					<DialogTitle className="font-display text-sm font-semibold">Promote Retail n-0 Release</DialogTitle>
					<DialogDescription className="text-xs">
						Adds the new retail n-0 release and atomically shifts{" "}
						{currentN0 ? `${currentN0.name} (v${currentN0.internalVersion})` : "the current n-0"} down to retail n-1.
					</DialogDescription>
				</DialogHeader>

				<form onSubmit={handleSubmit} className="space-y-3.5">
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Game</Label>
							<Select value={game} onValueChange={handleGameChange}>
								<SelectTrigger className="w-full">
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
						</div>

						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Internal Version</Label>
							<Input
								type="number"
								min={0}
								max={999}
								value={internalVersion}
								onChange={e => setInternalVersion(e.target.value)}
								className="font-mono text-xs tabular-nums"
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Release Title</Label>
							<Input
								value={name}
								onChange={e => setName(e.target.value)}
								placeholder="e.g. Season 7 or MATE PLUS"
								className="text-xs"
							/>
						</div>

						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Primary Game Code</Label>
							<Input
								value={primaryGameCode}
								onChange={e => setPrimaryGameCode(e.target.value.toUpperCase())}
								placeholder="SDHD"
								className="font-mono text-xs uppercase"
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">JP Min ROM</Label>
							<Input
								type="number"
								min={0}
								max={99999}
								value={jpMinRom}
								onChange={e => setJpMinRom(e.target.value)}
								className="font-mono text-xs tabular-nums"
							/>
						</div>
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">JP Max ROM</Label>
							<Input
								type="number"
								min={0}
								max={99999}
								value={jpMaxRom}
								onChange={e => setJpMaxRom(e.target.value)}
								className="font-mono text-xs tabular-nums"
							/>
						</div>
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Release Date</Label>
							<Input
								type="date"
								value={releasedAt}
								onChange={e => setReleasedAt(e.target.value)}
								className="font-mono text-xs"
							/>
						</div>
					</div>

					<div className="bg-surface-container-low space-y-2.5 rounded-[14px] p-3.5">
						<label className="flex cursor-pointer items-center gap-2.5">
							<Switch checked={syncPolicyToNewN1} onCheckedChange={setSyncPolicyToNewN1} className="shrink-0" />
							<div className="flex flex-col justify-center">
								<span className="text-on-surface text-xs leading-tight font-semibold">
									Update public policy to new n-1
								</span>
								<span className="text-on-surface-variant mt-0.5 text-[11px] leading-tight">
									Automatically raises public cap to {currentN0 ? currentN0.name : "the previous n-0 release"}
								</span>
							</div>
						</label>
						<label className="flex cursor-pointer items-center gap-2.5">
							<Switch checked={isSupported} onCheckedChange={setIsSupported} className="shrink-0" />
							<div className="flex flex-col justify-center">
								<span className="text-on-surface text-xs leading-tight font-semibold">Server handlers ready</span>
								<span className="text-on-surface-variant mt-0.5 text-[11px] leading-tight">
									Leave off if tracking an official retail release before importing data
								</span>
							</div>
						</label>
					</div>

					<DialogFooter>
						<Button type="button" variant="ghost" size="sm" onClick={onClose} className="h-9 text-xs leading-none">
							Cancel
						</Button>
						<Button
							type="submit"
							size="sm"
							disabled={!valid || promoteMutation.isPending}
							className="inline-flex h-9 items-center gap-1.5 text-xs leading-none"
						>
							<RocketLaunchIcon className="size-3.5 shrink-0" />
							<span className="leading-none">{promoteMutation.isPending ? "Promoting..." : "Promote to n-0"}</span>
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}

function EditVersionDialog({
	entry,
	ranges,
	onClose
}: {
	entry: GameVersionCatalogEntry | "new" | null
	ranges: GameRomRangeEntry[]
	onClose: () => void
}) {
	if (!entry) return null
	const key = entry === "new" ? "new" : `${entry.game}:${entry.internalVersion}`
	return <EditVersionDialogInner key={key} entry={entry} ranges={ranges} onClose={onClose} />
}

function EditVersionDialogInner({
	entry,
	ranges,
	onClose
}: {
	entry: GameVersionCatalogEntry | "new"
	ranges: GameRomRangeEntry[]
	onClose: () => void
}) {
	const upsertMutation = useUpsertAdminVersion()
	const upsertRangeMutation = useUpsertAdminRomRange()
	const deleteRangeMutation = useDeleteAdminRomRange()
	const isNew = entry === "new"

	const [game, setGame] = useState<PermissionGameKey>(isNew ? "chunithm" : entry.game)
	const [internalVersion, setInternalVersion] = useState(isNew ? "" : String(entry.internalVersion))
	const [name, setName] = useState(isNew ? "" : entry.name)
	const [retailTier, setRetailTier] = useState<RetailTier>(isNew ? "legacy" : entry.retailTier)
	const [primaryGameCode, setPrimaryGameCode] = useState(
		isNew ? PERMISSION_GAMES.chunithm.defaultGameCode : entry.primaryGameCode
	)
	const [jpMinRom, setJpMinRom] = useState(isNew ? "" : String(entry.jpMinRom))
	const [jpMaxRom, setJpMaxRom] = useState(isNew ? "" : String(entry.jpMaxRom))
	const [releasedAt, setReleasedAt] = useState(isNew ? "" : (entry.releasedAt ?? ""))
	const [isSupported, setIsSupported] = useState(isNew ? true : entry.isSupported)

	// Regional ROM range builder
	const [rangeCode, setRangeCode] = useState("")
	const [rangeMin, setRangeMin] = useState("")
	const [rangeMax, setRangeMax] = useState("")
	const [rangeRegion, setRangeRegion] = useState<RomRegion>("INTL")
	const [rangeLabel, setRangeLabel] = useState("")

	const versionRanges = useMemo(() => {
		if (isNew) return []
		return ranges.filter(r => r.game === entry.game && r.internalVersion === entry.internalVersion)
	}, [isNew, entry, ranges])

	const parsedInternal = Number(internalVersion)
	const parsedMin = Number(jpMinRom)
	const parsedMax = Number(jpMaxRom)
	const valid =
		name.trim().length > 0 &&
		primaryGameCode.trim().length >= 2 &&
		Number.isInteger(parsedInternal) &&
		parsedInternal >= 0 &&
		Number.isInteger(parsedMin) &&
		Number.isInteger(parsedMax) &&
		parsedMin <= parsedMax

	const handleSaveVersion = (e: React.FormEvent) => {
		e.preventDefault()
		if (!valid) return
		upsertMutation.mutate(
			{
				game,
				internalVersion: parsedInternal,
				name: name.trim(),
				retailTier,
				primaryGameCode: primaryGameCode.trim().toUpperCase(),
				jpMinRom: parsedMin,
				jpMaxRom: parsedMax,
				releasedAt: releasedAt.trim() || null,
				isSupported,
				syncPrimaryRomRange: true
			},
			{ onSuccess: onClose }
		)
	}

	const handleAddRange = () => {
		if (isNew) return
		const minR = Number(rangeMin)
		const maxR = Number(rangeMax)
		if (!rangeCode.trim() || !Number.isInteger(minR) || !Number.isInteger(maxR) || minR > maxR) return
		upsertRangeMutation.mutate(
			{
				game: entry.game,
				internalVersion: entry.internalVersion,
				gameCode: rangeCode.trim().toUpperCase(),
				minRom: minR,
				maxRom: maxR,
				region: rangeRegion,
				label: rangeLabel.trim() || null
			},
			{
				onSuccess: () => {
					setRangeCode("")
					setRangeMin("")
					setRangeMax("")
					setRangeLabel("")
				}
			}
		)
	}

	return (
		<Dialog open onOpenChange={open => !open && onClose()}>
			<DialogContent className="bg-surface-container rounded-[20px] sm:max-w-xl">
				<DialogHeader>
					<DialogTitle className="font-display text-sm font-semibold">
						{isNew ? "Add Version to Catalog" : `Edit ${PERMISSION_GAMES[entry.game].label} v${entry.internalVersion}`}
					</DialogTitle>
					<DialogDescription className="text-xs">
						Defines canonical release metadata and multi-region cabinet ROM mappings.
					</DialogDescription>
				</DialogHeader>

				<form onSubmit={handleSaveVersion} className="space-y-3.5">
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Game</Label>
							<Select
								value={game}
								disabled={!isNew}
								onValueChange={val => {
									if (isPermissionGameKey(val)) {
										setGame(val)
										setPrimaryGameCode(PERMISSION_GAMES[val].defaultGameCode)
									}
								}}
							>
								<SelectTrigger className="w-full">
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
						</div>

						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Internal Version</Label>
							<Input
								type="number"
								min={0}
								max={999}
								disabled={!isNew}
								value={internalVersion}
								onChange={e => setInternalVersion(e.target.value)}
								className="font-mono text-xs tabular-nums"
							/>
						</div>

						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Retail Tier</Label>
							<Select value={retailTier} onValueChange={v => setRetailTier(v as RetailTier)}>
								<SelectTrigger className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{RETAIL_TIER_OPTIONS.map(opt => (
										<SelectItem key={opt.value} value={opt.value}>
											{opt.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Title</Label>
							<Input value={name} onChange={e => setName(e.target.value)} className="text-xs" />
						</div>
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Primary Game Code</Label>
							<Input
								value={primaryGameCode}
								onChange={e => setPrimaryGameCode(e.target.value.toUpperCase())}
								className="font-mono text-xs uppercase"
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Min ROM</Label>
							<Input
								type="number"
								min={0}
								max={99999}
								value={jpMinRom}
								onChange={e => setJpMinRom(e.target.value)}
								className="font-mono text-xs tabular-nums"
							/>
						</div>
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Max ROM</Label>
							<Input
								type="number"
								min={0}
								max={99999}
								value={jpMaxRom}
								onChange={e => setJpMaxRom(e.target.value)}
								className="font-mono text-xs tabular-nums"
							/>
						</div>
						<div className="space-y-1.5">
							<Label className="text-on-surface-variant text-xs font-medium">Release Date</Label>
							<Input
								type="date"
								value={releasedAt}
								onChange={e => setReleasedAt(e.target.value)}
								className="font-mono text-xs"
							/>
						</div>
					</div>

					<label className="flex cursor-pointer items-center gap-2.5">
						<Switch checked={isSupported} onCheckedChange={setIsSupported} className="shrink-0" />
						<span className="text-on-surface text-xs leading-tight font-medium">
							Supported on server (handlers/data imported)
						</span>
					</label>

					{!isNew && (
						<div className="bg-surface-container-low space-y-2.5 rounded-[14px] p-3.5">
							<div className="text-on-surface text-xs font-semibold">Cabinet ROM Ranges</div>
							{versionRanges.length === 0 ? (
								<p className="text-on-surface-variant text-[11px]">No ROM ranges mapped yet.</p>
							) : (
								<div className="space-y-1.5">
									{versionRanges.map(r => (
										<div
											key={`${r.gameCode}:${r.minRom}`}
											className="bg-surface-container flex items-center justify-between gap-2 rounded-[10px] px-2.5 py-1.5 text-xs"
										>
											<div className="flex min-w-0 items-center gap-2">
												<span className="text-on-surface font-mono font-semibold">{r.gameCode}</span>
												<span className="text-on-surface-variant font-mono tabular-nums">
													{r.minRom}-{r.maxRom}
												</span>
												<span className="bg-surface-container-highest text-on-surface-variant inline-flex h-5 items-center rounded-full px-2 text-[10px] leading-none font-semibold">
													{r.region}
												</span>
												{r.label && <span className="text-on-surface-variant truncate">{r.label}</span>}
											</div>
											<Button
												type="button"
												size="icon"
												variant="ghost"
												className="text-error hover:bg-error-container hover:text-on-error-container size-6 shrink-0"
												disabled={deleteRangeMutation.isPending}
												onClick={() => deleteRangeMutation.mutate({ gameCode: r.gameCode, minRom: r.minRom })}
											>
												<TrashIcon className="size-3.5 shrink-0" />
											</Button>
										</div>
									))}
								</div>
							)}

							<div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-5">
								<Input
									placeholder="Code (SDGS)"
									value={rangeCode}
									onChange={e => setRangeCode(e.target.value.toUpperCase())}
									className="h-8 font-mono text-xs uppercase"
								/>
								<Input
									type="number"
									placeholder="Min ROM"
									value={rangeMin}
									onChange={e => setRangeMin(e.target.value)}
									className="h-8 font-mono text-xs tabular-nums"
								/>
								<Input
									type="number"
									placeholder="Max ROM"
									value={rangeMax}
									onChange={e => setRangeMax(e.target.value)}
									className="h-8 font-mono text-xs tabular-nums"
								/>
								<Select value={rangeRegion} onValueChange={v => setRangeRegion(v as RomRegion)}>
									<SelectTrigger size="sm" className="h-8 w-full text-xs">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{REGION_OPTIONS.map(reg => (
											<SelectItem key={reg} value={reg}>
												{reg}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<Button
									type="button"
									size="sm"
									variant="secondary"
									onClick={handleAddRange}
									disabled={upsertRangeMutation.isPending}
									className="inline-flex h-8 items-center justify-center gap-1 text-xs leading-none"
								>
									<PlusIcon className="size-3.5 shrink-0" />
									<span className="leading-none">Add</span>
								</Button>
							</div>
						</div>
					)}

					<DialogFooter>
						<Button type="button" variant="ghost" size="sm" onClick={onClose} className="h-9 text-xs leading-none">
							Cancel
						</Button>
						<Button
							type="submit"
							size="sm"
							disabled={!valid || upsertMutation.isPending}
							className="h-9 text-xs leading-none"
						>
							{upsertMutation.isPending ? "Saving..." : "Save Version"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	)
}

export function RetailFeedStrip({
	canEdit,
	observations,
	onPromoteFromObservation
}: {
	canEdit: boolean
	observations: AdminFeedObservation[]
	onPromoteFromObservation: (obs: AdminFeedObservation) => void
}) {
	const syncMutation = useSyncAllnetFeed()
	const updateObsMutation = useUpdateFeedObservation()
	const pending = observations.filter(o => o.status === "pending")
	const latestSeen = observations[0]?.lastSeenAt ?? null

	return (
		<div className="space-y-3">
			<div className="bg-surface-container-low flex flex-wrap items-center justify-between gap-3 rounded-[20px] px-4 py-3 text-xs">
				<div className="min-w-0 flex-1">
					<p className="text-on-surface-variant">
						Controls the public n-1 baseline per title from{" "}
						<span className="text-on-surface font-mono">diana_game_versions</span>.
						{latestSeen && (
							<span className="ml-1.5">
								Last retail check: <span className="text-on-surface font-mono">{new Date(latestSeen).toLocaleString()}</span>
							</span>
						)}
					</p>
				</div>
				{canEdit && (
					<Button
						type="button"
						size="sm"
						variant="secondary"
						disabled={syncMutation.isPending}
						onClick={() => syncMutation.mutate()}
						className="inline-flex h-9 shrink-0 items-center gap-1.5 text-xs leading-none"
					>
						<ArrowsClockwiseIcon className={cn("size-3.5 shrink-0", syncMutation.isPending && "animate-spin")} />
						<span className="leading-none">{syncMutation.isPending ? "Checking..." : "Check ALL.Net Feed"}</span>
					</Button>
				)}
			</div>

			{pending.length > 0 && (
				<div className="bg-surface-container space-y-2.5 rounded-[20px] p-4">
					<div className="flex items-center justify-between gap-2">
						<div className="font-display text-on-surface text-sm font-semibold">
							Pending Retail Version Updates ({pending.length})
						</div>
						<span className="text-on-surface-variant text-[11px]">Read-only check from sls-tech.jp/allnet</span>
					</div>
					<div className="space-y-2">
						{pending.map(obs => (
							<div
								key={obs.id}
								className="bg-surface-container-low flex flex-wrap items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5 text-xs"
							>
								<div className="flex min-w-0 items-center gap-2.5">
									<span className="inline-flex h-5 shrink-0 items-center rounded-full border border-amber-700/80 bg-amber-900 px-2 text-[10px] leading-none font-semibold text-white">
										{PERMISSION_GAMES[obs.game]?.shortLabel ?? obs.game}
									</span>
									<span className="text-on-surface truncate font-medium">{obs.observedTitle}</span>
									<span className="text-on-surface-variant shrink-0 font-mono tabular-nums">
										ROM {obs.observedRom} ({formatRomCode(obs.observedRom)})
									</span>
									{obs.observedPatch && (
										<span className="bg-surface-container-highest text-on-surface-variant inline-flex h-5 shrink-0 items-center rounded-full px-2 font-mono text-[10px] leading-none">
											{obs.observedPatch}
										</span>
									)}
									{obs.observedDate && (
										<span className="text-on-surface-variant shrink-0 font-mono text-[11px]">{obs.observedDate}</span>
									)}
								</div>
								{canEdit && (
									<div className="flex shrink-0 items-center gap-1.5">
										<Button
											type="button"
											size="sm"
											variant="secondary"
											onClick={() => onPromoteFromObservation(obs)}
											className="inline-flex h-7 items-center gap-1 text-xs leading-none"
										>
											<RocketLaunchIcon className="size-3.5 shrink-0" />
											<span className="leading-none">Promote</span>
										</Button>
										<Button
											type="button"
											size="sm"
											variant="ghost"
											disabled={updateObsMutation.isPending}
											onClick={() => updateObsMutation.mutate({ id: obs.id, status: "ignored" })}
											className="h-7 text-xs leading-none"
										>
											Dismiss
										</Button>
									</div>
								)}
							</div>
						))}
					</div>
				</div>
			)}
		</div>
	)
}

export function VersionCatalogPanel({
	canEdit,
	onOpenPromote
}: {
	canEdit: boolean
	onOpenPromote: (prefill: PromotePrefill | null) => void
}) {
	const { data, isLoading, error } = useAdminVersionCatalog()
	const [gameFilter, setGameFilter] = useState<string>("all")
	const [tierFilter, setTierFilter] = useState<string>("all")
	const [search, setSearch] = useState("")
	const [editing, setEditing] = useState<GameVersionCatalogEntry | "new" | null>(null)

	const versions = useMemo(() => data?.versions ?? [], [data?.versions])
	const romRanges = useMemo(() => data?.romRanges ?? [], [data?.romRanges])

	const rangeCountByKey = useMemo(() => {
		const map = new Map<string, number>()
		for (const r of romRanges) {
			const k = `${r.game}:${r.internalVersion}`
			map.set(k, (map.get(k) ?? 0) + 1)
		}
		return map
	}, [romRanges])

	const filtered = useMemo(() => {
		const q = search.trim().toLowerCase()
		return versions.filter(v => {
			if (gameFilter !== "all" && v.game !== gameFilter) return false
			if (tierFilter !== "all" && v.retailTier !== tierFilter) return false
			if (q) {
				const match =
					v.name.toLowerCase().includes(q) ||
					v.primaryGameCode.toLowerCase().includes(q) ||
					`v${v.internalVersion}`.includes(q) ||
					String(v.jpMaxRom).includes(q)
				if (!match) return false
			}
			return true
		})
	}, [versions, gameFilter, tierFilter, search])

	const { containerRef, pageSize } = useViewportTable({
		rowHeight: 54,
		headerHeight: 44,
		minRows: 5,
		fallback: 10
	})
	const {
		page,
		setPage,
		totalPages,
		paged: pageItems
	} = usePagination(filtered, pageSize, [gameFilter, tierFilter, search])

	const hasFilters = gameFilter !== "all" || tierFilter !== "all" || search.trim() !== ""

	return (
		<div className="flex min-h-[540px] flex-col gap-3.5">
			<div className="flex flex-wrap items-center justify-between gap-2.5">
				<div className="flex flex-wrap items-center gap-2">
					<div className="relative w-60">
						<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2" />
						<Input
							value={search}
							onChange={e => setSearch(e.target.value)}
							placeholder="Search title, code, ROM..."
							className="h-9 rounded-full pl-8 text-xs"
						/>
					</div>

					<Select value={gameFilter} onValueChange={setGameFilter}>
						<SelectTrigger size="sm" className="h-9 w-44 rounded-full text-xs">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All Games</SelectItem>
							{PERMISSION_GAME_KEYS.map(g => (
								<SelectItem key={g} value={g}>
									{PERMISSION_GAMES[g].label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>

					<Select value={tierFilter} onValueChange={setTierFilter}>
						<SelectTrigger size="sm" className="h-9 w-36 rounded-full text-xs">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All Tiers</SelectItem>
							{RETAIL_TIER_OPTIONS.map(t => (
								<SelectItem key={t.value} value={t.value}>
									{t.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>

					{hasFilters && (
						<Button
							type="button"
							size="sm"
							variant="ghost"
							onClick={() => {
								setGameFilter("all")
								setTierFilter("all")
								setSearch("")
							}}
							className="h-9 text-xs leading-none"
						>
							Clear
						</Button>
					)}
				</div>

				{canEdit && (
					<div className="flex items-center gap-2">
						<Button
							type="button"
							size="sm"
							variant="secondary"
							onClick={() => setEditing("new")}
							className="inline-flex h-9 items-center gap-1.5 text-xs leading-none"
						>
							<PlusIcon className="size-3.5 shrink-0" />
							<span className="leading-none">Add Version</span>
						</Button>
						<Button
							type="button"
							size="sm"
							onClick={() => onOpenPromote(null)}
							className="inline-flex h-9 items-center gap-1.5 text-xs leading-none"
						>
							<RocketLaunchIcon className="size-3.5 shrink-0" />
							<span className="leading-none">Promote n-0</span>
						</Button>
					</div>
				)}
			</div>

			{isLoading ? (
				<div className="bg-surface-container-low flex h-64 items-center justify-center rounded-[28px]">
					<Spinner size={28} />
				</div>
			) : error ? (
				<div className="bg-error-container text-on-error-container rounded-[16px] p-4 text-sm">
					Failed to load version catalog.
				</div>
			) : (
				<>
					<div
						ref={containerRef}
						className="bg-surface-container-low flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px]"
					>
						<Table containerClassName="rounded-none bg-transparent" className="[&_tbody_tr]:h-[var(--table-row-height,3.375rem)]">
							<TableHeader>
								<TableRow>
									<TableHead className="w-[150px]">Game</TableHead>
									<TableHead className="w-[72px]">Ver</TableHead>
									<TableHead>Release</TableHead>
									<TableHead className="w-[96px]">Tier</TableHead>
									<TableHead className="w-[150px]">JP ROM Span</TableHead>
									<TableHead className="w-[84px]">Code</TableHead>
									<TableHead className="w-[80px]">Ranges</TableHead>
									<TableHead className="w-[96px]">Status</TableHead>
									{canEdit && <TableHead className="w-[64px] text-right">Edit</TableHead>}
								</TableRow>
							</TableHeader>
							<TableBody>
								{pageItems.map(entry => {
									const count = rangeCountByKey.get(`${entry.game}:${entry.internalVersion}`) ?? 0
									return (
										<TableRow key={`${entry.game}:${entry.internalVersion}`}>
											<TableCell className="truncate font-medium text-xs">
												{PERMISSION_GAMES[entry.game]?.label ?? entry.game}
											</TableCell>
											<TableCell className="font-mono text-xs tabular-nums">v{entry.internalVersion}</TableCell>
											<TableCell className="max-w-[260px] truncate text-xs font-semibold">{entry.name}</TableCell>
											<TableCell>
												<span
													className={cn(
														"inline-flex h-6 min-w-[68px] items-center justify-center rounded-full border px-2.5 text-[11px] leading-none font-semibold",
														TIER_PILL_STYLES[entry.retailTier]
													)}
												>
													{entry.retailTier}
												</span>
											</TableCell>
											<TableCell className="font-mono text-xs tabular-nums">
												{entry.romRange ? `${entry.romRange} (${entry.jpMinRom}-${entry.jpMaxRom})` : `v${entry.jpMaxRom}`}
											</TableCell>
											<TableCell className="font-mono text-xs">{entry.primaryGameCode}</TableCell>
											<TableCell className="font-mono text-xs tabular-nums">
												<span className="bg-surface-container-highest text-on-surface inline-flex h-6 min-w-[32px] items-center justify-center rounded-full px-2 text-[11px] leading-none font-semibold">
													{count}
												</span>
											</TableCell>
											<TableCell>
												<span
													className={cn(
														"inline-flex h-6 min-w-[78px] items-center justify-center rounded-full px-2.5 text-[11px] leading-none font-semibold",
														entry.isSupported
															? "bg-secondary-container text-on-secondary-container"
															: "bg-surface-container-highest text-on-surface-variant"
													)}
												>
													{entry.isSupported ? "Supported" : "Tracked"}
												</span>
											</TableCell>
											{canEdit && (
												<TableCell className="text-right">
													<Button
														type="button"
														size="icon"
														variant="ghost"
														className="size-8"
														onClick={() => setEditing(entry)}
														title="Edit version and ROM ranges"
													>
														<PencilSimpleIcon className="size-4 shrink-0" />
													</Button>
												</TableCell>
											)}
										</TableRow>
									)
								})}
							</TableBody>
						</Table>
					</div>

					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</>
			)}

			<EditVersionDialog entry={editing} ranges={romRanges} onClose={() => setEditing(null)} />
		</div>
	)
}
