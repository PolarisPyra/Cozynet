import { useState } from "react"

import { DesktopIcon, FloppyDiskIcon, GlobeIcon, SlidersHorizontalIcon } from "@phosphor-icons/react"

import {
	type AdminVersionPolicy,
	useAdminVersionPolicies,
	useHasCapability,
	useUpdateAdminVersionPolicy
} from "@/app/features/admin/hooks"
import Header from "@/app/shared/components/common/header"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { Switch } from "@/app/shared/components/ui/switch"
import { Body, Container } from "@/app/shared/pages/layout/layout"
import { PERMISSION_GAMES } from "@/app/shared/utils/permissions"

function PolicyCard({ policy, canEdit }: { policy: AdminVersionPolicy; canEdit: boolean }) {
	const updateMutation = useUpdateAdminVersionPolicy()
	const gameMeta = PERMISSION_GAMES[policy.game]

	const [internalVer, setInternalVer] = useState(String(policy.publicMaxInternalVersion))
	const [romVer, setRomVer] = useState(String(policy.publicMaxRomVersion))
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

	const versionOptions = Object.entries(gameMeta.versions)
		.map(([id, name]) => ({ id: Number(id), name }))
		.sort((a, b) => b.id - a.id)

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
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-2.5">
					<SlidersHorizontalIcon className="text-primary size-5" />
					<div>
						<h2 className="font-display text-on-surface text-base font-semibold">{gameMeta.label}</h2>
						<p className="text-on-surface-variant text-xs">
							{policy.updatedAt
								? `Updated ${new Date(policy.updatedAt).toLocaleString()}${policy.updatedByUsername ? ` by ${policy.updatedByUsername}` : ""}`
								: "Default seeded n-1 policy"}
						</p>
					</div>
				</div>
				<div className="flex items-center gap-1.5">
					<Badge variant={webGate ? "default" : "secondary"} className="h-6 gap-1 rounded-md text-[11px]">
						<GlobeIcon className="size-3.5" />
						Web {webGate ? "Gated" : "Open"}
					</Badge>
					<Badge variant={cabGate ? "default" : "secondary"} className="h-6 gap-1 rounded-md text-[11px]">
						<DesktopIcon className="size-3.5" />
						Cab {cabGate ? "Gated" : "Open"}
					</Badge>
				</div>
			</div>

			<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
				<div className="space-y-1.5">
					<Label htmlFor={`internal-${policy.game}`} className="text-on-surface-variant text-xs font-medium">
						Public Max Internal Version (n-1 web cap)
					</Label>
					{versionOptions.length > 0 ? (
						<Select value={internalVer} onValueChange={setInternalVer} disabled={!canEdit}>
							<SelectTrigger id={`internal-${policy.game}`} className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{versionOptions.map(opt => (
									<SelectItem key={opt.id} value={String(opt.id)}>
										{opt.name} (v{opt.id})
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
						Public Max ROM Version (n-1 cabinet cap)
					</Label>
					<Input
						id={`rom-${policy.game}`}
						type="number"
						min={1}
						max={99999}
						value={romVer}
						disabled={!canEdit}
						onChange={e => setRomVer(e.target.value)}
						placeholder={gameMeta.romHint ?? "e.g. 259"}
						className="font-mono text-xs"
					/>
					{gameMeta.romHint && <p className="text-on-surface-variant text-[11px]">{gameMeta.romHint}</p>}
				</div>
			</div>

			<div className="flex flex-wrap items-center justify-between gap-4 pt-1">
				<div className="flex flex-wrap items-center gap-6">
					<label className="flex cursor-pointer items-center gap-2.5">
						<Switch checked={webGate} disabled={!canEdit} onCheckedChange={setWebGate} />
						<div>
							<div className="text-on-surface text-xs font-semibold">Enforce Web Gate</div>
							<div className="text-on-surface-variant text-[11px]">
								Require Preview role or grant above internal cap
							</div>
						</div>
					</label>
					<label className="flex cursor-pointer items-center gap-2.5">
						<Switch checked={cabGate} disabled={!canEdit} onCheckedChange={setCabGate} />
						<div>
							<div className="text-on-surface text-xs font-semibold">Enforce Cabinet Gate</div>
							<div className="text-on-surface-variant text-[11px]">
								Require Preview role or grant above ROM cap
							</div>
						</div>
					</label>
				</div>

				{canEdit && (
					<Button type="submit" size="sm" disabled={!isDirty || !isValid || updateMutation.isPending}>
						<FloppyDiskIcon className="size-4" />
						{updateMutation.isPending ? "Saving..." : "Save Policy"}
					</Button>
				)}
			</div>
		</form>
	)
}

const AdminPolicy = () => {
	const canEdit = useHasCapability("policy.manage")
	const { data: policies = [], isLoading, error } = useAdminVersionPolicies()

	return (
		<Container>
			<Header title="Version Policy" />
			<Body size="wide" className="gap-4">
				<div className="bg-surface-container-low rounded-[20px] px-4 py-3 text-xs">
					<p className="text-on-surface-variant">
						Controls the public n-1 baseline per title. Users with the{" "}
						<span className="text-on-surface font-semibold">Preview</span>,{" "}
						<span className="text-on-surface font-semibold">Admin</span>, or{" "}
						<span className="text-on-surface font-semibold">Owner</span> role (or an explicit per-user grant in{" "}
						<span className="text-on-surface font-semibold">Version Permissions</span>) can access newer n-0 versions
						above these caps.
					</p>
				</div>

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
								canEdit={canEdit}
							/>
						))}
					</div>
				)}
			</Body>
		</Container>
	)
}

export default AdminPolicy
