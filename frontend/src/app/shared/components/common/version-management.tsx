import { useState } from "react"

import { CaretDownIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { Button } from "@/app/shared/components/ui/button"
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList
} from "@/app/shared/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/shared/components/ui/popover"
import { MenuRadioIndicator } from "@/app/shared/components/ui/selection-radio"
import { cn } from "@/app/shared/utils"

interface VersionManagementProps {
	title: string
	currentVersion: number | undefined
	availableVersions: number[] | undefined
	isUpdating: boolean
	onUpdateVersion: (version: number) => void
	versions: Record<number, string>
	buttonLabel?: string
	updatingLabel?: string
	embedded?: boolean
}

export function VersionManagement({
	title,
	currentVersion,
	availableVersions,
	isUpdating,
	onUpdateVersion,
	versions,
	buttonLabel = "Apply",
	updatingLabel = "Saving...",
	embedded = false
}: VersionManagementProps) {
	const [selectedVersion, setSelectedVersion] = useState<number | null>(null)
	const [openDropdown, setOpenDropdown] = useState(false)

	const normalizedCurrentVersion =
		currentVersion !== undefined && Number.isFinite(Number(currentVersion)) ? Number(currentVersion) : undefined

	const getGameTitle = (version: number | undefined): string => {
		if (version === undefined) return "Select a version"
		return versions[version] || `Version ${version}`
	}

	const getItemValue = (version: number) => `${getGameTitle(version)} ${version}`.trim()

	const activeVersion = selectedVersion ?? normalizedCurrentVersion
	const activeItemValue = activeVersion !== undefined ? getItemValue(activeVersion) : undefined

	const handleUpdate = () => {
		if (selectedVersion === null) {
			toast.error("Please select a version first")
			return
		}

		onUpdateVersion(selectedVersion)
	}

	const content = (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between gap-2">
				<span className="text-on-surface-variant text-xs font-semibold">{title}</span>
				{normalizedCurrentVersion !== undefined && (
					<span className="text-on-surface-variant/80 font-mono text-[11px]">v{normalizedCurrentVersion}</span>
				)}
			</div>

			<div className="flex items-center gap-2">
				<Popover open={openDropdown} onOpenChange={setOpenDropdown}>
					<PopoverTrigger asChild>
						<Button
							type="button"
							variant="outline"
							role="combobox"
							aria-expanded={openDropdown}
							className="bg-surface-container-high hover:bg-surface-container-highest text-on-surface h-9 min-w-0 flex-1 justify-between rounded-[12px] px-3 text-xs font-medium"
						>
							<span className="truncate">{getGameTitle(activeVersion)}</span>
							<CaretDownIcon weight="bold" className="size-3.5 shrink-0 opacity-70" />
						</Button>
					</PopoverTrigger>
					<PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] overflow-hidden p-1.5">
						<Command defaultValue={activeItemValue} className="bg-transparent">
							<CommandInput placeholder="Search versions..." />
							<CommandList>
								<CommandEmpty>No version found.</CommandEmpty>
								<CommandGroup>
									{availableVersions?.map(rawVersion => {
										const version = Number(rawVersion)
										const label = getGameTitle(version)
										const isSelected = activeVersion === version
										return (
											<CommandItem
												className={cn(
													"group/menu-item data-[selected=true]:bg-secondary-container data-[selected=true]:text-on-secondary-container cursor-pointer justify-between gap-2 rounded-full px-3 py-2 text-xs",
													isSelected && "font-semibold"
												)}
												key={version}
												value={getItemValue(version)}
												onSelect={() => {
													setSelectedVersion(version)
													setOpenDropdown(false)
												}}
											>
												<span className="flex-1 truncate">{label}</span>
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
					size="sm"
					onClick={handleUpdate}
					disabled={isUpdating || selectedVersion === null || selectedVersion === normalizedCurrentVersion}
					className="h-9 w-[74px] shrink-0 px-0"
				>
					{isUpdating ? updatingLabel : buttonLabel}
				</Button>
			</div>
		</div>
	)

	if (embedded) {
		return content
	}

	return <div className={cn("bg-surface-container-low rounded-[24px] p-5")}>{content}</div>
}
