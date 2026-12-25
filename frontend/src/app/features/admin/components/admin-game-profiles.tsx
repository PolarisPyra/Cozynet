import { useMemo, useState } from "react"

import { FloppyDiskIcon, GameControllerIcon, MagnifyingGlassIcon, SlidersHorizontalIcon, XIcon } from "@phosphor-icons/react"

import {
	type AdminUserOptions,
	useAdminUserOptions,
	useHasCapability,
	useUpdateAdminUserOptions
} from "@/app/features/admin/hooks"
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
import { Switch } from "@/app/shared/components/ui/switch"
import { EmptyState } from "@/app/shared/pages/layout/layout"
import { ChunithmVersions } from "@/app/shared/utils/chunithm"
import { MaimaiDxVersions } from "@/app/shared/utils/maimai"
import { OngekiVersions } from "@/app/shared/utils/ongeki"
import { PERMISSION_GAMES, type PermissionGameKey } from "@/app/shared/utils/permissions"

interface Props {
	userId: number
	selectedGame?: PermissionGameKey | null
	onSelectGame?: (game: PermissionGameKey | null) => void
}

const GAMES = [
	{ key: "chunithm" as const, name: PERMISSION_GAMES.chunithm.label, color: "bg-amber-500", versions: ChunithmVersions },
	{ key: "ongeki" as const, name: PERMISSION_GAMES.ongeki.label, color: "bg-pink-500", versions: OngekiVersions },
	{ key: "maimaidx" as const, name: PERMISSION_GAMES.maimaidx.label, color: "bg-blue-500", versions: MaimaiDxVersions }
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
		<div className="bg-surface-container space-y-4 rounded-[20px] p-4">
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
				<p className="text-on-surface-variant py-4 text-center text-xs">
					No fields matching &ldquo;{searchQuery}&rdquo;
				</p>
			)}
		</div>
	)
}

function UserOptionsEditor({
	userId,
	canEdit,
	selectedGame
}: {
	userId: number
	canEdit: boolean
	selectedGame?: PermissionGameKey | null
}) {
	const { data: options, isLoading } = useAdminUserOptions(userId)

	if (selectedGame && selectedGame !== "chunithm" && selectedGame !== "popn") {
		return null
	}

	if (isLoading || !options) {
		return (
			<div className="bg-surface-container flex h-24 items-center justify-center rounded-[20px]">
				<Spinner size={20} />
			</div>
		)
	}

	const formKey = [
		userId,
		options.hideAimeCard,
		options.chunithm.unlockAllSongs,
		options.chunithm.maxTickets,
		options.popn.musicPhase,
		options.popn.extraStagePhase,
		options.popn.tataitePonponPhase,
		options.popn.forceUnlockSongs,
		options.popn.forceUnlockDeco,
		options.popn.enableTimePlayMode,
		options.popn.enableLicenses
	].join(":")

	return <UserOptionsForm key={formKey} userId={userId} options={options} canEdit={canEdit} selectedGame={selectedGame} />
}

