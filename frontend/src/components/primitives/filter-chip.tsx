import type * as React from "react"

import { CheckIcon, type IconWeight } from "@phosphor-icons/react"

import { cn } from "@/app/shared/utils"

type PhosphorIconComponent = React.ComponentType<{
	className?: string
	weight?: IconWeight
}>

export interface FilterChipProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> {
	selected: boolean
	onSelectedChange: (selected: boolean) => void
	icon?: PhosphorIconComponent
	selectedClassName?: string
	size?: "default" | "lg"
	children: React.ReactNode
}

export function FilterChip({
	selected,
	onSelectedChange,
	icon: Icon,
	selectedClassName,
	size = "default",
	className,
	children,
	disabled,
	onClick,
	...props
}: FilterChipProps) {
	return (
		<button
			type="button"
			role="checkbox"
			aria-checked={selected}
			data-slot="filter-chip"
			data-state={selected ? "selected" : "unselected"}
			disabled={disabled}
			onClick={event => {
				onClick?.(event)
				if (!event.defaultPrevented) {
					onSelectedChange(!selected)
				}
			}}
			className={cn(
				"m3-effects-fast focus-visible:ring-primary/60 focus-visible:ring-offset-surface inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[10px] border text-xs leading-none font-medium transition-[background-color,color,border-color,transform] outline-none select-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45",
				size === "lg" ? "h-9 gap-2 px-3.5" : "h-8 gap-1.5 px-3",
				selected
					? cn(
							"m3-state-layer border-transparent font-semibold",
							selectedClassName ?? "bg-secondary-container text-on-secondary-container"
						)
					: "border-outline-variant/80 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface hover:border-outline/70 bg-transparent",
				className
			)}
			{...props}
		>
			{selected ? (
				<CheckIcon weight="bold" className="size-3.5 shrink-0" />
			) : Icon ? (
				<Icon weight="regular" className="size-3.5 shrink-0 opacity-80" />
			) : null}
			<span className="leading-none">{children}</span>
		</button>
	)
}
