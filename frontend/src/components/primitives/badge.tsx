import * as React from "react"

import { Slot } from "@/components/primitives/slot"
import { cn } from "@/app/shared/utils"

const BADGE_BASE =
	"inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-xs leading-none font-semibold w-fit whitespace-nowrap shrink-0 [&>svg]:size-3.5 gap-1 [&>svg]:pointer-events-none transition-colors duration-150 overflow-hidden"

const BADGE_VARIANTS = {
	default: "bg-primary text-on-primary",
	secondary: "bg-secondary-container text-on-secondary-container",
	tertiary: "bg-tertiary-container text-on-tertiary-container",
	destructive: "bg-error-container text-on-error-container",
	outline: "bg-surface-container-highest text-on-surface border border-outline-variant/50"
} as const

export type BadgeVariant = keyof typeof BADGE_VARIANTS

export function badgeVariants({
	variant = "default",
	className
}: {
	variant?: BadgeVariant
	className?: string
} = {}) {
	return cn(BADGE_BASE, BADGE_VARIANTS[variant], className)
}

export interface BadgeProps extends React.ComponentProps<"span"> {
	variant?: BadgeVariant
	asChild?: boolean
}

export function Badge({ className, variant = "default", asChild = false, ...props }: BadgeProps) {
	if (asChild) {
		return <Slot data-slot="badge" className={badgeVariants({ variant, className })} {...props} />
	}

	return <span data-slot="badge" className={badgeVariants({ variant, className })} {...props} />
}
