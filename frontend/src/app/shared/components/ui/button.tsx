import * as React from "react"

import { Slot } from "@radix-ui/react-slot"
import { type VariantProps, cva } from "class-variance-authority"

import { cn } from "@/app/shared/utils/index"

const buttonVariants = cva(
	"m3-spring-fast inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold tracking-[0.005em] cursor-pointer select-none disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-[18px] shrink-0 [&_svg]:shrink-0 outline-none",
	{
		variants: {
			variant: {
				default: "bg-primary text-on-primary shadow-xs hover:brightness-105 hover:shadow-sm active:scale-[0.98]",
				tonal: "bg-secondary-container text-on-secondary-container hover:brightness-95 dark:hover:brightness-110 active:scale-[0.98]",
				elevated:
					"bg-surface-container-low text-primary shadow-sm hover:bg-surface-container hover:shadow-md active:scale-[0.98]",
				destructive: "bg-error text-on-error shadow-xs hover:brightness-105 active:scale-[0.98]",
				outline:
					"bg-surface-container-high text-on-surface hover:bg-surface-container-highest active:scale-[0.98]",
				secondary:
					"bg-secondary-container text-on-secondary-container hover:brightness-95 dark:hover:brightness-110 active:scale-[0.98]",
				ghost: "text-on-surface-variant hover:bg-on-surface/8 hover:text-on-surface active:bg-on-surface/12",
				link: "text-primary rounded-md underline-offset-4 hover:underline",
				custom:
					"bg-primary text-on-primary shadow-xs hover:brightness-105 active:scale-[0.98]",
				dropdown:
					"bg-surface-container-high text-on-surface hover:bg-surface-container-highest inline-flex w-full items-center justify-between gap-2 rounded-[14px] font-medium"
			},
			size: {
				default: "h-10 px-5 py-2 has-[>svg]:px-4",
				sm: "h-9 gap-1.5 px-4 text-xs has-[>svg]:px-3.5",
				lg: "h-12 px-6 text-[15px] has-[>svg]:px-5",
				icon: "size-10",
				"icon-sm": "size-9"
			}
		},
		defaultVariants: {
			variant: "default",
			size: "default"
		}
	}
)

function Button({
	className,
	variant,
	size,
	asChild = false,
	...props
}: React.ComponentProps<"button"> &
	VariantProps<typeof buttonVariants> & {
		asChild?: boolean
	}) {
	const Comp = asChild ? Slot : "button"

	return <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />
}

export { Button, buttonVariants }
