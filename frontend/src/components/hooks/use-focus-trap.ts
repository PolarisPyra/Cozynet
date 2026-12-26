import * as React from "react"

const FOCUSABLE_SELECTOR = [
	"a[href]",
	"area[href]",
	"button:not([disabled])",
	"input:not([disabled]):not([type='hidden'])",
	"select:not([disabled])",
	"textarea:not([disabled])",
	"[tabindex]:not([tabindex='-1'])",
	"[contenteditable='true']"
].join(",")

let activeScrollLocks = 0
let savedOverflow = ""

function lockBodyScroll() {
	if (typeof document === "undefined") return
	if (activeScrollLocks === 0) {
		savedOverflow = document.body.style.overflow
		document.body.style.overflow = "hidden"
	}
	activeScrollLocks += 1
}

function unlockBodyScroll() {
	if (typeof document === "undefined") return
	activeScrollLocks = Math.max(0, activeScrollLocks - 1)
	if (activeScrollLocks === 0) {
		document.body.style.overflow = savedOverflow
	}
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
	return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
		el => el.offsetParent !== null || el === document.activeElement
	)
}

interface UseFocusTrapOptions {
	active: boolean
	containerRef: React.RefObject<HTMLElement | null>
	lockScroll?: boolean
	autoFocus?: boolean
}

export function useFocusTrap({
	active,
	containerRef,
	lockScroll = true,
	autoFocus = true
}: UseFocusTrapOptions) {
	React.useEffect(() => {
		if (!active) return

		const previouslyFocused = document.activeElement as HTMLElement | null
		if (lockScroll) lockBodyScroll()

		let rafId = 0
		if (autoFocus) {
			rafId = requestAnimationFrame(() => {
				const container = containerRef.current
				if (!container) return
				if (container.contains(document.activeElement)) return
				const focusables = getFocusableElements(container)
				if (focusables.length > 0) {
					focusables[0].focus({ preventScroll: true })
				} else {
					container.focus({ preventScroll: true })
				}
			})
		}

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Tab") return
			const container = containerRef.current
			if (!container) return

			const focusables = getFocusableElements(container)
			if (focusables.length === 0) {
				event.preventDefault()
				container.focus()
				return
			}

			const first = focusables[0]
			const last = focusables[focusables.length - 1]
			const current = document.activeElement as HTMLElement | null

			if (event.shiftKey) {
				if (!current || current === first || !container.contains(current)) {
					event.preventDefault()
					last.focus()
				}
			} else if (!current || current === last || !container.contains(current)) {
				event.preventDefault()
				first.focus()
			}
		}

		document.addEventListener("keydown", handleKeyDown)

		return () => {
			if (rafId) cancelAnimationFrame(rafId)
			document.removeEventListener("keydown", handleKeyDown)
			if (lockScroll) unlockBodyScroll()
			if (previouslyFocused && previouslyFocused.isConnected) {
				previouslyFocused.focus({ preventScroll: true })
			}
		}
	}, [active, containerRef, lockScroll, autoFocus])
}
