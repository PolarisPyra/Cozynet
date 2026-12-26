import * as React from "react"

import { cn } from "@/app/shared/utils"

export function ScrollArea({ className, children, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="scroll-area"
			className={cn("relative overflow-auto overscroll-contain", className)}
			{...props}
		>
			{children}
		</div>
	)
}

export function ScrollBar({
	orientation: _orientation = "vertical"
}: {
	orientation?: "vertical" | "horizontal"
	className?: string
}) {
	// Native themed scrollbars handle scroll rendering without extra DOM nodes.
	void _orientation
	return null
}
