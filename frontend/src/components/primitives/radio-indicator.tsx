import { cn } from "@/app/shared/utils"

export interface RadioIndicatorProps {
	selected?: boolean
	size?: "sm" | "md"
	className?: string
}

/**
 * Canonical Material 3 Expressive radial selection indicator.
 * Uses an integer-aligned vector viewBox (20x20, shared center at 10,10) so the inner dot
 * is mathematically guaranteed to stay centered at every DPI, zoom level, and font scale.
 */
export function RadioIndicator({ selected = false, size = "sm", className }: RadioIndicatorProps) {
	const dimensions = size === "md" ? "size-5" : "size-[18px]"

	return (
		<svg
			viewBox="0 0 20 20"
			fill="none"
			aria-hidden="true"
			data-slot="radio-indicator"
			data-state={selected ? "checked" : "unchecked"}
			className={cn(
				"shrink-0 transition-colors duration-150",
				dimensions,
				selected
					? "text-primary group-hover/menu-item:text-on-secondary-container group-focus/menu-item:text-on-secondary-container group-data-[highlighted]/menu-item:text-on-secondary-container group-data-[selected=true]/menu-item:text-on-secondary-container group-data-[highlighted]/select-item:text-on-secondary-container"
					: "text-on-surface-variant/65 group-hover/menu-item:text-on-secondary-container/80 group-focus/menu-item:text-on-secondary-container/80 group-data-[highlighted]/menu-item:text-on-secondary-container/80 group-data-[selected=true]/menu-item:text-on-secondary-container/80 group-data-[highlighted]/select-item:text-on-secondary-container/80",
				className
			)}
		>
			<circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2" />
			<circle
				cx="10"
				cy="10"
				r="4.25"
				fill="currentColor"
				style={{
					transformBox: "fill-box",
					transformOrigin: "center"
				}}
				className={cn(
					"transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none",
					selected ? "scale-100 opacity-100" : "scale-0 opacity-0"
				)}
			/>
		</svg>
	)
}

/**
 * Semantic alias kept for menu and picker lists consuming the same canonical radial.
 */
export const MenuRadioIndicator = RadioIndicator
