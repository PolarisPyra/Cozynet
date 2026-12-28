import * as React from "react"
import { createPortal } from "react-dom"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { useDismissableLayer } from "@/components/hooks/use-dismissable-layer"
import {
	useFloatingPosition,
	type FloatingAlign,
	type FloatingSide
} from "@/components/hooks/use-floating-position"
import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { Slot } from "@/components/primitives/slot"
import { cn } from "@/app/shared/utils"

interface PopoverContextValue {
	open: boolean
	setOpen: (open: boolean) => void
	triggerRef: React.RefObject<HTMLElement | null>
	anchorRef: React.RefObject<HTMLElement | null>
	contentId: string
}

const PopoverContext = React.createContext<PopoverContextValue | null>(null)

export interface PopoverProps {
	open?: boolean
	defaultOpen?: boolean
	onOpenChange?: (open: boolean) => void
	modal?: boolean
	children?: React.ReactNode
}

export function Popover({ open, defaultOpen = false, onOpenChange, children }: PopoverProps) {
	const [isOpen, setIsOpen] = useControllableState({
		value: open,
		defaultValue: defaultOpen,
		onChange: onOpenChange
	})
	const triggerRef = React.useRef<HTMLElement | null>(null)
	const anchorRef = React.useRef<HTMLElement | null>(null)
	const contentId = React.useId()

	const contextValue = React.useMemo<PopoverContextValue>(
		() => ({ open: isOpen, setOpen: setIsOpen, triggerRef, anchorRef, contentId }),
		[isOpen, setIsOpen, contentId]
	)

	return <PopoverContext.Provider value={contextValue}>{children}</PopoverContext.Provider>
}

export interface PopoverTriggerProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function PopoverTrigger({ asChild = false, onClick, ref, ...props }: PopoverTriggerProps) {
	const ctx = React.useContext(PopoverContext)

	const handleClick: React.MouseEventHandler<HTMLElement> = event => {
		onClick?.(event as React.MouseEvent<HTMLButtonElement>)
		if (!event.defaultPrevented && ctx) {
			ctx.setOpen(!ctx.open)
		}
	}

	const sharedProps = {
		"data-slot": "popover-trigger",
		"data-state": ctx?.open ? "open" : "closed",
		"aria-expanded": ctx?.open ?? false,
		"aria-controls": ctx?.open ? ctx.contentId : undefined,
		onClick: handleClick
	}

	if (asChild) {
		return <Slot ref={mergeRefs(ctx?.triggerRef, ref)} {...sharedProps} {...props} />
	}

	return <button type="button" ref={mergeRefs(ctx?.triggerRef, ref)} {...sharedProps} {...props} />
}

export interface PopoverAnchorProps extends React.ComponentProps<"div"> {
	asChild?: boolean
}

export function PopoverAnchor({ asChild = false, ref, ...props }: PopoverAnchorProps) {
	const ctx = React.useContext(PopoverContext)
	const mergedRef = mergeRefs(ctx?.anchorRef, ref)

	if (asChild) {
		return <Slot data-slot="popover-anchor" ref={mergedRef} {...props} />
	}

	return <div data-slot="popover-anchor" ref={mergedRef} {...props} />
}

export interface PopoverContentProps extends React.ComponentProps<"div"> {
	side?: FloatingSide
	align?: FloatingAlign
	sideOffset?: number
	alignOffset?: number
	collisionPadding?: number
	container?: HTMLElement | null
}

export function PopoverContent({
	className,
	side = "bottom",
	align = "center",
	sideOffset = 6,
	alignOffset = 0,
	collisionPadding = 8,
	container,
	style,
	ref,
	...props
}: PopoverContentProps) {
	const ctx = React.useContext(PopoverContext)
	const contentRef = React.useRef<HTMLDivElement>(null)
	const open = Boolean(ctx?.open)

	const anchorRef = ctx?.anchorRef
	const triggerRef = ctx?.triggerRef

	const anchorElementRef = React.useMemo(
		() => ({
			get current() {
				return anchorRef?.current ?? triggerRef?.current ?? null
			}
		}),
		[anchorRef, triggerRef]
	)

	const pos = useFloatingPosition({
		open,
		triggerRef: anchorElementRef,
		contentRef,
		side,
		align,
		sideOffset,
		alignOffset,
		collisionPadding
	})

	useDismissableLayer({
		open,
		onDismiss: () => ctx?.setOpen(false),
		contentRef,
		triggerRef: ctx?.triggerRef,
		dismissOnEscape: true,
		dismissOnOutsidePointer: true
	})

	if (!open || typeof document === "undefined") return null

	return createPortal(
		<div
			id={ctx?.contentId}
			ref={mergeRefs(contentRef, ref)}
			data-slot="popover-content"
			data-state="open"
			data-side={pos.actualSide}
			style={
				{
					position: "fixed",
					top: pos.y,
					left: pos.x,
					visibility: pos.ready ? "visible" : "hidden",
					"--trigger-width": `${pos.triggerWidth}px`,
					"--available-height": `${pos.maxHeight}px`,
					...style
				} as React.CSSProperties
			}
			className={cn(
				"bg-surface-container-high text-on-surface m3-popover-enter shadow-m3-3 z-50 w-72 rounded-[24px] p-4 outline-none",
				className
			)}
			{...props}
		/>,
		container ?? document.body
	)
}
