import * as React from "react"

import { cn } from "@/app/shared/utils"

export interface ProgressProps extends React.ComponentProps<"div"> {
	value?: number | null
	max?: number
}

export function Progress({ className, value = 0, max = 100, ...props }: ProgressProps) {
	const safeMax = max > 0 ? max : 100
	const clamped = Math.min(safeMax, Math.max(0, value ?? 0))
	const percent = (clamped / safeMax) * 100

	return (
		<div
			data-slot="progress"
			role="progressbar"
			aria-valuemin={0}
			aria-valuemax={safeMax}
			aria-valuenow={Math.round(clamped)}
			className={cn("bg-secondary-container relative h-2 w-full overflow-hidden rounded-full", className)}
			{...props}
		>
			<div
				data-slot="progress-indicator"
				className="bg-primary h-full w-full flex-1 rounded-full transition-transform duration-300 ease-out motion-reduce:transition-none"
				style={{ transform: `translateX(-${100 - percent}%)` }}
			/>
		</div>
	)
}
