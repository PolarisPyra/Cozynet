import { CheckIcon, StarIcon, XIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import type { BaseFilter, FilterValues } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"

type InlineFiltersProps = {
	filters: BaseFilter[]
	filterValues: FilterValues
	onFilterChange: (identifier: string, value: string) => void
	onClearAll?: () => void
	labelOverrides?: Record<string, string>
	isVertical?: boolean
}

const DEFAULT_LABEL_OVERRIDES = {}

export function InlineFilters({
	filters,
	filterValues,
	onFilterChange,
	onClearAll,
	labelOverrides = DEFAULT_LABEL_OVERRIDES,
	isVertical = false
}: InlineFiltersProps) {
	const activeFilterCount = filters.reduce((count, filter) => {
		const currentValue = filterValues[filter.identifier]
		const defaultValue = filter.options[0]?.value
		return currentValue && currentValue !== defaultValue ? count + 1 : count
	}, 0)

	return (
		<div className={cn("flex flex-wrap items-center gap-2", isVertical && "flex-col items-stretch")}>
			{filters.map(filter => {
				const selectedValue = filterValues[filter.identifier] || "all"
				const selectedOption = filter.options.find(option => option.value === selectedValue)
				const displayLabel = labelOverrides[filter.identifier] || filter.label
				const defaultValue = filter.options[0]?.value ?? "all"
				const isDefaultSelection = selectedValue === defaultValue

				return (
					<div key={filter.identifier} className={cn("flex items-center gap-1.5", isVertical && "flex-col items-start")}>
						{isVertical && (
							<span className="text-on-surface-variant text-xs font-semibold">{filter.label}</span>
						)}
						<Select value={selectedValue} onValueChange={value => onFilterChange(filter.identifier, value)}>
							<SelectTrigger
								size="sm"
								className={cn(
									"m3-spring-fast h-9 w-auto min-w-[108px] px-3.5 text-xs font-semibold",
									isVertical && "w-full",
									!isDefaultSelection
										? "bg-secondary-container text-on-secondary-container hover:bg-secondary-container/85 rounded-full"
										: "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface rounded-full"
								)}
							>
								<SelectValue placeholder={displayLabel}>
									{isDefaultSelection ? (
										displayLabel
									) : selectedOption?.value.startsWith("star") ? (
										<div className="flex items-center gap-1">
											<CheckIcon weight="bold" className="size-3.5 shrink-0" />
											<div className="flex items-center gap-0.5">
												{Array.from({ length: parseInt(selectedOption.value.replace("star", ""), 10) }, (_, i) => (
													<StarIcon weight="fill" key={i} className="size-3.5" />
												))}
											</div>
										</div>
									) : (
										<span className="inline-flex items-center gap-1.5">
											<CheckIcon weight="bold" className="size-3.5 shrink-0" />
											<span>
												<span className="mr-1 font-normal opacity-75">{displayLabel}:</span>
												{selectedOption?.label || displayLabel}
											</span>
										</span>
									)}
								</SelectValue>
							</SelectTrigger>
							<SelectContent>
								{filter.options.map(option => {
									if (option.value.startsWith("star")) {
										return (
											<SelectItem key={option.value} value={option.value}>
												<div className="flex items-center gap-1">
													{Array.from({ length: parseInt(option.value.replace("star", ""), 10) }, (_, i) => (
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
					</div>
				)
			})}
			{onClearAll && activeFilterCount > 0 && (
				<Button
					variant="ghost"
					size="sm"
					onClick={onClearAll}
					className={cn(
						"text-primary hover:bg-primary/10 h-9 gap-1.5 px-3 text-xs font-semibold",
						isVertical && "mt-1 w-full"
					)}
				>
					<XIcon weight="bold" className="size-3.5" />
					Reset ({activeFilterCount})
				</Button>
			)}
		</div>
	)
}
