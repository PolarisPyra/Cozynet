import * as React from "react"

import { cn } from "@/app/shared/utils"

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="skeleton"
			className={cn("bg-surface-container-highest animate-pulse rounded-[12px]", className)}
			{...props}
		/>
	)
}
