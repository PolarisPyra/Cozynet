import * as React from "react"

export type FloatingSide = "top" | "bottom" | "left" | "right"
export type FloatingAlign = "start" | "center" | "end"

interface UseFloatingPositionOptions {
	open: boolean
	triggerRef: React.RefObject<HTMLElement | null>
	contentRef: React.RefObject<HTMLElement | null>
	side?: FloatingSide
	align?: FloatingAlign
	sideOffset?: number
	alignOffset?: number
	collisionPadding?: number
	matchTriggerWidth?: boolean
}

export interface FloatingPositionResult {
	x: number
	y: number
	actualSide: FloatingSide
	triggerWidth: number
	maxHeight: number
	ready: boolean
}

export function useFloatingPosition({
	open,
	triggerRef,
	contentRef,
	side = "bottom",
	align = "center",
	sideOffset = 6,
	alignOffset = 0,
	collisionPadding = 8,
	matchTriggerWidth = false
}: UseFloatingPositionOptions): FloatingPositionResult {
	const [pos, setPos] = React.useState<FloatingPositionResult>({
		x: -9999,
		y: -9999,
		actualSide: side,
		triggerWidth: 0,
		maxHeight: 360,
		ready: false
	})

	const compute = React.useCallback(() => {
		const trigger = triggerRef.current
		const content = contentRef.current
		if (!trigger || !content) return

		const triggerRect = trigger.getBoundingClientRect()
		const contentRect = content.getBoundingClientRect()
		const vw = window.innerWidth
		const vh = window.innerHeight

		const width = matchTriggerWidth ? Math.max(contentRect.width, triggerRect.width) : contentRect.width
		const height = contentRect.height

		const spaceBelow = vh - triggerRect.bottom - sideOffset - collisionPadding
		const spaceAbove = triggerRect.top - sideOffset - collisionPadding
		const spaceRight = vw - triggerRect.right - sideOffset - collisionPadding
		const spaceLeft = triggerRect.left - sideOffset - collisionPadding

		let actualSide = side
		if (side === "bottom" && height > spaceBelow && spaceAbove > spaceBelow) {
			actualSide = "top"
		} else if (side === "top" && height > spaceAbove && spaceBelow > spaceAbove) {
			actualSide = "bottom"
		} else if (side === "right" && width > spaceRight && spaceLeft > spaceRight) {
			actualSide = "left"
		} else if (side === "left" && width > spaceLeft && spaceRight > spaceLeft) {
			actualSide = "right"
		}

		let x: number
		let y: number

		if (actualSide === "bottom" || actualSide === "top") {
			y = actualSide === "bottom" ? triggerRect.bottom + sideOffset : triggerRect.top - height - sideOffset
			if (align === "start") {
				x = triggerRect.left + alignOffset
			} else if (align === "end") {
				x = triggerRect.right - width - alignOffset
			} else {
				x = triggerRect.left + (triggerRect.width - width) / 2 + alignOffset
			}
		} else {
			x = actualSide === "right" ? triggerRect.right + sideOffset : triggerRect.left - width - sideOffset
			if (align === "start") {
				y = triggerRect.top + alignOffset
			} else if (align === "end") {
				y = triggerRect.bottom - height - alignOffset
			} else {
				y = triggerRect.top + (triggerRect.height - height) / 2 + alignOffset
			}
		}

		x = Math.max(collisionPadding, Math.min(x, vw - width - collisionPadding))
		y = Math.max(collisionPadding, Math.min(y, vh - height - collisionPadding))

		const availableVertical =
			actualSide === "bottom"
				? Math.max(140, spaceBelow)
				: actualSide === "top"
					? Math.max(140, spaceAbove)
					: Math.max(140, vh - collisionPadding * 2)

		const next: FloatingPositionResult = {
			x: Math.round(x),
			y: Math.round(y),
			actualSide,
			triggerWidth: Math.round(triggerRect.width),
			maxHeight: Math.round(availableVertical),
			ready: true
		}

		setPos(prev =>
			prev.x === next.x &&
			prev.y === next.y &&
			prev.actualSide === next.actualSide &&
			prev.triggerWidth === next.triggerWidth &&
			prev.maxHeight === next.maxHeight &&
			prev.ready === next.ready
				? prev
				: next
		)
	}, [triggerRef, contentRef, side, align, sideOffset, alignOffset, collisionPadding, matchTriggerWidth])

	React.useLayoutEffect(() => {
		if (!open) return

		compute()

		let rafId = 0
		const schedule = () => {
			if (rafId) return
			rafId = requestAnimationFrame(() => {
				rafId = 0
				compute()
			})
		}

		const handleScroll = (event: Event) => {
			if (event.target instanceof Node && contentRef.current?.contains(event.target)) {
				return
			}
			schedule()
		}

		window.addEventListener("resize", schedule, { passive: true })
		window.addEventListener("scroll", handleScroll, { capture: true, passive: true })

		const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null
		if (contentRef.current) resizeObserver?.observe(contentRef.current)
		if (triggerRef.current) resizeObserver?.observe(triggerRef.current)

		return () => {
			if (rafId) cancelAnimationFrame(rafId)
			window.removeEventListener("resize", schedule)
			window.removeEventListener("scroll", handleScroll, true)
			resizeObserver?.disconnect()
		}
	}, [open, compute, contentRef, triggerRef])

	return open ? pos : { ...pos, ready: false }
}
