import { type ReactNode, memo, useEffect } from "react"

import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react"

interface PaginationProps {
	page: number
	totalPages: number
	onPageChange: (page: number) => void
	status?: ReactNode
}

export const Pagination = memo(function Pagination({ page, totalPages, onPageChange, status }: PaginationProps) {
	const safeTotalPages = Math.max(1, totalPages)
	const safePage = Math.min(Math.max(1, page), safeTotalPages)
	const isSinglePage = safeTotalPages <= 1

	useEffect(() => {
		if (isSinglePage) return

		let lastTime = 0
		const throttleMs = 150

		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return

			if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
				const now = Date.now()
				if (now - lastTime < throttleMs) return
				lastTime = now

				if (e.key === "ArrowLeft" && safePage > 1) {
					onPageChange(safePage - 1)
				} else if (e.key === "ArrowRight" && safePage < safeTotalPages) {
					onPageChange(safePage + 1)
				}
			}
		}

		window.addEventListener("keydown", handleKeyDown)
		return () => window.removeEventListener("keydown", handleKeyDown)
	}, [isSinglePage, safePage, safeTotalPages, onPageChange])

	return (
		<nav aria-label="Pagination" className="flex min-h-10 items-center justify-between gap-3">
			<span
				className={`bg-surface-container-low inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-medium tabular-nums sm:text-sm ${
					isSinglePage ? "text-on-surface-variant/60" : "text-on-surface-variant"
				}`}
			>
				Page{" "}
				<span className={isSinglePage ? "text-on-surface/65 font-bold" : "text-on-surface font-bold"}>{safePage}</span>{" "}
				of{" "}
				<span className={isSinglePage ? "text-on-surface/65 font-bold" : "text-on-surface font-bold"}>
					{safeTotalPages}
				</span>
			</span>

			<div className="flex flex-wrap items-center justify-end gap-2">
				{status}
				<div className="inline-flex items-center gap-1.5">
					<button
						type="button"
						disabled={safePage <= 1}
						onClick={() => onPageChange(safePage - 1)}
						className="m3-spring-fast bg-surface-container-high text-on-surface hover:bg-secondary-container hover:text-on-secondary-container inline-flex h-9 cursor-pointer items-center gap-1 rounded-full pr-3.5 pl-3 text-xs font-semibold outline-none active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40"
					>
						<CaretLeftIcon weight="bold" className="size-3.5" />
						<span>Previous</span>
					</button>

					<button
						type="button"
						disabled={safePage >= safeTotalPages}
						onClick={() => onPageChange(safePage + 1)}
						className="m3-spring-fast bg-surface-container-high text-on-surface hover:bg-secondary-container hover:text-on-secondary-container inline-flex h-9 cursor-pointer items-center gap-1 rounded-full pr-3 pl-3.5 text-xs font-semibold outline-none active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40"
					>
						<span>Next</span>
						<CaretRightIcon weight="bold" className="size-3.5" />
					</button>
				</div>
			</div>
		</nav>
	)
})
