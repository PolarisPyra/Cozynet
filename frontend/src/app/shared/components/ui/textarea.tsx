import * as React from "react"

import { cn } from "@/app/shared/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
	return (
		<textarea
			data-slot="textarea"
			className={cn(
				"bg-surface-container-high text-on-surface placeholder:text-on-surface-variant/75 hover:bg-surface-container-highest focus-visible:bg-surface-container-highest aria-invalid:bg-error-container/30 m3-effects-fast flex field-sizing-content min-h-20 w-full rounded-[16px] border-0 px-3.5 py-2.5 text-sm outline-none disabled:cursor-not-allowed disabled:opacity-50",
				className
			)}
			{...props}
		/>
	)
}

export { Textarea }
