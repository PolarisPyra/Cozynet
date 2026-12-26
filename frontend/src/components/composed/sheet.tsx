import * as React from "react"
import { createPortal } from "react-dom"

import { XIcon } from "@phosphor-icons/react"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { useDismissableLayer } from "@/components/hooks/use-dismissable-layer"
import { useFocusTrap } from "@/components/hooks/use-focus-trap"
import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { Slot } from "@/components/primitives/slot"
import { cn } from "@/app/shared/utils"

interface SheetContextValue {
	open: boolean
	setOpen: (open: boolean) => void
	titleId: string
	descriptionId: string
}

const SheetContext = React.createContext<SheetContextValue | null>(null)

export interface SheetProps {
	open?: boolean
	defaultOpen?: boolean
	onOpenChange?: (open: boolean) => void
	children?: React.ReactNode
}

export function Sheet({ open, defaultOpen = false, onOpenChange, children }: SheetProps) {
	const [isOpen, setIsOpen] = useControllableState({
		value: open,
		defaultValue: defaultOpen,
		onChange: onOpenChange
	})
	const baseId = React.useId()

	return (
		<SheetContext.Provider
			value={{
				open: isOpen,
				setOpen: setIsOpen,
				titleId: `${baseId}-title`,
				descriptionId: `${baseId}-description`
			}}
		>
			{children}
		</SheetContext.Provider>
	)
}

export interface SheetTriggerProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function SheetTrigger({ asChild = false, onClick, ...props }: SheetTriggerProps) {
	const ctx = React.useContext(SheetContext)
	const handleClick: React.MouseEventHandler<HTMLElement> = event => {
		onClick?.(event as React.MouseEvent<HTMLButtonElement>)
		if (!event.defaultPrevented) {
			ctx?.setOpen(true)
		}
	}

	if (asChild) {
		return <Slot data-slot="sheet-trigger" onClick={handleClick} {...props} />
	}

	return <button type="button" data-slot="sheet-trigger" onClick={handleClick} {...props} />
}

export interface SheetCloseProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function SheetClose({ asChild = false, onClick, ...props }: SheetCloseProps) {
	const ctx = React.useContext(SheetContext)
	const handleClick: React.MouseEventHandler<HTMLElement> = event => {
		onClick?.(event as React.MouseEvent<HTMLButtonElement>)
		if (!event.defaultPrevented) {
			ctx?.setOpen(false)
		}
	}

	if (asChild) {
		return <Slot data-slot="sheet-close" onClick={handleClick} {...props} />
	}

	return <button type="button" data-slot="sheet-close" onClick={handleClick} {...props} />
}

export function SheetPortal({
	children,
	container
}: {
	children?: React.ReactNode
	container?: HTMLElement | null
}) {
	const ctx = React.useContext(SheetContext)
	if (!ctx?.open || typeof document === "undefined") return null
	return createPortal(children, container ?? document.body)
}

export function SheetOverlay({ className, onClick, ...props }: React.ComponentProps<"div">) {
	const ctx = React.useContext(SheetContext)
	return (
		<div
			data-slot="sheet-overlay"
			data-state={ctx?.open ? "open" : "closed"}
			onClick={event => {
				onClick?.(event)
				if (!event.defaultPrevented && event.target === event.currentTarget) {
					ctx?.setOpen(false)
				}
			}}
			className={cn("fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]", className)}
			{...props}
		/>
	)
}

export interface SheetContentProps extends React.ComponentProps<"div"> {
	side?: "top" | "right" | "bottom" | "left"
}

export function SheetContent({ className, children, side = "right", ref, ...props }: SheetContentProps) {
	const ctx = React.useContext(SheetContext)
	const contentRef = React.useRef<HTMLDivElement>(null)
	const open = Boolean(ctx?.open)

	useFocusTrap({
		active: open,
		containerRef: contentRef,
		lockScroll: true
	})

	useDismissableLayer({
		open,
		onDismiss: () => ctx?.setOpen(false),
		contentRef,
		dismissOnEscape: true,
		dismissOnOutsidePointer: false
	})

	if (!open) return null

	return (
		<SheetPortal>
			<SheetOverlay />
			<div
				ref={mergeRefs(contentRef, ref)}
				role="dialog"
				aria-modal="true"
				aria-labelledby={ctx?.titleId}
				aria-describedby={ctx?.descriptionId}
				tabIndex={-1}
				data-slot="sheet-content"
				data-side={side}
				data-state="open"
				className={cn(
					"bg-surface-container-low text-on-surface shadow-m3-4 fixed z-50 flex flex-col gap-4 focus:outline-none",
					side === "right" &&
						"top-0 right-0 bottom-auto h-[var(--visual-viewport-height,100svh)] max-h-[var(--visual-viewport-height,100svh)] w-3/4 overflow-hidden rounded-l-[28px] sm:max-w-sm",
					side === "left" &&
						"top-0 bottom-auto left-0 h-[var(--visual-viewport-height,100svh)] max-h-[var(--visual-viewport-height,100svh)] w-3/4 overflow-hidden rounded-r-[28px] sm:max-w-sm",
					side === "top" && "inset-x-0 top-0 h-auto rounded-b-[28px]",
					side === "bottom" && "inset-x-0 bottom-0 h-auto rounded-t-[28px]",
					className
				)}
				{...props}
			>
				{children}
				<SheetClose
					aria-label="Close"
					className="m3-spring-fast bg-surface-container-high text-on-surface-variant hover:bg-secondary-container hover:text-on-secondary-container focus-visible:ring-primary/60 absolute top-4 right-4 flex size-9 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 disabled:pointer-events-none"
				>
					<XIcon className="size-[18px]" />
					<span className="sr-only">Close</span>
				</SheetClose>
			</div>
		</SheetPortal>
	)
}

export function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
	return <div data-slot="sheet-header" className={cn("flex flex-col gap-1.5 p-5", className)} {...props} />
}

export function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
	return <div data-slot="sheet-footer" className={cn("mt-auto flex flex-col gap-2 p-5", className)} {...props} />
}

export function SheetTitle({ className, ...props }: React.ComponentProps<"h2">) {
	const ctx = React.useContext(SheetContext)
	return (
		<h2
			id={ctx?.titleId}
			data-slot="sheet-title"
			className={cn("font-display text-on-surface text-lg font-bold tracking-tight", className)}
			{...props}
		/>
	)
}

export function SheetDescription({ className, ...props }: React.ComponentProps<"p">) {
	const ctx = React.useContext(SheetContext)
	return (
		<p
			id={ctx?.descriptionId}
			data-slot="sheet-description"
			className={cn("text-on-surface-variant text-sm", className)}
			{...props}
		/>
	)
}
