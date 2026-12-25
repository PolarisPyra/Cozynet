import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react"

import { cn } from "@/app/shared/utils"

interface IdacSearchInputProps {
	value: string
	onChange: (value: string) => void
	placeholder?: string
	className?: string
}

export function IdacSearchInput({ value, onChange, placeholder = "Search...", className }: IdacSearchInputProps) {
	return (
		<div className={cn("relative w-full sm:w-64 lg:w-72", className)}>
			<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2" />
			<input
				type="text"
				value={value}
				onChange={e => onChange(e.target.value)}
				placeholder={placeholder}
				className="bg-surface-container-high text-on-surface placeholder:text-on-surface-variant focus-visible:ring-primary/50 h-10 w-full rounded-full pr-9 pl-10 text-sm outline-none focus-visible:ring-2"
			/>
			{value && (
				<button
					type="button"
					onClick={() => onChange("")}
					aria-label="Clear search"
					className="text-on-surface-variant hover:text-on-surface absolute top-1/2 right-2.5 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full"
				>
					<XIcon weight="bold" className="size-3.5" />
				</button>
			)}
		</div>
	)
}