function UserOptionsForm({
	userId,
	options,
	canEdit,
	selectedGame
}: {
	userId: number
	options: AdminUserOptions
	canEdit: boolean
	selectedGame?: PermissionGameKey | null
}) {
	const updateOptions = useUpdateAdminUserOptions()

	const [hideAimeCard, setHideAimeCard] = useState(options.hideAimeCard)
	const [chuniUnlockAll, setChuniUnlockAll] = useState(options.chunithm.unlockAllSongs)
	const [chuniMaxTickets, setChuniMaxTickets] = useState(options.chunithm.maxTickets)
	const [popnMusicPhase, setPopnMusicPhase] = useState(String(options.popn.musicPhase))
	const [popnExtraPhase, setPopnExtraPhase] = useState(String(options.popn.extraStagePhase))
	const [popnTataitePhase, setPopnTataitePhase] = useState(String(options.popn.tataitePonponPhase))
	const [popnUnlockSongs, setPopnUnlockSongs] = useState(options.popn.forceUnlockSongs)
	const [popnUnlockDeco, setPopnUnlockDeco] = useState(options.popn.forceUnlockDeco)
	const [popnTimePlay, setPopnTimePlay] = useState(options.popn.enableTimePlayMode)
	const [popnLicenses, setPopnLicenses] = useState(options.popn.enableLicenses)

	const handleSave = (e: React.FormEvent) => {
		e.preventDefault()
		const mPhase = Number(popnMusicPhase)
		const ePhase = Number(popnExtraPhase)
		const tPhase = Number(popnTataitePhase)
		if (!Number.isInteger(mPhase) || !Number.isInteger(ePhase) || !Number.isInteger(tPhase)) return
		updateOptions.mutate({
			userId,
			data: {
				hideAimeCard,
				chunithm: {
					unlockAllSongs: chuniUnlockAll,
					maxTickets: chuniMaxTickets
				},
				popn: {
					musicPhase: Math.min(30, Math.max(0, mPhase)),
					extraStagePhase: Math.min(30, Math.max(0, ePhase)),
					tataitePonponPhase: Math.min(30, Math.max(0, tPhase)),
					forceUnlockSongs: popnUnlockSongs,
					forceUnlockDeco: popnUnlockDeco,
					enableTimePlayMode: popnTimePlay,
					enableLicenses: popnLicenses
				}
			}
		})
	}

	const showChunithmOptions = !selectedGame || selectedGame === "chunithm"
	const showPopnOptions = !selectedGame || selectedGame === "popn"

	return (
		<form onSubmit={handleSave} className="bg-surface-container space-y-4 rounded-[20px] p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<SlidersHorizontalIcon className="text-primary size-4 shrink-0" />
					<h3 className="font-display text-on-surface text-sm font-semibold">
						{selectedGame ? `${PERMISSION_GAMES[selectedGame].label} Options` : "User & Gameplay Options"}
					</h3>
				</div>
				{canEdit && (
					<Button type="submit" size="sm" disabled={updateOptions.isPending}>
						<FloppyDiskIcon className="size-4" />
						{updateOptions.isPending ? "Saving..." : "Save Options"}
					</Button>
				)}
			</div>

			<div className={`grid grid-cols-1 gap-3 ${showChunithmOptions && showPopnOptions ? "sm:grid-cols-2" : ""}`}>
				{showChunithmOptions && (
					<div className="bg-surface-container-low space-y-2.5 rounded-[14px] p-3">
						<div className="text-on-surface text-xs font-semibold">General &amp; CHUNITHM</div>
						<label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
							<span className="text-on-surface-variant">Hide Aime card in web UI</span>
							<Switch checked={hideAimeCard} disabled={!canEdit} onCheckedChange={setHideAimeCard} />
						</label>
						<label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
							<span className="text-on-surface-variant">CHUNITHM: Unlock all songs</span>
							<Switch checked={chuniUnlockAll} disabled={!canEdit} onCheckedChange={setChuniUnlockAll} />
						</label>
						<label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
							<span className="text-on-surface-variant">CHUNITHM: Max tickets</span>
							<Switch checked={chuniMaxTickets} disabled={!canEdit} onCheckedChange={setChuniMaxTickets} />
						</label>
					</div>
				)}

				{showPopnOptions && (
					<div className="bg-surface-container-low space-y-2.5 rounded-[14px] p-3">
						<div className="text-on-surface text-xs font-semibold">pop&apos;n music</div>
						<div className="grid grid-cols-3 gap-2">
							<div className="space-y-1">
								<Label className="text-on-surface-variant text-[10px]">Music Phase</Label>
								<Input
									type="number"
									min={0}
									max={30}
									disabled={!canEdit}
									value={popnMusicPhase}
									onChange={e => setPopnMusicPhase(e.target.value)}
									className="h-8 font-mono text-xs"
								/>
							</div>
							<div className="space-y-1">
								<Label className="text-on-surface-variant text-[10px]">Extra Phase</Label>
								<Input
									type="number"
									min={0}
									max={30}
									disabled={!canEdit}
									value={popnExtraPhase}
									onChange={e => setPopnExtraPhase(e.target.value)}
									className="h-8 font-mono text-xs"
								/>
							</div>
							<div className="space-y-1">
								<Label className="text-on-surface-variant text-[10px]">Ponpon Phase</Label>
								<Input
									type="number"
									min={0}
									max={30}
									disabled={!canEdit}
									value={popnTataitePhase}
									onChange={e => setPopnTataitePhase(e.target.value)}
									className="h-8 font-mono text-xs"
								/>
							</div>
						</div>
						<div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-1">
							<label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
								<span className="text-on-surface-variant">Unlock songs</span>
								<Switch checked={popnUnlockSongs} disabled={!canEdit} onCheckedChange={setPopnUnlockSongs} />
							</label>
							<label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
								<span className="text-on-surface-variant">Unlock deco</span>
								<Switch checked={popnUnlockDeco} disabled={!canEdit} onCheckedChange={setPopnUnlockDeco} />
							</label>
							<label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
								<span className="text-on-surface-variant">Time play</span>
								<Switch checked={popnTimePlay} disabled={!canEdit} onCheckedChange={setPopnTimePlay} />
							</label>
							<label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
								<span className="text-on-surface-variant">Licenses</span>
								<Switch checked={popnLicenses} disabled={!canEdit} onCheckedChange={setPopnLicenses} />
							</label>
						</div>
					</div>
				)}
			</div>
		</form>
	)
}

