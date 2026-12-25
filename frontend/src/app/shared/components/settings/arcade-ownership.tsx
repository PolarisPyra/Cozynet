import { useState } from "react"

import { CaretUpDownIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/app/shared/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/shared/components/ui/popover"
import { MenuRadioIndicator } from "@/app/shared/components/ui/selection-radio"
import { useArcades, useUpdateArcadeOwnership, useUsers } from "@/app/shared/hooks/users/use-arcade"
import { cn } from "@/app/shared/utils"

const ArcadeOwnership = () => {
	const { data: arcades, isLoading: isLoadingArcades } = useArcades()
	const { data: users, isLoading: isLoadingUsers } = useUsers()

	const { mutate: updateArcade, isPending } = useUpdateArcadeOwnership()

	const [selectedArcade, setSelectedArcade] = useState<string>("")
	const [selectedUser, setSelectedUser] = useState<string>("")
	const [openArcade, setOpenArcade] = useState(false)
	const [openUser, setOpenUser] = useState(false)

	const handleSubmit = () => {
		if (selectedArcade && selectedUser) {
			updateArcade(
				{ arcade: parseInt(selectedArcade), user: parseInt(selectedUser) },
				{
					onSuccess: () => {
						toast.success("Arcade Ownership updated")
					},
					onError: error => {
						toast.error("Failed to update ownership")
						console.error("Error updating ownership:", error)
					}
				}
			)
		}
	}

	if (isLoadingArcades || isLoadingUsers) {
		return (
			<div>
				<Spinner size={24} />
			</div>
		)
	}

	const getArcadeItemValue = (arcade: NonNullable<typeof arcades>[number]) =>
		`${arcade.name ?? ""} ${arcade.serial ?? ""} ${arcade.arcade}`.trim()
	const getUserItemValue = (user: NonNullable<typeof users>[number]) =>
		`${user.username || `User #${user.id}`} ${user.access_code || ""} ${user.id}`.trim()

	const selectedArcadeObj = arcades?.find(a => `${a.arcade}` === selectedArcade)
	const selectedArcadeValue = selectedArcadeObj ? getArcadeItemValue(selectedArcadeObj) : undefined
	const selectedUserObj = users?.find(u => `${u.id}` === selectedUser)
	const selectedUserValue = selectedUserObj ? getUserItemValue(selectedUserObj) : undefined

	return (
		<div className="space-y-4">
			<div className="mb-4">
				<label className="text-primary block pb-2 text-sm font-medium">Select Arcade</label>
				<Popover open={openArcade} onOpenChange={setOpenArcade} modal={true}>
					<PopoverTrigger asChild>
						<Button
							variant="outline"
							role="combobox"
							aria-expanded={openArcade}
							className={`inline-flex w-80 items-center justify-between gap-2 hover:cursor-pointer`}
						>
							{selectedArcade
								? selectedArcadeObj?.name || `Arcade #${selectedArcade}`
								: "Select Arcade..."}
							<CaretUpDownIcon weight="bold" className="size-4 opacity-50" />
						</Button>
					</PopoverTrigger>
					<PopoverContent className="w-80 p-0">
						<Command defaultValue={selectedArcadeValue}>
							<CommandInput placeholder="Search arcades..." />
							<CommandList className="max-h-64 overflow-y-auto">
								<CommandEmpty>No arcade found.</CommandEmpty>
								<CommandGroup>
									{arcades?.map(arcade => {
										const isSelected = `${arcade.arcade}` === selectedArcade
										return (
											<CommandItem
												key={arcade.arcade}
												value={getArcadeItemValue(arcade)}
												className={cn(
													"group/menu-item w-full cursor-pointer justify-between gap-2",
													isSelected && "font-semibold"
												)}
												onSelect={() => {
													setSelectedArcade(`${arcade.arcade}`)
													setSelectedUser(arcade.user !== null && arcade.user !== undefined ? `${arcade.user}` : "")
													setOpenArcade(false)
												}}
											>
												<div className="min-w-0 flex-1 truncate">
													<span className="text-primary font-medium">
														{arcade.name} {arcade.serial}
													</span>
												</div>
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

			<div className="mb-4">
				<label className="text-primary block pb-2 text-sm font-medium">Select User</label>
				<Popover open={openUser} onOpenChange={setOpenUser} modal={true}>
					<PopoverTrigger asChild>
						<Button
							variant="outline"
							role="combobox"
							aria-expanded={openUser}
							className={`inline-flex w-80 items-center justify-between gap-2 hover:cursor-pointer`}
						>
							{selectedUser
								? selectedUserObj?.username || `User #${selectedUser}`
								: "Select User..."}
							<CaretUpDownIcon weight="bold" className="size-4 opacity-50" />
						</Button>
					</PopoverTrigger>
					<PopoverContent className="w-80 p-0">
						<Command defaultValue={selectedUserValue}>
							<CommandInput placeholder="Search users..." />
							<CommandList className="max-h-64 overflow-y-auto">
								<CommandEmpty>No user found.</CommandEmpty>
								<CommandGroup>
									{users?.map(user => {
										const isSelected = `${user.id}` === selectedUser
										return (
											<CommandItem
												key={user.id}
												value={getUserItemValue(user)}
												className={cn(
													"group/menu-item w-full cursor-pointer justify-between gap-2",
													isSelected && "font-semibold"
												)}
												onSelect={() => {
													setSelectedUser(`${user.id}`)
													setOpenUser(false)
												}}
											>
												<div className="min-w-0 flex-1 truncate">
													<span className="text-primary font-medium">
														{`${user.username || `User #${user.id}`}${user.access_code ? ` (${user.access_code})` : ""}`}{" "}
													</span>
												</div>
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

			<Button
				onClick={handleSubmit}
				variant="outline"
				size="sm"
				disabled={isPending || !selectedArcade || !selectedUser}
				className="w-full"
				aria-busy={isPending}
			>
				{isPending ? (
					<>
						<Spinner size={16} className="mr-2" />
						<span>Updating...</span>
					</>
				) : (
					<span>Update</span>
				)}
			</Button>
		</div>
	)
}

export default ArcadeOwnership
