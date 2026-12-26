import * as React from "react"
import { createPortal } from "react-dom"

import { XIcon } from "@phosphor-icons/react"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { useDismissableLayer } from "@/components/hooks/use-dismissable-layer"
import { useFocusTrap } from "@/components/hooks/use-focus-trap"
import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { Slot } from "@/components/primitives/slot"
import { cn } from "@/app/shared/utils"

interface DialogContextValue {
	open: boolean
	setOpen: (open: boolean) => void
	titleId: string
	descriptionId: string
	modal: boolean
}

const DialogContext = React.createContext<DialogContextValue | null>(null)

export interface DialogProps {
	open?: boolean
	defaultOpen?: boolean
	onOpenChange?: (open: boolean) => void
	modal?: boolean
	children?: React.ReactNode
}

export function Dialog({ open, defaultOpen = false, onOpenChange, modal = true, children }: DialogProps) {
	const [isOpen, setIsOpen] = useControllableState({
		value: open,
		defaultValue: defaultOpen,
		onChange: onOpenChange
	})
	const baseId = React.useId()

	return (
		<DialogContext.Provider
			value={{
				open: isOpen,
				setOpen: setIsOpen,
				titleId: `${baseId}-title`,
				descriptionId: `${baseId}-description`,
				modal
			}}
		>
			{children}
		</DialogContext.Provider>
	)
}

export interface DialogTriggerProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function DialogTrigger({ asChild = false, onClick, ...props }: DialogTriggerProps) {
	const ctx = React.useContext(DialogContext)
	const handleClick: React.MouseEventHandler<HTMLElement> = event => {
		onClick?.(event as React.MouseEvent<HTMLButtonElement>)
		if (!event.defaultPrevented) {
			ctx?.setOpen(true)
		}
	}

	if (asChild) {
		return <Slot data-slot="dialog-trigger" onClick={handleClick} {...props} />
	}

	return <button type="button" data-slot="dialog-trigger" onClick={handleClick} {...props} />
}

export function DialogPortal({
	children,
	container
}: {
	children?: React.ReactNode
	container?: HTMLElement | null
}) {
	const ctx = React.useContext(DialogContext)
	if (!ctx?.open || typeof document === "undefined") return null
	return createPortal(children, container ?? document.body)
}

export interface DialogCloseProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function DialogClose({ asChild = false, onClick, ...props }: DialogCloseProps) {
	const ctx = React.useContext(DialogContext)
	const handleClick: React.MouseEventHandler<HTMLElement> = event => {
		onClick?.(event as React.MouseEvent<HTMLButtonElement>)
		if (!event.defaultPrevented) {
			ctx?.setOpen(false)
		}
	}

	if (asChild) {
		return <Slot data-slot="dialog-close" onClick={handleClick} {...props} />
	}

	return <button type="button" data-slot="dialog-close" onClick={handleClick} {...props} />
}

export function DialogOverlay({ className, onClick, ...props }: React.ComponentProps<"div">) {
	const ctx = React.useContext(DialogContext)
	return (
		<div
			data-slot="dialog-overlay"
			data-state={ctx?.open ? "open" : "closed"}
			onClick={event => {
				onClick?.(event)
				if (!event.defaultPrevented && event.target === event.currentTarget) {
					ctx?.setOpen(false)
				}
			}}
			className={cn(
				"m3-overlay-enter fixed inset-0 z-60 bg-black/50 backdrop-blur-[2px]",
				className
			)}
			{...props}
		/>
	)
}

export interface DialogContentProps extends React.ComponentProps<"div"> {
	showCloseButton?: boolean
	onInteractOutside?: (event: Event) => void
	onEscapeKeyDown?: (event: KeyboardEvent) => void
	onOpenAutoFocus?: (event: Event) => void
}

export function DialogContent({
	className,
	children,
	showCloseButton = true,
	onInteractOutside,
	onEscapeKeyDown,
	onOpenAutoFocus,
	ref,
	...props
}: DialogContentProps) {
	const ctx = React.useContext(DialogContext)
	const contentRef = React.useRef<HTMLDivElement>(null)
	const open = Boolean(ctx?.open)

	const autoFocus = React.useMemo(() => {
		if (!onOpenAutoFocus || !open) return true
		const focusEvent = new CustomEvent("dialog.openAutoFocus", { cancelable: true })
		onOpenAutoFocus(focusEvent)
		return !focusEvent.defaultPrevented
	}, [onOpenAutoFocus, open])

	useFocusTrap({
		active: open,
		containerRef: contentRef,
		lockScroll: ctx?.modal ?? true,
		autoFocus
	})

	useDismissableLayer({
		open,
		onDismiss: () => {
			if (onEscapeKeyDown) {
				const escEvent = new KeyboardEvent("keydown", { key: "Escape", cancelable: true })
				onEscapeKeyDown(escEvent)
				if (escEvent.defaultPrevented) return
			}
			ctx?.setOpen(false)
		},
		contentRef,
		dismissOnEscape: true,
		dismissOnOutsidePointer: false
	})

	if (!open) return null

	return (
		<DialogPortal>
			<DialogOverlay
				onClick={event => {
					if (event.target !== event.currentTarget) return
					if (onInteractOutside) {
						const outsideEvent = new CustomEvent("dialog.interactOutside", { cancelable: true })
						onInteractOutside(outsideEvent)
						if (outsideEvent.defaultPrevented) {
							event.preventDefault()
						}
					}
				}}
			/>
			<div
				ref={mergeRefs(contentRef, ref)}
				role="dialog"
				aria-modal={ctx?.modal ?? true}
				aria-labelledby={ctx?.titleId}
				aria-describedby={ctx?.descriptionId}
				tabIndex={-1}
				data-slot="dialog-content"
				data-state="open"
				className={cn(
					"bg-surface-container-high text-on-surface m3-dialog-enter shadow-m3-4 fixed top-1/2 left-1/2 z-60 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-5 rounded-[28px] p-6 focus:outline-none sm:max-w-lg sm:p-7",
					className
				)}
				{...props}
			>
				{children}
				{showCloseButton && (
					<DialogClose
						aria-label="Close"
						className="m3-spring-fast text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface focus-visible:ring-primary/60 absolute top-5 right-5 flex size-9 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
					>
						<XIcon />
						<span className="sr-only">Close</span>
					</DialogClose>
				)}
			</div>
		</DialogPortal>
	)
}

export function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
	return <div data-slot="dialog-header" className={cn("flex flex-col gap-1.5 text-left", className)} {...props} />
}

export function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="dialog-footer"
			className={cn("flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end", className)}
			{...props}
		/>
	)
}

export function DialogTitle({ className, ...props }: React.ComponentProps<"h2">) {
	const ctx = React.useContext(DialogContext)
	return (
		<h2
			id={ctx?.titleId}
			data-slot="dialog-title"
			className={cn("font-display text-on-surface text-xl leading-snug font-bold tracking-tight", className)}
			{...props}
		/>
	)
}

export function DialogDescription({ className, ...props }: React.ComponentProps<"p">) {
	const ctx = React.useContext(DialogContext)
	return (
		<p
			id={ctx?.descriptionId}
			data-slot="dialog-description"
			className={cn("text-on-surface-variant text-sm leading-relaxed", className)}
			{...props}
		/>
	)
}
