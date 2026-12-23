import { CheckIcon, StarIcon, XIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import type { BaseFilter, FilterValues } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"

interface MultiFilterProps {
	filters: BaseFilter[]
	filterValues: FilterValues
	onFilterChange: (identifier: string, value: string) => void
	onClearAll: () => void
}

export const MultiFilter = ({ filters, filterValues, onFilterChange, onClearAll }: MultiFilterProps) => {
	const activeFilterCount = filters.reduce((count, filter) => {
		const currentValue = filterValues[filter.identifier]
		const defaultValue = filter.options[0]?.value
		if (currentValue && currentValue !== defaultValue) {
			return count + 1
		}
		return count
	}, 0)

	return (
		<div className="flex flex-wrap items-center gap-2">
			{filters.map(filter => {
				const selectedValue = filterValues[filter.identifier] || "all"
				const defaultValue = filter.options[0]?.value ?? "all"
				const isActive = selectedValue !== defaultValue

				return (
					<Select
						key={filter.identifier}
						value={selectedValue}
						onValueChange={value => onFilterChange(filter.identifier, value)}
					>
						<SelectTrigger
							size="sm"
							className={cn(
								"m3-spring-fast h-9 w-auto min-w-[100px] px-3.5 text-xs font-semibold",
								isActive
									? "bg-secondary-container text-on-secondary-container hover:bg-secondary-container/85 rounded-full"
									: "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface rounded-full"
							)}
						>
							<SelectValue placeholder={filter.label}>
								{(() => {
									const selectedOption = filter.options.find(opt => opt.value === selectedValue)
									if (selectedOption?.value.startsWith("star")) {
										const starCount = parseInt(selectedOption.value.replace("star", ""), 10)
										return (
											<div className="flex items-center gap-1">
												{isActive && <CheckIcon weight="bold" className="size-3.5 shrink-0" />}
												<div className="flex items-center gap-0.5">
													{Array.from({ length: starCount }, (_, i) => (
														<StarIcon weight="fill" key={i} className="size-3.5" />
													))}
												</div>
											</div>
										)
									}
									return (
										<span className="inline-flex items-center gap-1.5">
											{isActive && <CheckIcon weight="bold" className="size-3.5 shrink-0" />}
											<span>{selectedOption?.label || filter.label}</span>
										</span>
									)
								})()}
							</SelectValue>
						</SelectTrigger>
						<SelectContent>
							{filter.options.map(option => {
								if (option.value.startsWith("star")) {
									const starCount = parseInt(option.value.replace("star", ""), 10)
									return (
										<SelectItem key={option.value} value={option.value}>
											<div className="flex items-center gap-1">
												{Array.from({ length: starCount }, (_, i) => (
													<StarIcon weight="fill" key={i} className="size-4" />
												))}
											</div>
										</SelectItem>
									)
								}
								return (
									<SelectItem key={option.value} value={option.value}>
										{option.label}
									</SelectItem>
								)
							})}
						</SelectContent>
					</Select>
				)
			})}
			{activeFilterCount > 0 && (
				<Button
					variant="ghost"
					size="sm"
					onClick={onClearAll}
					className="text-primary hover:bg-primary/10 h-9 gap-1.5 px-3 text-xs font-semibold"
				>
					<XIcon weight="bold" className="size-3.5" />
					Reset ({activeFilterCount})
				</Button>
			)}
		</div>
	)
}
