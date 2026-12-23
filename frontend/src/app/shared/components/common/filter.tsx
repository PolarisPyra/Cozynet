import React, { useState } from "react"

import { CaretDownIcon, CheckIcon, FunnelIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger
} from "@/app/shared/components/ui/dropdown-menu"
import { MenuRadioIndicator } from "@/app/shared/components/ui/selection-radio"
import { cn } from "@/app/shared/utils"

export interface FilterOption {
	value: string
	label: string
}

interface FilterProps {
	filters: FilterOption[]
	selectedFilter?: string
	onFilterChange: (value: string) => void
	className?: string
	placeholder?: string
	showIcon?: boolean
	size?: "sm" | "lg"
	variant?: "default" | "outline" | "secondary"
	label?: string
}

export const Filter: React.FC<FilterProps> = ({
	filters,
	selectedFilter,
	onFilterChange,
	className,
	placeholder = "All",
	showIcon = true,
	size = "sm",
	variant = "outline",
	label
}) => {
	const [isOpen, setIsOpen] = useState(false)

	if (filters.length === 0) return null

	const selectedFilterLabel = filters.find(f => f.value === selectedFilter)?.label || placeholder
	const isActive = Boolean(selectedFilter && selectedFilter !== "all")

	const handleFilterChange = (value: string) => {
		onFilterChange(value)
		setIsOpen(false)
	}

	const filterButton = (
		<Button
			variant={isActive ? "tonal" : variant}
			size={size}
			className={cn(
				"h-9 gap-1.5 rounded-full text-xs font-semibold",
				!isActive && "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface",
				className
			)}
		>
			{isActive ? <CheckIcon weight="bold" className="size-3.5" /> : showIcon && <FunnelIcon className="size-4 opacity-75" />}
			<span className="hidden sm:inline">{selectedFilterLabel}</span>
			<CaretDownIcon weight="bold" className="size-3.5 opacity-75" />
		</Button>
	)

	const dropdown = (
		<DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
			<DropdownMenuTrigger asChild>{filterButton}</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-52">
				{filters.map(filter => {
					const isSelected = selectedFilter === filter.value
					return (
						<DropdownMenuItem
							key={filter.value}
							onClick={() => handleFilterChange(filter.value)}
							className={cn("group/menu-item flex cursor-pointer items-center justify-between gap-2", isSelected && "font-semibold")}
						>
							<span>{filter.label}</span>
							<MenuRadioIndicator selected={isSelected} />
						</DropdownMenuItem>
					)
				})}
			</DropdownMenuContent>
		</DropdownMenu>
	)

	if (label) {
		return (
			<div className={cn("flex items-center gap-2", className)}>
				<span className="text-on-surface-variant text-xs font-semibold">{label}</span>
				{dropdown}
			</div>
		)
	}

	return dropdown
}
