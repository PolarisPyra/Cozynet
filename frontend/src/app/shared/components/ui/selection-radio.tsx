import { cn } from "@/app/shared/utils"

interface MenuRadioIndicatorProps {
	selected?: boolean
	className?: string
}

export function MenuRadioIndicator({ selected = false, className }: MenuRadioIndicatorProps) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"flex size-4 shrink-0 items-center justify-center rounded-full ring-[1.75px] ring-inset transition-all duration-150",
				selected
					? "bg-primary/15 ring-primary group-data-[highlighted]/menu-item:bg-on-secondary-container/15 group-data-[highlighted]/menu-item:ring-on-secondary-container group-data-[selected=true]/menu-item:bg-on-secondary-container/15 group-data-[selected=true]/menu-item:ring-on-secondary-container"
					: "ring-on-surface-variant/35 group-data-[highlighted]/menu-item:ring-on-secondary-container/60 group-data-[selected=true]/menu-item:ring-on-secondary-container/60",
				className
			)}
		>
			<span
				className={cn(
					"bg-primary group-data-[highlighted]/menu-item:bg-on-secondary-container group-data-[selected=true]/menu-item:bg-on-secondary-container size-2 rounded-full transition-transform duration-150 ease-out",
					selected ? "scale-100" : "scale-0"
				)}
			/>
		</span>
	)
}
