import * as React from "react"

// Stack of active dismissable layer IDs so Escape and outside clicks target only the topmost layer.
const layerStack: symbol[] = []

interface UseDismissableLayerOptions {
	open: boolean
	onDismiss: () => void
	contentRef: React.RefObject<HTMLElement | null>
	triggerRef?: React.RefObject<HTMLElement | null>
	dismissOnEscape?: boolean
	dismissOnOutsidePointer?: boolean
}

export function useDismissableLayer({
	open,
	onDismiss,
	contentRef,
	triggerRef,
	dismissOnEscape = true,
	dismissOnOutsidePointer = true
}: UseDismissableLayerOptions) {
	const onDismissRef = React.useRef(onDismiss)
	React.useLayoutEffect(() => {
		onDismissRef.current = onDismiss
	})

	React.useEffect(() => {
		if (!open) return

		const layerId = Symbol("dismissable-layer")
		layerStack.push(layerId)

		const isTopmost = () => layerStack[layerStack.length - 1] === layerId

		const handleKeyDown = (event: KeyboardEvent) => {
			if (!dismissOnEscape || !isTopmost() || event.defaultPrevented) return
			if (event.key === "Escape") {
				event.preventDefault()
				event.stopPropagation()
				onDismissRef.current()
			}
		}

		const handlePointerDown = (event: PointerEvent) => {
			if (!dismissOnOutsidePointer || !isTopmost()) return
			const target = event.target as Node | null
			if (!target) return
			if (contentRef.current?.contains(target)) return
			if (triggerRef?.current?.contains(target)) return
			onDismissRef.current()
		}

		document.addEventListener("keydown", handleKeyDown)
		document.addEventListener("pointerdown", handlePointerDown, true)

		return () => {
			document.removeEventListener("keydown", handleKeyDown)
			document.removeEventListener("pointerdown", handlePointerDown, true)
			const idx = layerStack.lastIndexOf(layerId)
			if (idx !== -1) layerStack.splice(idx, 1)
		}
	}, [open, contentRef, triggerRef, dismissOnEscape, dismissOnOutsidePointer])
}
