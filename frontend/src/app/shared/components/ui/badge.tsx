import * as React from "react"

import { Slot } from "@radix-ui/react-slot"
import { type VariantProps, cva } from "class-variance-authority"

import { cn } from "@/app/shared/utils"

const badgeVariants = cva(
	"inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-xs font-semibold w-fit whitespace-nowrap shrink-0 [&>svg]:size-4 gap-1 [&>svg]:pointer-events-none transition-colors duration-150 overflow-hidden",
	{
		variants: {
			variant: {
				default: "bg-primary text-on-primary",
				secondary: "bg-secondary-container text-on-secondary-container",
				tertiary: "bg-tertiary-container text-on-tertiary-container",
				destructive: "bg-error-container text-on-error-container",
				outline: "bg-surface-container-high text-on-surface"
			}
		},
		defaultVariants: {
			variant: "default"
		}
	}
)

function Badge({
	className,
	variant,
	asChild = false,
	...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
	const Comp = asChild ? Slot : "span"

	return <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