export function AdminGameProfiles({ userId, selectedGame = null, onSelectGame }: Props) {
	const canEditProfiles = useHasCapability("profiles.edit")
	const { data, isLoading } = useAdminUserProfiles(userId)
	const { mutate: updateProfile } = useUpdateAdminUserProfile()
	const [editingItem, setEditingItem] = useState<{ game: string; version: number } | null>(null)

	const visibleGames = useMemo(
		() => (selectedGame ? GAMES.filter(game => game.key === selectedGame) : GAMES),
		[selectedGame]
	)

	const hasAnyProfile = visibleGames.some(game => (data?.[game.key]?.length || 0) > 0)
	const showProfilesSection = !selectedGame || selectedGame !== "popn"

	return (
		<div className="space-y-5">
			{selectedGame && onSelectGame && (
				<div className="bg-surface-container flex items-center justify-between gap-3 rounded-[16px] px-4 py-2.5">
					<div className="text-on-surface text-xs font-medium">
						Filtered to <span className="font-semibold">{PERMISSION_GAMES[selectedGame].label}</span>
					</div>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="h-7 gap-1 px-2.5 text-xs leading-none"
						onClick={() => onSelectGame(null)}
					>
						<XIcon className="size-3.5 shrink-0" />
						Show all games
					</Button>
				</div>
			)}

			<UserOptionsEditor userId={userId} canEdit={canEditProfiles} selectedGame={selectedGame} />

			{showProfilesSection && (
				isLoading ? (
					<div className="flex items-center justify-center py-10">
						<Spinner size={24} />
					</div>
				) : selectedGame && visibleGames.length === 0 ? (
					<EmptyState
						icon={<GameControllerIcon className="h-5 w-5" />}
						title={`No ${PERMISSION_GAMES[selectedGame].label} profile editor`}
						description={`Direct profile editing for ${PERMISSION_GAMES[selectedGame].label} is not available here yet.`}
						className="py-8"
					/>
				) : !data || !hasAnyProfile ? (
					<EmptyState
						icon={<GameControllerIcon className="h-5 w-5" />}
						title={selectedGame ? `No ${PERMISSION_GAMES[selectedGame].label} profiles found` : "No game profiles found"}
						description={
							selectedGame
								? `This user does not have any ${PERMISSION_GAMES[selectedGame].label} profiles yet.`
								: "This user has not created any CHUNITHM, O.N.G.E.K.I., or maimai DX profiles yet."
						}
						className="py-8"
					/>
				) : (
					<div className="space-y-5">
						{visibleGames.map(game => {
							const profiles = data[game.key] || []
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
													className="bg-surface-container hover:bg-surface-container-highest m3-effects-fast flex items-center justify-between gap-3 rounded-[16px] px-4 py-3 transition-colors"
												>
													<div className="min-w-0 space-y-1">
														<div className="font-display text-on-surface truncate text-sm font-semibold">
															{versionName}
														</div>
														<div className="text-on-surface-variant flex flex-wrap gap-x-4 gap-y-0.5 text-xs tabular-nums">
															{profile.userName && (
																<span>
																	Name:{" "}
																	<span className="text-on-surface font-mono font-medium">{profile.userName}</span>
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
				)
			)}
		</div>
	)
}
