import * as React from "react"
import { createPortal } from "react-dom"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import {
	useFloatingPosition,
	type FloatingAlign,
	type FloatingSide
} from "@/components/hooks/use-floating-position"
import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { Slot } from "@/components/primitives/slot"
import { cn } from "@/app/shared/utils"

interface TooltipProviderContextValue {
	delayDuration: number
}

const TooltipProviderContext = React.createContext<TooltipProviderContextValue>({
	delayDuration: 200
})

export interface TooltipProviderProps {
	delayDuration?: number
	children?: React.ReactNode
}

export function TooltipProvider({ delayDuration = 200, children }: TooltipProviderProps) {
	return (
		<TooltipProviderContext.Provider value={{ delayDuration }}>
			{children}
		</TooltipProviderContext.Provider>
	)
}

interface TooltipContextValue {
	open: boolean
	openWithDelay: () => void
	openImmediate: () => void
	close: () => void
	triggerRef: React.RefObject<HTMLElement | null>
	tooltipId: string
}

const TooltipContext = React.createContext<TooltipContextValue | null>(null)

export interface TooltipProps {
	open?: boolean
	defaultOpen?: boolean
	onOpenChange?: (open: boolean) => void
	delayDuration?: number
	children?: React.ReactNode
}

export function Tooltip({ open, defaultOpen = false, onOpenChange, delayDuration, children }: TooltipProps) {
	const provider = React.useContext(TooltipProviderContext)
	const delay = delayDuration ?? provider.delayDuration
	const [isOpen, setIsOpen] = useControllableState({
		value: open,
		defaultValue: defaultOpen,
		onChange: onOpenChange
	})
	const triggerRef = React.useRef<HTMLElement | null>(null)
	const timerRef = React.useRef<number | null>(null)
	const tooltipId = React.useId()

	const clearTimer = React.useCallback(() => {
		if (timerRef.current !== null) {
			window.clearTimeout(timerRef.current)
			timerRef.current = null
		}
	}, [])

	React.useEffect(() => clearTimer, [clearTimer])

	const openWithDelay = React.useCallback(() => {
		clearTimer()
		if (delay <= 0) {
			setIsOpen(true)
			return
		}
		timerRef.current = window.setTimeout(() => {
			timerRef.current = null
			setIsOpen(true)
		}, delay)
	}, [clearTimer, delay, setIsOpen])

	const openImmediate = React.useCallback(() => {
		clearTimer()
		setIsOpen(true)
	}, [clearTimer, setIsOpen])

	const close = React.useCallback(() => {
		clearTimer()
		setIsOpen(false)
	}, [clearTimer, setIsOpen])

	return (
		<TooltipContext.Provider value={{ open: isOpen, openWithDelay, openImmediate, close, triggerRef, tooltipId }}>
			{children}
		</TooltipContext.Provider>
	)
}

export interface TooltipTriggerProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function TooltipTrigger({
	asChild = false,
	onPointerEnter,
	onPointerLeave,
	onFocus,
	onBlur,
	onPointerDown,
	ref,
	...props
}: TooltipTriggerProps) {
	const ctx = React.useContext(TooltipContext)

	const sharedProps = {
		"data-slot": "tooltip-trigger",
		"aria-describedby": ctx?.open ? ctx.tooltipId : undefined,
		onPointerEnter: (event: React.PointerEvent<HTMLElement>) => {
			onPointerEnter?.(event as React.PointerEvent<HTMLButtonElement>)
			if (event.pointerType !== "touch") ctx?.openWithDelay()
		},
		onPointerLeave: (event: React.PointerEvent<HTMLElement>) => {
			onPointerLeave?.(event as React.PointerEvent<HTMLButtonElement>)
			ctx?.close()
		},
		onFocus: (event: React.FocusEvent<HTMLElement>) => {
			onFocus?.(event as React.FocusEvent<HTMLButtonElement>)
			ctx?.openImmediate()
		},
		onBlur: (event: React.FocusEvent<HTMLElement>) => {
			onBlur?.(event as React.FocusEvent<HTMLButtonElement>)
			ctx?.close()
		},
		onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
			onPointerDown?.(event as React.PointerEvent<HTMLButtonElement>)
			ctx?.close()
		}
	}

	if (asChild) {
		return <Slot ref={mergeRefs(ctx?.triggerRef, ref)} {...sharedProps} {...props} />
	}

	return <button type="button" ref={mergeRefs(ctx?.triggerRef, ref)} {...sharedProps} {...props} />
}

export interface TooltipContentProps extends React.ComponentProps<"div"> {
	side?: FloatingSide
	align?: FloatingAlign
	sideOffset?: number
}

export function TooltipContent({
	className,
	side = "top",
	align = "center",
	sideOffset = 6,
	hidden,
	children,
	style,
	ref,
	...props
}: TooltipContentProps) {
	const ctx = React.useContext(TooltipContext)
	const contentRef = React.useRef<HTMLDivElement>(null)
	const open = Boolean(ctx?.open && !hidden)

	const pos = useFloatingPosition({
		open,
		triggerRef: ctx?.triggerRef ?? { current: null },
		contentRef,
		side,
		align,
		sideOffset,
		collisionPadding: 8
	})

	if (!open || typeof document === "undefined") return null

	return createPortal(
		<div
			id={ctx?.tooltipId}
			role="tooltip"
			ref={mergeRefs(contentRef, ref)}
			data-slot="tooltip-content"
			data-state="open"
			data-side={pos.actualSide}
			style={{
				position: "fixed",
				top: pos.y,
				left: pos.x,
				visibility: pos.ready ? "visible" : "hidden",
				...style
			}}
			className={cn(
				"bg-inverse-surface text-inverse-on-surface m3-tooltip-enter shadow-m3-2 pointer-events-none z-70 w-fit max-w-xs rounded-[10px] px-3 py-1.5 text-xs font-medium text-balance",
				className
			)}
			{...props}
		>
			{children}
		</div>,
		document.body
	)
}
