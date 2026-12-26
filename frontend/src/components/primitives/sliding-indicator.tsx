import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

import { cn } from "@/app/shared/utils"

interface IndicatorRect {
	left: number
	top: number
	width: number
	height: number
}

export interface SlidingIndicatorProps {
	containerRef: RefObject<HTMLElement | null>
	activeKey?: string | number | boolean | null
	activeSelector?: string
	observeMutations?: boolean
	className?: string
}

const DEFAULT_ACTIVE_SELECTOR =
	':scope > [data-active="true"], :scope > [data-state="active"], :scope > [aria-pressed="true"], :scope > [aria-selected="true"]'

export function SlidingIndicator({
	containerRef,
	activeKey,
	activeSelector = DEFAULT_ACTIVE_SELECTOR,
	observeMutations = false,
	className
}: SlidingIndicatorProps) {
	const [rect, setRect] = useState<IndicatorRect | null>(null)
	const [canAnimate, setCanAnimate] = useState(false)
	const hasMeasuredRef = useRef(false)
	const resizeTimerRef = useRef<number | null>(null)

	const measure = useCallback(() => {
		const container = containerRef.current
		if (!container) return

		const activeEl = container.querySelector<HTMLElement>(activeSelector)
		if (!activeEl) {
			setRect(null)
			return
		}

		let next: IndicatorRect
		if (activeEl.offsetParent === container) {
			next = {
				left: activeEl.offsetLeft,
				top: activeEl.offsetTop,
				width: activeEl.offsetWidth,
				height: activeEl.offsetHeight
			}
		} else {
			const containerRect = container.getBoundingClientRect()
			const activeRect = activeEl.getBoundingClientRect()
			next = {
				left: activeRect.left - containerRect.left + container.scrollLeft - container.clientLeft,
				top: activeRect.top - containerRect.top + container.scrollTop - container.clientTop,
				width: activeRect.width,
				height: activeRect.height
			}
		}

		setRect(prev => {
			if (
				prev &&
				Math.abs(prev.left - next.left) < 0.5 &&
				Math.abs(prev.top - next.top) < 0.5 &&
				Math.abs(prev.width - next.width) < 0.5 &&
				Math.abs(prev.height - next.height) < 0.5
			) {
				return prev
			}
			return next
		})
	}, [containerRef, activeSelector])

	useLayoutEffect(() => {
		measure()
	}, [measure, activeKey])

	useEffect(() => {
		if (!rect || hasMeasuredRef.current) return
		hasMeasuredRef.current = true
		const raf = requestAnimationFrame(() => {
			setCanAnimate(true)
		})
		return () => cancelAnimationFrame(raf)
	}, [rect])

	useEffect(() => {
		const container = containerRef.current
		if (!container) return

		let rafId = 0
		const scheduleResizeMeasure = () => {
			if (rafId) return
			rafId = requestAnimationFrame(() => {
				rafId = 0
				setCanAnimate(false)
				measure()
				if (resizeTimerRef.current !== null) window.clearTimeout(resizeTimerRef.current)
				resizeTimerRef.current = window.setTimeout(() => {
					resizeTimerRef.current = null
					setCanAnimate(true)
				}, 120)
			})
		}

		const resizeObserver = new ResizeObserver(scheduleResizeMeasure)
		resizeObserver.observe(container)

		let mutationObserver: MutationObserver | undefined
		if (observeMutations) {
			mutationObserver = new MutationObserver(() => measure())
			mutationObserver.observe(container, {
				attributes: true,
				attributeFilter: ["data-state", "data-active", "aria-pressed", "aria-selected"],
				childList: true,
				subtree: true
			})
		}

		let cancelled = false
		document.fonts?.ready.then(() => {
			if (!cancelled) measure()
		})

		return () => {
			cancelled = true
			if (rafId) cancelAnimationFrame(rafId)
			if (resizeTimerRef.current !== null) window.clearTimeout(resizeTimerRef.current)
			resizeObserver.disconnect()
			mutationObserver?.disconnect()
		}
	}, [containerRef, measure, observeMutations])

	if (!rect) return null

	return (
		<span
			aria-hidden="true"
			data-slot="sliding-indicator"
			style={{
				transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
				width: `${rect.width}px`,
				height: `${rect.height}px`
			}}
			className={cn(
				"bg-primary shadow-m3-1 pointer-events-none absolute top-0 left-0 z-0 rounded-full will-change-transform motion-reduce:transition-none",
				canAnimate &&
					"transition-[transform,width,height] duration-350 ease-[cubic-bezier(0.38,1.21,0.22,1)]",
				className
			)}
		/>
	)
}
