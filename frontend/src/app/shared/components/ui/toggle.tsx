import * as React from "react"

import * as TogglePrimitive from "@radix-ui/react-toggle"
import { type VariantProps, cva } from "class-variance-authority"

import { cn } from "@/app/shared/utils"

const toggleVariants = cva(
	"inline-flex items-center justify-center gap-2 rounded-full text-sm font-medium hover:bg-surface-container-high hover:text-on-surface disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-secondary-container data-[state=on]:text-on-secondary-container [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0 outline-none transition-colors whitespace-nowrap",
	{
		variants: {
			variant: {
				default: "bg-transparent",
				outline: "bg-surface-container-low hover:bg-surface-container-high"
			},
			size: {
				default: "h-9 px-2 min-w-9",
				sm: "h-8 px-1.5 min-w-8",
				lg: "h-10 px-2.5 min-w-10"
			}
		},
		defaultVariants: {
			variant: "default",
			size: "default"
		}
	}
)

function Toggle({
	className,
	variant,
	size,
	...props
}: React.ComponentProps<typeof TogglePrimitive.Root> & VariantProps<typeof toggleVariants>) {
	return (
		<TogglePrimitive.Root data-slot="toggle" className={cn(toggleVariants({ variant, size, className }))} {...props} />
	)
}

export { Toggle, toggleVariants }
