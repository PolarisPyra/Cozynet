import { ArrowCounterClockwiseIcon, CheckIcon, CircleNotchIcon } from "@phosphor-icons/react"

interface UserboxSaveDockProps {
	pendingCount: number
	isSaving?: boolean
	onSave: () => void
	onDiscard: () => void
}

export function UserboxSaveDock({ pendingCount, isSaving = false, onSave, onDiscard }: UserboxSaveDockProps) {
	if (pendingCount <= 0) return null

	return (
		<div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3 sm:bottom-5 sm:px-4">
			<div
				role="status"
				aria-live="polite"
				className="bg-surface-container-high/95 pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-3xl py-2 pr-2 pl-3 shadow-2xl backdrop-blur-xl sm:flex-nowrap sm:gap-3 sm:rounded-full sm:pl-4"
			>
				<div className="flex items-center gap-2 pr-1">
					<span className="bg-primary size-2.5 shrink-0 rounded-full" />
					<span className="text-on-surface text-xs font-semibold tabular-nums sm:text-sm">
						{pendingCount} unsaved {pendingCount === 1 ? "change" : "changes"}
					</span>
				</div>

				<button
					type="button"
					disabled={isSaving}
					onClick={onDiscard}
					className="m3-spring-fast bg-surface-container text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold disabled:pointer-events-none disabled:opacity-50 sm:h-10 sm:px-4 sm:text-sm"
				>
					<ArrowCounterClockwiseIcon className="size-4" />
					Discard
				</button>

				<button
					type="button"
					disabled={isSaving}
					onClick={onSave}
					className="m3-spring-fast bg-primary text-on-primary hover:bg-primary/90 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-bold shadow-sm disabled:pointer-events-none disabled:opacity-60 sm:h-10 sm:px-5 sm:text-sm"
				>
					{isSaving ? <CircleNotchIcon className="size-[18px] animate-spin" /> : <CheckIcon weight="bold" className="size-[18px]" />}
					{isSaving ? "Saving..." : "Save Changes"}
				</button>
			</div>
		</div>
	)
}
