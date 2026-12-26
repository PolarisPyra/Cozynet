import * as React from "react"

import { Slot } from "@/components/primitives/slot"
import { cn } from "@/app/shared/utils"

const BUTTON_BASE =
	"m3-spring-fast inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm leading-none font-semibold tracking-[0.005em] cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-[18px] shrink-0 [&_svg]:shrink-0"

const BUTTON_VARIANTS = {
	default: "m3-state-layer bg-primary text-on-primary shadow-m3-1 hover:shadow-m3-2 active:scale-[0.98]",
	tonal: "m3-state-layer bg-secondary-container text-on-secondary-container active:scale-[0.98]",
	elevated:
		"m3-state-layer bg-surface-container-low text-primary shadow-m3-1 hover:bg-surface-container hover:shadow-m3-2 active:scale-[0.98]",
	destructive: "m3-state-layer bg-error text-on-error shadow-m3-1 active:scale-[0.98]",
	outline:
		"m3-state-layer bg-surface-container-high text-on-surface border border-outline-variant/60 hover:bg-surface-container-highest active:scale-[0.98]",
	secondary: "m3-state-layer bg-secondary-container text-on-secondary-container active:scale-[0.98]",
	ghost: "text-on-surface-variant hover:bg-on-surface/8 hover:text-on-surface active:bg-on-surface/12",
	link: "text-primary rounded-md underline-offset-4 hover:underline",
	custom: "m3-state-layer bg-primary text-on-primary shadow-m3-1 active:scale-[0.98]",
	dropdown:
		"m3-state-layer bg-surface-container-high text-on-surface hover:bg-surface-container-highest inline-flex w-full items-center justify-between gap-2 rounded-[14px] font-medium"
} as const

const BUTTON_SIZES = {
	default: "h-10 px-5 py-2 has-[>svg]:px-4",
	sm: "h-9 gap-1.5 px-4 text-xs has-[>svg]:px-3.5",
	lg: "h-12 px-6 text-[15px] has-[>svg]:px-5",
	icon: "size-10",
	"icon-sm": "size-9"
} as const

export type ButtonVariant = keyof typeof BUTTON_VARIANTS
export type ButtonSize = keyof typeof BUTTON_SIZES

export function buttonVariants({
	variant = "default",
	size = "default",
	className
}: {
	variant?: ButtonVariant
	size?: ButtonSize
	className?: string
} = {}) {
	return cn(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], className)
}

export interface ButtonProps extends React.ComponentProps<"button"> {
	variant?: ButtonVariant
	size?: ButtonSize
	asChild?: boolean
}

export function Button({
	className,
	variant = "default",
	size = "default",
	asChild = false,
	...props
}: ButtonProps) {
	if (asChild) {
		return <Slot data-slot="button" className={buttonVariants({ variant, size, className })} {...props} />
	}

	return <button data-slot="button" className={buttonVariants({ variant, size, className })} {...props} />
}
