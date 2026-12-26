import * as React from "react"

import { cn } from "@/app/shared/utils"

const ALERT_VARIANTS = {
	default: "bg-secondary-container/80 text-on-secondary-container",
	destructive:
		"bg-error-container text-on-error-container [&>svg]:text-current *:data-[slot=alert-description]:text-on-error-container/90"
} as const

export type AlertVariant = keyof typeof ALERT_VARIANTS

export interface AlertProps extends React.ComponentProps<"div"> {
	variant?: AlertVariant
}

export function Alert({ className, variant = "default", ...props }: AlertProps) {
	return (
		<div
			data-slot="alert"
			role="alert"
			className={cn(
				"relative grid w-full grid-cols-[0_1fr] items-center gap-y-0.5 rounded-[20px] px-4 py-3.5 text-sm has-data-[slot=alert-title]:items-start has-[>svg]:grid-cols-[calc(var(--spacing)*5)_1fr] has-[>svg]:gap-x-3 [&>svg]:size-5 [&>svg]:text-current has-data-[slot=alert-title]:[&>svg]:translate-y-0.5",
				ALERT_VARIANTS[variant],
				className
			)}
			{...props}
		/>
	)
}

export function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-title"
			className={cn("font-display col-start-2 line-clamp-1 min-h-4 font-semibold tracking-tight", className)}
			{...props}
		/>
	)
}

export function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-description"
			className={cn(
				"col-start-2 grid justify-items-start gap-1 text-sm opacity-90 [&_p]:leading-relaxed",
				className
			)}
			{...props}
		/>
	)
}
