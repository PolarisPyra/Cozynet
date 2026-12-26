import { useRef } from "react"

import { GridFourIcon, ListIcon } from "@/components/icons"

import { SlidingIndicator } from "@/components/primitives/sliding-indicator"
import type { Density } from "@/app/shared/hooks/use-score-page-state"
import { cn } from "@/app/shared/utils"

interface DensityToggleProps {
	density: Density
	onChange: (density: Density) => void
	className?: string
}

export function DensityToggle({ density, onChange, className }: DensityToggleProps) {
	const containerRef = useRef<HTMLDivElement>(null)

	return (
		<div
			ref={containerRef}
			role="group"
			aria-label="View layout"
			className={cn("bg-surface-container-high relative inline-grid grid-cols-2 items-center gap-1 rounded-full p-1", className)}
		>
			<SlidingIndicator containerRef={containerRef} activeKey={density} />

			<button
				type="button"
				aria-pressed={density === "grid"}
				onClick={() => onChange("grid")}
				className={cn(
					"relative z-10 inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-xs leading-none font-semibold transition-colors duration-200 select-none focus-visible:outline-none",
					density === "grid"
						? "text-on-primary"
						: "text-on-surface-variant hover:bg-surface-container-highest/55 hover:text-on-surface"
				)}
			>
				<GridFourIcon className="size-4 shrink-0" />
				<span>Grid</span>
			</button>

			<button
				type="button"
				aria-pressed={density === "list"}
				onClick={() => onChange("list")}
				className={cn(
					"relative z-10 inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-xs leading-none font-semibold transition-colors duration-200 select-none focus-visible:outline-none",
					density === "list"
						? "text-on-primary"
						: "text-on-surface-variant hover:bg-surface-container-highest/55 hover:text-on-surface"
				)}
			>
				<ListIcon className="size-4 shrink-0" />
				<span>List</span>
			</button>
		</div>
	)
}
