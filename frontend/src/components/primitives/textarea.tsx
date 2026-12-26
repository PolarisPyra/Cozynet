import * as React from "react"

import { cn } from "@/app/shared/utils"

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
	return (
		<textarea
			data-slot="textarea"
			className={cn(
				"bg-surface-container-high text-on-surface placeholder:text-on-surface-variant/75 hover:bg-surface-container-highest focus-visible:bg-surface-container-highest focus-visible:ring-primary/55 aria-invalid:bg-error-container/30 aria-invalid:ring-error/60 m3-effects-fast flex field-sizing-content min-h-20 w-full rounded-[16px] border-0 px-3.5 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-45",
				className
			)}
			{...props}
		/>
	)
}
