import { useMemo, useState } from "react"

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
import { Label } from "@/app/shared/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/shared/components/ui/popover"
import { MenuRadioIndicator } from "@/app/shared/components/ui/selection-radio"
import { useCurrentArcade, useUpdateArcadeLocation } from "@/app/shared/hooks/users"
import { cn } from "@/app/shared/utils"
import localeData from "@/app/shared/utils/locale.json"

type State = {
	state: string
	regionId: number
}

type Country = string

const getUniqueCountries = (): Country[] => {
	const uniqueCountries = new Set<string>()
	for (const region of localeData.region0) {
		const country = region[0] as string
		if (country) uniqueCountries.add(country)
	}
	return Array.from(uniqueCountries).sort()
}

const getStatesForCountry = (country: string | null): State[] => {
	if (!country) return []
	const result: State[] = []
	for (const region of localeData.region0) {
		const regionCountry = region[0] as string
		if (regionCountry === country) {
			result.push({ state: region[2] as string, regionId: region[1] as number })
		}
	}
	return result.sort((a, b) => a.state.localeCompare(b.state))
}

export function ArcadeLocation({ hideHeader = false }: { hideHeader?: boolean }) {
	const { data: currentArcade, isLoading } = useCurrentArcade()
	const { mutate: updateArcadeLocation, isPending } = useUpdateArcadeLocation()

	const [selectedArcadeIndex, setSelectedArcadeIndex] = useState<number | null>(null)
	const [openArcade, setOpenArcade] = useState(false)
	const [openCountry, setOpenCountry] = useState(false)
	const [openState, setOpenState] = useState(false)
	const [selectedCountry, setSelectedCountry] = useState<string>("")
	const [selectedState, setSelectedState] = useState<string>("")

	const countries = useMemo(() => getUniqueCountries(), [])
	const states = useMemo(() => getStatesForCountry(selectedCountry || null), [selectedCountry])

	const selectedArcade = selectedArcadeIndex !== null ? currentArcade?.[selectedArcadeIndex] : null
	const selectedArcadeValue = selectedArcade ? `${selectedArcade.name} ${selectedArcade.serial}`.trim() : undefined

	const handleSelectArcade = (index: number) => {
		setSelectedArcadeIndex(index)
		setOpenArcade(false)
		const arcade = currentArcade?.[index]
		const nextCountry = arcade?.country && countries.includes(arcade.country) ? arcade.country : ""
		const nextStates = getStatesForCountry(nextCountry || null)
		const nextState = arcade?.state && nextStates.some(s => s.state === arcade.state) ? arcade.state : ""
		setSelectedCountry(nextCountry)
		setSelectedState(nextState)
	}

	const handleSubmit = () => {
		if (!selectedCountry || !selectedState || !selectedArcade) return

		const selectedStateObj = states.find(state => state.state === selectedState)
		if (!selectedStateObj) return

		updateArcadeLocation(
			{
				arcade: selectedArcade.id,
				country: selectedCountry,
				state: selectedStateObj.state,
				regionId: selectedStateObj.regionId
			},
			{
				onSuccess: () => toast.success("Arcade location updated successfully"),
				onError: error => {
					console.error("Failed to update arcade location:", error)
					toast.error("Failed to update arcade location")
				}
			}
		)
	}

	const isFormValid =
		selectedArcade &&
		selectedCountry &&
		selectedState &&
		!isPending &&
		!isLoading &&
		currentArcade &&
		currentArcade.length > 0

	return (
		<div className="space-y-4">
			{!hideHeader && (
				<div className="space-y-1">
					<h2 className="font-display text-on-surface text-base font-bold">Arcade Location</h2>
					{isLoading ? (
						<div className="text-on-surface-variant flex items-center gap-2 text-sm">
							<Spinner size={16} />
							<span>Loading arcades...</span>
						</div>
					) : selectedArcade ? (
						<p className="text-on-surface-variant text-sm">
							Configure location for <span className="text-on-surface font-semibold">{selectedArcade.name}</span>.
						</p>
					) : currentArcade && currentArcade.length > 0 ? (
						<p className="text-on-surface-variant text-sm">Select an arcade to configure its location.</p>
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
														value={`${arcade.name} ${arcade.serial}`.trim()}
														className={cn(
															"group/menu-item data-[selected=true]:bg-secondary-container data-[selected=true]:text-on-secondary-container cursor-pointer justify-between gap-2 rounded-full px-3 py-2",
															isSelected && "font-semibold"
														)}
														onSelect={() => handleSelectArcade(index)}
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
						<Label className="text-on-surface-variant text-xs font-semibold">Country</Label>
						<Popover open={openCountry} onOpenChange={setOpenCountry}>
							<PopoverTrigger asChild>
								<Button
									variant="tonal"
									role="combobox"
									aria-expanded={openCountry}
									disabled={!selectedArcade}
									className="bg-surface-container-high hover:bg-surface-container-highest text-on-surface h-9 w-full justify-between rounded-[12px] px-4 text-xs font-normal"
								>
									<span className="truncate">{selectedCountry || "Select country"}</span>
									<CaretUpDownIcon weight="bold" className="text-on-surface-variant size-4 shrink-0" />
								</Button>
							</PopoverTrigger>
							<PopoverContent className="w-[var(--radix-popover-trigger-width)] p-1.5" align="start">
								<Command defaultValue={selectedCountry || undefined} className="bg-transparent">
									<CommandInput placeholder="Search countries..." />
									<CommandList>
										<CommandEmpty>No country found.</CommandEmpty>
										<CommandGroup>
											{countries.map(country => {
												const isSelected = selectedCountry === country
												return (
													<CommandItem
														key={country}
														value={country}
														onSelect={(val: string) => {
															setSelectedCountry(val)
															setSelectedState("")
															setOpenCountry(false)
														}}
														className={cn(
															"group/menu-item data-[selected=true]:bg-secondary-container data-[selected=true]:text-on-secondary-container cursor-pointer justify-between gap-2 rounded-full px-3 py-2",
															isSelected && "font-semibold"
														)}
													>
														<span className="truncate">{country}</span>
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
						<Label className="text-on-surface-variant text-xs font-semibold">State / Region</Label>
						<Popover open={openState} onOpenChange={setOpenState}>
							<PopoverTrigger asChild>
								<Button
									variant="tonal"
									role="combobox"
									aria-expanded={openState}
									disabled={!selectedCountry}
									className="bg-surface-container-high hover:bg-surface-container-highest text-on-surface h-9 w-full justify-between rounded-[12px] px-4 text-xs font-normal"
								>
									<span className="truncate">{selectedState || "Select state or region"}</span>
									<CaretUpDownIcon weight="bold" className="text-on-surface-variant size-4 shrink-0" />
								</Button>
							</PopoverTrigger>
							<PopoverContent className="w-[var(--radix-popover-trigger-width)] p-1.5" align="start">
								<Command defaultValue={selectedState || undefined} className="bg-transparent">
									<CommandInput placeholder="Search states..." />
									<CommandList>
										<CommandEmpty>No state found.</CommandEmpty>
										<CommandGroup>
											{states.map(state => {
												const isSelected = selectedState === state.state
												return (
													<CommandItem
														key={state.regionId}
														value={state.state}
														className={cn(
															"group/menu-item data-[selected=true]:bg-secondary-container data-[selected=true]:text-on-secondary-container cursor-pointer justify-between gap-2 rounded-full px-3 py-2",
															isSelected && "font-semibold"
														)}
														onSelect={(val: string) => {
															setSelectedState(val)
															setOpenState(false)
														}}
													>
														<span className="truncate">{state.state}</span>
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

					<div className="flex justify-end pt-1">
						<Button size="sm" className="h-9 px-4" onClick={handleSubmit} disabled={!isFormValid || isPending}>
							{isPending && <Spinner size={16} color="currentColor" />}
							{isPending ? "Updating..." : "Update Location"}
						</Button>
					</div>
				</div>
			)}
		</div>
	)
}
