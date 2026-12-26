import * as React from "react"
import { createPortal } from "react-dom"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { useDismissableLayer } from "@/components/hooks/use-dismissable-layer"
import { useFocusTrap } from "@/components/hooks/use-focus-trap"
import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { buttonVariants } from "@/components/primitives/button"
import { Slot } from "@/components/primitives/slot"
import { cn } from "@/app/shared/utils"

interface AlertDialogContextValue {
	open: boolean
	setOpen: (open: boolean) => void
	titleId: string
	descriptionId: string
}

const AlertDialogContext = React.createContext<AlertDialogContextValue | null>(null)

export interface AlertDialogProps {
	open?: boolean
	defaultOpen?: boolean
	onOpenChange?: (open: boolean) => void
	children?: React.ReactNode
}

export function AlertDialog({ open, defaultOpen = false, onOpenChange, children }: AlertDialogProps) {
	const [isOpen, setIsOpen] = useControllableState({
		value: open,
		defaultValue: defaultOpen,
		onChange: onOpenChange
	})
	const baseId = React.useId()

	return (
		<AlertDialogContext.Provider
			value={{
				open: isOpen,
				setOpen: setIsOpen,
				titleId: `${baseId}-title`,
				descriptionId: `${baseId}-description`
			}}
		>
			{children}
		</AlertDialogContext.Provider>
	)
}

export interface AlertDialogTriggerProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function AlertDialogTrigger({ asChild = false, onClick, ...props }: AlertDialogTriggerProps) {
	const ctx = React.useContext(AlertDialogContext)
	const handleClick: React.MouseEventHandler<HTMLElement> = event => {
		onClick?.(event as React.MouseEvent<HTMLButtonElement>)
		if (!event.defaultPrevented) {
			ctx?.setOpen(true)
		}
	}

	if (asChild) {
		return <Slot data-slot="alert-dialog-trigger" onClick={handleClick} {...props} />
	}

	return <button type="button" data-slot="alert-dialog-trigger" onClick={handleClick} {...props} />
}

export function AlertDialogPortal({
	children,
	container
}: {
	children?: React.ReactNode
	container?: HTMLElement | null
}) {
	const ctx = React.useContext(AlertDialogContext)
	if (!ctx?.open || typeof document === "undefined") return null
	return createPortal(children, container ?? document.body)
}

export function AlertDialogOverlay({ className, ...props }: React.ComponentProps<"div">) {
	const ctx = React.useContext(AlertDialogContext)
	return (
		<div
			data-slot="alert-dialog-overlay"
			data-state={ctx?.open ? "open" : "closed"}
			className={cn("m3-overlay-enter fixed inset-0 z-60 bg-black/50 backdrop-blur-[2px]", className)}
			{...props}
		/>
	)
}

export function AlertDialogContent({ className, ref, ...props }: React.ComponentProps<"div">) {
	const ctx = React.useContext(AlertDialogContext)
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
		<AlertDialogPortal>
			<AlertDialogOverlay />
			<div
				ref={mergeRefs(contentRef, ref)}
				role="alertdialog"
				aria-modal="true"
				aria-labelledby={ctx?.titleId}
				aria-describedby={ctx?.descriptionId}
				tabIndex={-1}
				data-slot="alert-dialog-content"
				data-state="open"
				className={cn(
					"bg-surface-container-high text-on-surface m3-dialog-enter shadow-m3-4 fixed top-1/2 left-1/2 z-60 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-5 rounded-[28px] p-6 focus:outline-none sm:max-w-lg sm:p-7",
					className
				)}
				{...props}
			/>
		</AlertDialogPortal>
	)
}

export function AlertDialogHeader({ className, ...props }: React.ComponentProps<"div">) {
	return <div data-slot="alert-dialog-header" className={cn("flex flex-col gap-2 text-left", className)} {...props} />
}

export function AlertDialogFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-dialog-footer"
			className={cn("flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end", className)}
			{...props}
		/>
	)
}

export function AlertDialogTitle({ className, ...props }: React.ComponentProps<"h2">) {
	const ctx = React.useContext(AlertDialogContext)
	return (
		<h2
			id={ctx?.titleId}
			data-slot="alert-dialog-title"
			className={cn("font-display text-on-surface text-xl leading-snug font-bold tracking-tight", className)}
			{...props}
		/>
	)
}

export function AlertDialogDescription({ className, ...props }: React.ComponentProps<"p">) {
	const ctx = React.useContext(AlertDialogContext)
	return (
		<p
			id={ctx?.descriptionId}
			data-slot="alert-dialog-description"
			className={cn("text-on-surface-variant text-sm leading-relaxed", className)}
			{...props}
		/>
	)
}

export interface AlertDialogActionProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function AlertDialogAction({ asChild = false, className, onClick, ...props }: AlertDialogActionProps) {
	const ctx = React.useContext(AlertDialogContext)
	const handleClick: React.MouseEventHandler<HTMLElement> = event => {
		onClick?.(event as React.MouseEvent<HTMLButtonElement>)
		if (!event.defaultPrevented) {
			ctx?.setOpen(false)
		}
	}

	if (asChild) {
		return <Slot className={cn(buttonVariants(), className)} onClick={handleClick} {...props} />
	}

	return <button type="button" className={cn(buttonVariants(), className)} onClick={handleClick} {...props} />
}

export interface AlertDialogCancelProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function AlertDialogCancel({ asChild = false, className, onClick, ...props }: AlertDialogCancelProps) {
	const ctx = React.useContext(AlertDialogContext)
	const handleClick: React.MouseEventHandler<HTMLElement> = event => {
		onClick?.(event as React.MouseEvent<HTMLButtonElement>)
		if (!event.defaultPrevented) {
			ctx?.setOpen(false)
		}
	}

	if (asChild) {
		return <Slot className={cn(buttonVariants({ variant: "tonal" }), className)} onClick={handleClick} {...props} />
	}

	return (
		<button
			type="button"
			className={cn(buttonVariants({ variant: "tonal" }), className)}
			onClick={handleClick}
			{...props}
		/>
	)
}
