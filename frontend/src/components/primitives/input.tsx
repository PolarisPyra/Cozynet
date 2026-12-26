import * as React from "react"

import { cn } from "@/app/shared/utils"

export function Input({ className, type, ...props }: React.ComponentProps<"input">) {
	return (
		<input
			type={type}
			data-slot="input"
			className={cn(
				"file:text-on-surface placeholder:text-on-surface-variant/75 selection:bg-primary-container selection:text-on-primary-container bg-surface-container-high in-data-[slot=dialog-content]:bg-surface-container-lowest in-data-[slot=dialog-content]:hover:bg-surface-container-lowest in-data-[slot=dialog-content]:focus-visible:bg-surface-container-lowest text-on-surface hover:bg-surface-container-highest focus-visible:bg-surface-container-highest focus-visible:ring-primary/55 aria-invalid:bg-error-container/30 aria-invalid:ring-error/60 m3-effects-fast h-11 w-full min-w-0 rounded-[14px] border-0 px-4 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45",
				className
			)}
			{...props}
		/>
	)
}
