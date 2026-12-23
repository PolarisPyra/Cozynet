import React from "react"

import { cn } from "@/app/shared/utils"

/**
 * Authentic Material 3 Expressive geometric shapes (May 2025 Shape Library)
 * Used sparingly for brand marks, hero emblems, empty state containers, and loading indicators.
 */

export const M3_SCALLOP_PATH =
	"M50 7C55.8 7 60.5 11.4 65.5 13.5C70.5 15.6 76.8 14.6 81.1 18.9C85.4 23.2 84.4 29.5 86.5 34.5C88.6 39.5 93 44.2 93 50C93 55.8 88.6 60.5 86.5 65.5C84.4 70.5 85.4 76.8 81.1 81.1C76.8 85.4 70.5 84.4 65.5 86.5C60.5 88.6 55.8 93 50 93C44.2 93 39.5 88.6 34.5 86.5C29.5 84.4 23.2 85.4 18.9 81.1C14.6 76.8 15.6 70.5 13.5 65.5C11.4 60.5 7 55.8 7 50C7 44.2 11.4 39.5 13.5 34.5C15.6 29.5 14.6 23.2 18.9 18.9C23.2 14.6 29.5 15.6 34.5 13.5C39.5 11.4 44.2 7 50 7Z"

export function M3ScallopShape({ className, ...props }: React.SVGProps<SVGSVGElement>) {
	return (
		<svg viewBox="0 0 100 100" aria-hidden="true" className={cn("fill-current", className)} {...props}>
			<path d={M3_SCALLOP_PATH} />
		</svg>
	)
}

export function M3CloverShape({ className, ...props }: React.SVGProps<SVGSVGElement>) {
	return (
		<svg viewBox="0 0 100 100" aria-hidden="true" className={cn("fill-current", className)} {...props}>
			<path d="M50 8C65 8 76 19 72 34C87 30 92 41 92 50C92 65 81 76 66 72C70 87 59 92 50 92C35 92 24 81 28 66C13 70 8 59 8 50C8 35 19 24 34 28C30 13 41 8 50 8Z" />
		</svg>
	)
}

export function M3SoftBurstShape({ className, ...props }: React.SVGProps<SVGSVGElement>) {
	return (
		<svg viewBox="0 0 100 100" aria-hidden="true" className={cn("fill-current", className)} {...props}>
			<path d="M50 4C57.5 4 62 14.5 69 17.5C76 20.5 86.5 16.5 91.5 23.5C96.5 30.5 89 40 92 47.5C95 55 100 63 95 70.5C90 78 79 75.5 73 81.5C67 87.5 67 97 58.5 98C50 99 44.5 90 36.5 89C28.5 88 20.5 94 14 88.5C7.5 83 12 73 8.5 65.5C5 58 1 50.5 5 42.5C9 34.5 19.5 34 24.5 27.5C29.5 21 28 10.5 35.5 6.5C43 2.5 45.5 4 50 4Z" />
		</svg>
	)
}

const M3_LOADING_STAR_PATH =
	"M 96.00 50.00 C 96.00 54.01 91.37 57.70 86.22 59.71 C 81.08 61.71 76.38 62.31 75.11 64.50 C 73.85 66.69 75.68 71.06 76.52 76.52 C 77.35 81.98 76.48 87.83 73.00 89.84 C 69.52 91.84 64.02 89.67 59.71 86.22 C 55.39 82.77 52.53 79.00 50.00 79.00 C 47.47 79.00 44.61 82.77 40.29 86.22 C 35.98 89.67 30.48 91.84 27.00 89.84 C 23.52 87.83 22.65 81.98 23.48 76.52 C 24.32 71.06 26.15 66.69 24.89 64.50 C 23.62 62.31 18.92 61.71 13.78 59.71 C 8.63 57.70 4.00 54.01 4.00 50.00 C 4.00 45.99 8.63 42.30 13.78 40.29 C 18.92 38.29 23.62 37.69 24.89 35.50 C 26.15 33.31 24.32 28.94 23.48 23.48 C 22.65 18.02 23.52 12.17 27.00 10.16 C 30.48 8.16 35.98 10.33 40.29 13.78 C 44.61 17.23 47.47 21.00 50.00 21.00 C 52.53 21.00 55.39 17.23 59.71 13.78 C 64.02 10.33 69.52 8.16 73.00 10.16 C 76.48 12.17 77.35 18.02 76.52 23.48 C 75.68 28.94 73.85 33.31 75.11 35.50 C 76.38 37.69 81.08 38.29 86.22 40.29 C 91.37 42.30 96.00 45.99 96.00 50.00 Z"

export function M3LoadingIndicator({
	size = 44,
	contained = true,
	className
}: {
	size?: number
	contained?: boolean
	className?: string
}) {
	const ref = React.useRef<HTMLDivElement>(null)

	// Page loads swap one indicator for another. Starting them all at the document's time zero keeps
	// them in phase, so the star doesn't jump back to its first frame at each swap.
	React.useLayoutEffect(() => {
		for (const animation of ref.current?.getAnimations({ subtree: true }) ?? []) {
			animation.startTime = 0
		}
	}, [])

	const glyphSize = contained ? Math.max(18, Math.round(size * 0.68)) : size

	return (
		<div
			ref={ref}
			role="status"
			aria-label="Loading"
			style={{ width: size, height: size }}
			className={cn(
				"inline-flex shrink-0 items-center justify-center rounded-full",
				contained ? "bg-primary-container text-on-primary-container animate-m3-loading-breathe" : "text-primary",
				className
			)}
		>
			<svg
				viewBox="0 0 100 100"
				aria-hidden="true"
				style={{ width: glyphSize, height: glyphSize }}
				className="animate-m3-loading-spin overflow-visible fill-current"
			>
				<path d={M3_LOADING_STAR_PATH} />
			</svg>
			<span className="sr-only">Loading</span>
		</div>
	)
}
