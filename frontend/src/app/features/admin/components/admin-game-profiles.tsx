import { useMemo, useState } from "react"

import { FloppyDiskIcon, GameControllerIcon, MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react"

import { useHasCapability } from "@/app/features/admin/hooks"
import {
	type AdminGameProfile,
	useAdminUserProfiles,
	useUpdateAdminUserProfile
} from "@/app/features/admin/hooks/use-admin-profiles"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { ScrollArea } from "@/app/shared/components/ui/scroll-area"
import { EmptyState } from "@/app/shared/pages/layout/layout"
import { ChunithmVersions } from "@/app/shared/utils/chunithm"
import { MaimaiDxVersions } from "@/app/shared/utils/maimai"
import { OngekiVersions } from "@/app/shared/utils/ongeki"

interface Props {
	userId: number
}

const GAMES = [
	{ key: "chunithm" as const, name: "Chunithm", color: "bg-amber-500", versions: ChunithmVersions },
	{ key: "ongeki" as const, name: "Ongeki", color: "bg-pink-500", versions: OngekiVersions },
	{ key: "maimaidx" as const, name: "maimai DX", color: "bg-blue-500", versions: MaimaiDxVersions }
]

function ProfileEditor({
	profile,
	versions,
	onSave,
	onCancel
}: {
	profile: AdminGameProfile
	versions: Record<number, string>
	onSave: (data: AdminGameProfile) => void
	onCancel: () => void
}) {
	const [formData, setFormData] = useState({ ...profile })
	const [searchQuery, setSearchQuery] = useState("")

	const handleChange = (key: string, val: string) => {
		const isNumber = typeof profile[key] === "number" || profile[key] === null
		setFormData(prev => ({
			...prev,
			[key]: isNumber ? (val === "" ? null : Number(val)) : val
		}))
	}

	const filteredFields = useMemo(() => {
		const entries = Object.entries(formData).filter(([key]) => key !== "id" && key !== "user" && key !== "version")
		if (!searchQuery.trim()) return entries
		const q = searchQuery.toLowerCase()
		return entries.filter(([key]) => key.toLowerCase().includes(q))
	}, [formData, searchQuery])

	const versionName = versions[Number(profile.version)] || `Version ${profile.version}`

	return (
		<div className="bg-surface-container space-y-4 rounded-[24px] p-4 sm:p-5">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<span className="font-display text-on-surface text-sm font-semibold">{versionName}</span>
				<div className="flex min-w-[200px] flex-1 items-center gap-2 sm:justify-end">
					<div className="relative flex-1 sm:max-w-xs">
						<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
						<Input
							placeholder="Filter fields..."
							className="h-9 rounded-full pl-9 text-xs"
							value={searchQuery}
							onChange={e => setSearchQuery(e.target.value)}
						/>
					</div>
					<Button size="sm" variant="tonal" onClick={onCancel}>
						<XIcon className="size-4" />
						Cancel
					</Button>
					<Button size="sm" onClick={() => onSave(formData)}>
						<FloppyDiskIcon className="size-4" />
						Save
					</Button>
				</div>
			</div>

			<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
				{filteredFields.map(([key, value]) => {
					const isNumber = typeof profile[key] === "number" || profile[key] === null
					return (
						<div key={key} className="space-y-1">
							<Label className="text-on-surface-variant block truncate font-mono text-[11px]" title={key}>
								{key}
							</Label>
							<Input
								type={isNumber ? "number" : "text"}
								value={(value as string | number) ?? ""}
								onChange={e => handleChange(key, e.target.value)}
								className="h-9 font-mono text-xs"
							/>
						</div>
					)
				})}
			</div>

			{filteredFields.length === 0 && (
				<p className="text-on-surface-variant py-4 text-center text-xs">No fields matching &ldquo;{searchQuery}&rdquo;</p>
			)}
		</div>
	)
}

export function AdminGameProfiles({ userId }: Props) {
	const canEditProfiles = useHasCapability("profiles.edit")
	const { data, isLoading } = useAdminUserProfiles(userId)
	const { mutate: updateProfile } = useUpdateAdminUserProfile()
	const [editingItem, setEditingItem] = useState<{ game: string; version: number } | null>(null)

	if (isLoading) {
		return (
			<div className="flex items-center justify-center py-12">
				<Spinner size={28} />
			</div>
		)
	}

	if (!data) return null

	const hasAnyProfile =
		(data.chunithm?.length || 0) > 0 || (data.ongeki?.length || 0) > 0 || (data.maimaidx?.length || 0) > 0

	if (!hasAnyProfile) {
		return (
			<EmptyState
				icon={<GameControllerIcon className="h-5 w-5" />}
				title="No game profiles found"
				description="This user has not created any arcade game profiles yet."
				className="py-10"
			/>
		)
	}

	return (
		<ScrollArea className="h-[58vh] pr-3">
			<div className="space-y-5">
				{GAMES.map(game => {
					const profiles = data[game.key as keyof typeof data] || []
					if (profiles.length === 0) return null

					return (
						<div key={game.key} className="space-y-2.5">
							<div className="flex items-center gap-2 px-1">
								<span className={`h-2.5 w-2.5 rounded-full ${game.color}`} aria-hidden="true" />
								<h3 className="font-display text-on-surface text-sm font-semibold">{game.name}</h3>
								<Badge variant="secondary" className="text-[11px] tabular-nums">
									{profiles.length}
								</Badge>
							</div>

							<div className="space-y-2">
								{profiles.map((profile: AdminGameProfile) => {
									const isEditing = editingItem?.game === game.key && editingItem?.version === profile.version

									if (isEditing) {
										return (
											<ProfileEditor
												key={profile.version}
												profile={profile}
												versions={game.versions}
												onCancel={() => setEditingItem(null)}
												onSave={newData => {
													updateProfile({
														userId,
														game: game.key,
														version: profile.version,
														data: newData
													})
													setEditingItem(null)
												}}
											/>
										)
									}

									const versionName = game.versions[Number(profile.version)] || `Version ${profile.version}`

									return (
										<div
											key={profile.version}
											className="bg-surface-container hover:bg-surface-container-highest m3-effects-fast flex items-center justify-between gap-3 rounded-[20px] px-4 py-3 transition-colors"
										>
											<div className="min-w-0 space-y-1">
												<div className="font-display text-on-surface truncate text-sm font-semibold">{versionName}</div>
												<div className="text-on-surface-variant flex flex-wrap gap-x-4 gap-y-0.5 text-xs tabular-nums">
													{profile.userName && (
														<span>
															Name: <span className="text-on-surface font-mono font-medium">{profile.userName}</span>
														</span>
													)}
													{profile.level !== undefined && (
														<span>
															Level: <span className="text-on-surface font-medium">{profile.level}</span>
														</span>
													)}
													{profile.playerRating !== undefined && (
														<span>
															Rating: <span className="text-on-surface font-medium">{profile.playerRating}</span>
														</span>
													)}
												</div>
											</div>
											{canEditProfiles && (
												<Button
													variant="tonal"
													size="sm"
													className="shrink-0"
													onClick={() => setEditingItem({ game: game.key, version: profile.version })}
												>
													Edit
												</Button>
											)}
										</div>
									)
								})}
							</div>
						</div>
					)
				})}
			</div>
		</ScrollArea>
	)
}
