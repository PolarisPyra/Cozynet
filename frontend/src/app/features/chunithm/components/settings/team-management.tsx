import { useState } from "react"

import { CaretDownIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useChunithmProfile, useCreateTeam, useTeams, useUpdateTeam } from "@/app/features/chunithm/hooks"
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
import { cn } from "@/app/shared/utils"

const TeamManagement = () => {
	const [isDropdownOpen, setIsDropdownOpen] = useState(false)
	const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null)
	const [newTeamName, setNewTeamName] = useState("")

	const { data: profile } = useChunithmProfile()
	const { data: teams } = useTeams()
	const { mutate: updateTeamMutation, isPending: isUpdatingTeam } = useUpdateTeam()
	const { mutate: createTeamMutation, isPending: isCreatingTeam } = useCreateTeam()

	const currentTeamId = profile?.teamId ?? null
	const activeTeamId = selectedTeamId ?? currentTeamId
	const activeTeam = teams?.find(team => team.id === activeTeamId)
	const activeTeamLabel = activeTeam?.teamName ?? "Select team"
	const activeItemValue = activeTeam ? `${activeTeam.teamName} ${activeTeam.id}`.trim() : undefined

	const handleTeamSelect = (teamId: number) => {
		setSelectedTeamId(teamId)
		setIsDropdownOpen(false)
	}

	const handleUpdateTeam = () => {
		if (selectedTeamId === null) {
			toast.error("Please select a team first")
			return
		}

		updateTeamMutation(selectedTeamId, {
			onSuccess: () => {
				setSelectedTeamId(null)
				toast.success("Team updated successfully!")
			},
			onError: () => toast.error("Failed to update team")
		})
	}

	const handleCreateTeam = (e: React.FormEvent) => {
		e.preventDefault()
		if (!newTeamName.trim()) {
			toast.error("Please enter a team name")
			return
		}

		createTeamMutation(newTeamName.trim(), {
			onSuccess: () => {
				toast.success("Team created successfully!")
				setNewTeamName("")
			},
			onError: () => toast.error("Failed to create team")
		})
	}

	return (
		<div className="space-y-3">
			<div className="space-y-1.5">
				<Label className="text-on-surface-variant text-xs font-semibold">Switch Team</Label>
				<div className="flex items-center gap-2">
					<Popover open={isDropdownOpen} onOpenChange={setIsDropdownOpen}>
						<PopoverTrigger asChild>
							<Button
								type="button"
								variant="tonal"
								role="combobox"
								aria-expanded={isDropdownOpen}
								className="bg-surface-container-high hover:bg-surface-container-highest text-on-surface h-9 min-w-0 flex-1 justify-between rounded-[12px] px-3 text-xs font-medium"
							>
								<span className="truncate">{activeTeamLabel}</span>
								<CaretDownIcon weight="bold" className="size-3.5 shrink-0 opacity-70" />
							</Button>
						</PopoverTrigger>

						<PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-1.5">
							<Command defaultValue={activeItemValue} className="bg-transparent">
								<CommandInput placeholder="Search teams..." />
								<CommandList>
									<CommandEmpty>No team found.</CommandEmpty>
									<CommandGroup>
										{teams?.map(team => {
											const isSelected = activeTeamId === team.id
											return (
												<CommandItem
													className={cn(
														"group/menu-item data-[selected=true]:bg-secondary-container data-[selected=true]:text-on-secondary-container cursor-pointer justify-between gap-2 rounded-full px-3 py-2 text-xs",
														isSelected && "font-semibold"
													)}
													key={team.id}
													value={`${team.teamName} ${team.id}`.trim()}
													onSelect={() => handleTeamSelect(team.id)}
												>
													<span className="flex-1 truncate">{team.teamName}</span>
													<MenuRadioIndicator selected={isSelected} />
												</CommandItem>
											)
										})}
									</CommandGroup>
								</CommandList>
							</Command>
						</PopoverContent>
					</Popover>

					<Button
						type="button"
						onClick={handleUpdateTeam}
						size="sm"
						disabled={isUpdatingTeam || selectedTeamId === null || selectedTeamId === currentTeamId}
						className="h-9 w-[74px] shrink-0 px-0"
					>
						{isUpdatingTeam ? "Saving..." : "Join"}
					</Button>
				</div>
			</div>

			<form onSubmit={handleCreateTeam} className="space-y-1.5">
				<Label htmlFor="new-team-name" className="text-on-surface-variant text-xs font-semibold">
					Create Team
				</Label>
				<div className="flex items-center gap-2">
					<Input
						id="new-team-name"
						type="text"
						value={newTeamName}
						onChange={e => setNewTeamName(e.target.value)}
						placeholder="New team name"
						className="h-9 rounded-[12px] px-3 text-xs"
					/>
					<Button
						type="submit"
						variant="tonal"
						size="sm"
						disabled={isCreatingTeam || !newTeamName.trim()}
						className="h-9 w-[74px] shrink-0 px-0"
					>
						{isCreatingTeam ? "Adding..." : "Create"}
					</Button>
				</div>
			</form>
		</div>
	)
}

export default TeamManagement
