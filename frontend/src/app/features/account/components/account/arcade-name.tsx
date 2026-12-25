import { useEffect, useMemo, useState } from "react"

import { CaretUpDownIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import Spinner from "@/app/shared/components/common/spinner"
import { Alert, AlertDescription, AlertTitle } from "@/app/shared/components/ui/alert"
import { Button } from "@/app/shared/components/ui/button"
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList
} from "@/app/shared/components/ui/command"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/shared/components/ui/popover"
import { MenuRadioIndicator } from "@/app/shared/components/ui/selection-radio"
import { useCurrentArcade, useUpdateArcadeName } from "@/app/shared/hooks/users"
import { cn } from "@/app/shared/utils"

type Arcade = {
	id: number
	name?: string
	serial: string
	arcade?: number
	nickname?: string
}

export function ArcadeName({ hideHeader = false }: { hideHeader?: boolean }) {
	const { data: currentArcade, isLoading } = useCurrentArcade()
	const { mutate: updateArcadeName, isPending } = useUpdateArcadeName()

	const [selectedArcadeIndex, setSelectedArcadeIndex] = useState<number | null>(null)
	const [openArcade, setOpenArcade] = useState(false)
	const [name, setName] = useState("")
	const [nickname, setNickname] = useState("")

	const selectedArcade = selectedArcadeIndex !== null ? (currentArcade?.[selectedArcadeIndex] as Arcade) : null
	const selectedArcadeValue = selectedArcade
		? `${selectedArcade.name} ${selectedArcade.serial} ${selectedArcade.nickname ?? ""}`.trim()
		: undefined

	useEffect(() => {
		setName("")
		setNickname("")
	}, [selectedArcadeIndex, isLoading])

	const canSubmit = useMemo(() => {
		const n = name.trim()
		const nn = nickname.trim()
		return !!selectedArcade && (n.length > 0 || nn.length > 0)
	}, [selectedArcade, name, nickname])

	const handleSubmit = () => {
		if (!selectedArcade) return

		const payload: { arcade: number; name?: string; nickname?: string } = {
			arcade: selectedArcade.id
		}

		const trimmedName = name.trim()
		const trimmedNickname = nickname.trim()

		if (trimmedName) payload.name = trimmedName
		if (trimmedNickname) payload.nickname = trimmedNickname

		if (!payload.name && !payload.nickname) return

		updateArcadeName(payload, {
			onSuccess: () => {
				toast.success("Arcade name updated successfully")
				setName("")
				setNickname("")
			},
			onError: err => {
				console.error(err)
				toast.error("Failed to update arcade name")
			}
		})
	}

	return (
		<div className="space-y-4">
			{!hideHeader && (
				<div className="space-y-1">
					<h2 className="font-display text-on-surface text-base font-bold">Arcade Name</h2>
					{isLoading ? (
						<div className="text-on-surface-variant flex items-center gap-2 text-sm">
							<Spinner size={16} />
							<span>Loading arcades...</span>
						</div>
					) : selectedArcade ? (
						<p className="text-on-surface-variant text-sm">
							Update name or nickname for <span className="text-on-surface font-semibold">{selectedArcade.name}</span>.
						</p>
					) : currentArcade && currentArcade.length > 0 ? (
						<p className="text-on-surface-variant text-sm">Select an arcade to update its name or nickname.</p>
					) : null}
				</div>
			)}

			{!isLoading && (!currentArcade || currentArcade.length === 0) ? (
				<Alert>
					<WarningCircleIcon className="size-[18px]" />
					<AlertTitle>No arcade assigned</AlertTitle>
					<AlertDescription>
						You currently have no arcade tied to your account. Contact{" "}
						<code className="bg-surface-container-lowest/80 text-on-surface rounded-full px-2 py-0.5 font-mono text-xs">
							@PolarisPyra
						</code>{" "}
						or{" "}
						<code className="bg-surface-container-lowest/80 text-on-surface rounded-full px-2 py-0.5 font-mono text-xs">
							@azui.573
						</code>{" "}
						to restore your arcade assignment.
					</AlertDescription>
				</Alert>
			) : (
				<div className="space-y-3.5">
					<div className="space-y-1.5">
						<Label className="text-on-surface-variant text-xs font-semibold">Arcade</Label>
						<Popover open={openArcade} onOpenChange={setOpenArcade}>
							<PopoverTrigger asChild>
								<Button
									variant="tonal"
									role="combobox"
									aria-expanded={openArcade}
									className="bg-surface-container-high hover:bg-surface-container-highest text-on-surface h-9 w-full justify-between rounded-[12px] px-4 text-xs font-normal"
								>
									<span className="truncate">{selectedArcade ? selectedArcade.name : "Choose an arcade"}</span>
									<CaretUpDownIcon weight="bold" className="text-on-surface-variant size-4 shrink-0" />
								</Button>
							</PopoverTrigger>
							<PopoverContent className="w-[var(--radix-popover-trigger-width)] p-1.5" align="start">
								<Command defaultValue={selectedArcadeValue} className="bg-transparent">
									<CommandInput placeholder="Search arcades..." />
									<CommandList>
										<CommandEmpty>No arcade found.</CommandEmpty>
										<CommandGroup>
											{currentArcade?.map((arcade, index) => {
												const isSelected = selectedArcadeIndex === index
												return (
													<CommandItem
														key={arcade.id}
														value={`${arcade.name} ${arcade.serial} ${arcade.nickname ?? ""}`.trim()}
														className={cn(
															"group/menu-item data-[selected=true]:bg-secondary-container data-[selected=true]:text-on-secondary-container cursor-pointer justify-between gap-2 rounded-full px-3 py-2",
															isSelected && "font-semibold"
														)}
														onSelect={() => {
															setSelectedArcadeIndex(index)
															setOpenArcade(false)
														}}
													>
														<span className="truncate font-medium">
															{arcade.name}{" "}
															<span className="text-on-surface-variant font-mono text-xs">{arcade.serial}</span>
														</span>
														<MenuRadioIndicator selected={isSelected} />
													</CommandItem>
												)
											})}
										</CommandGroup>
									</CommandList>
								</Command>
							</PopoverContent>
						</Popover>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="arcade-new-name" className="text-on-surface-variant text-xs font-semibold">
							New name
						</Label>
						<Input
							id="arcade-new-name"
							value={name}
							onChange={e => setName(e.target.value)}
							placeholder={selectedArcade?.name ?? "Enter new name"}
							maxLength={255}
							className="h-9 rounded-[12px] text-xs"
							disabled={!selectedArcade}
						/>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="arcade-new-nickname" className="text-on-surface-variant text-xs font-semibold">
							New nickname
						</Label>
						<Input
							id="arcade-new-nickname"
							value={nickname}
							onChange={e => setNickname(e.target.value)}
							placeholder={selectedArcade?.nickname ?? "Enter new nickname"}
							maxLength={255}
							className="h-9 rounded-[12px] text-xs"
							disabled={!selectedArcade}
						/>
					</div>

					<div className="flex justify-end pt-1">
						<Button size="sm" className="h-9 px-4" onClick={handleSubmit} disabled={!canSubmit || isPending}>
							{isPending && <Spinner size={16} color="currentColor" />}
							{isPending ? "Updating..." : "Update Name"}
						</Button>
					</div>
				</div>
			)}
		</div>
	)
}
