import * as React from "react"
import { createPortal } from "react-dom"

import { CaretRightIcon, CheckIcon } from "@/components/icons"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { useDismissableLayer } from "@/components/hooks/use-dismissable-layer"
import {
	useFloatingPosition,
	type FloatingAlign,
	type FloatingSide
} from "@/components/hooks/use-floating-position"
import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { RadioIndicator } from "@/components/primitives/radio-indicator"
import { Slot } from "@/components/primitives/slot"
import { cn } from "@/app/shared/utils"

interface DropdownMenuContextValue {
	open: boolean
	setOpen: (open: boolean) => void
	triggerRef: React.RefObject<HTMLElement | null>
	menuId: string
	closeAll: () => void
}

const DropdownMenuContext = React.createContext<DropdownMenuContextValue | null>(null)

export interface DropdownMenuProps {
	open?: boolean
	defaultOpen?: boolean
	onOpenChange?: (open: boolean) => void
	modal?: boolean
	children?: React.ReactNode
}

export function DropdownMenu({ open, defaultOpen = false, onOpenChange, children }: DropdownMenuProps) {
	const [isOpen, setIsOpen] = useControllableState({
		value: open,
		defaultValue: defaultOpen,
		onChange: onOpenChange
	})
	const triggerRef = React.useRef<HTMLElement | null>(null)
	const menuId = React.useId()

	const closeAll = React.useCallback(() => {
		setIsOpen(false)
	}, [setIsOpen])

	const contextValue = React.useMemo<DropdownMenuContextValue>(
		() => ({ open: isOpen, setOpen: setIsOpen, triggerRef, menuId, closeAll }),
		[isOpen, setIsOpen, menuId, closeAll]
	)

	return <DropdownMenuContext.Provider value={contextValue}>{children}</DropdownMenuContext.Provider>
}

export function DropdownMenuPortal({
	children,
	container
}: {
	children?: React.ReactNode
	container?: HTMLElement | null
}) {
	if (typeof document === "undefined") return null
	return createPortal(children, container ?? document.body)
}

export interface DropdownMenuTriggerProps extends React.ComponentProps<"button"> {
	asChild?: boolean
}

export function DropdownMenuTrigger({ asChild = false, onClick, onKeyDown, ref, ...props }: DropdownMenuTriggerProps) {
	const ctx = React.useContext(DropdownMenuContext)

	const handleClick: React.MouseEventHandler<HTMLElement> = event => {
		onClick?.(event as React.MouseEvent<HTMLButtonElement>)
		if (!event.defaultPrevented && ctx) {
			ctx.setOpen(!ctx.open)
		}
	}

	const handleKeyDown: React.KeyboardEventHandler<HTMLElement> = event => {
		onKeyDown?.(event as React.KeyboardEvent<HTMLButtonElement>)
		if (!event.defaultPrevented && ctx && (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ")) {
			if (!ctx.open && event.key === "ArrowDown") {
				event.preventDefault()
				ctx.setOpen(true)
			}
		}
	}

	const sharedProps = {
		"data-slot": "dropdown-menu-trigger",
		"data-state": ctx?.open ? "open" : "closed",
		"aria-haspopup": "menu" as const,
		"aria-expanded": ctx?.open ?? false,
		"aria-controls": ctx?.open ? ctx.menuId : undefined,
		onClick: handleClick,
		onKeyDown: handleKeyDown
	}

	if (asChild) {
		return <Slot ref={mergeRefs(ctx?.triggerRef, ref)} {...sharedProps} {...props} />
	}

	return <button type="button" ref={mergeRefs(ctx?.triggerRef, ref)} {...sharedProps} {...props} />
}

function getMenuItems(container: HTMLElement | null): HTMLElement[] {
	if (!container) return []
	return Array.from(
		container.querySelectorAll<HTMLElement>(
			'[role="menuitem"]:not([data-disabled]), [role="menuitemcheckbox"]:not([data-disabled]), [role="menuitemradio"]:not([data-disabled])'
		)
	)
}

export interface DropdownMenuContentProps extends React.ComponentProps<"div"> {
	side?: FloatingSide
	align?: FloatingAlign
	sideOffset?: number
	alignOffset?: number
	collisionPadding?: number
}

export function DropdownMenuContent({
	className,
	side = "bottom",
	align = "center",
	sideOffset = 6,
	alignOffset = 0,
	collisionPadding = 8,
	style,
	onKeyDown,
	ref,
	...props
}: DropdownMenuContentProps) {
	const ctx = React.useContext(DropdownMenuContext)
	const contentRef = React.useRef<HTMLDivElement>(null)
	const open = Boolean(ctx?.open)

	const pos = useFloatingPosition({
		open,
		triggerRef: ctx?.triggerRef ?? { current: null },
		contentRef,
		side,
		align,
		sideOffset,
		alignOffset,
		collisionPadding
	})

	useDismissableLayer({
		open,
		onDismiss: () => {
			ctx?.setOpen(false)
			requestAnimationFrame(() => ctx?.triggerRef.current?.focus({ preventScroll: true }))
		},
		contentRef,
		triggerRef: ctx?.triggerRef,
		dismissOnEscape: true,
		dismissOnOutsidePointer: true
	})

	React.useEffect(() => {
		if (!open) return
		const rafId = requestAnimationFrame(() => {
			contentRef.current?.focus({ preventScroll: true })
		})
		return () => cancelAnimationFrame(rafId)
	}, [open])

	if (!open || !ctx || typeof document === "undefined") return null

	const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
		onKeyDown?.(event)
		if (event.defaultPrevented) return

		const items = getMenuItems(contentRef.current)
		if (items.length === 0) return

		const activeIdx = items.indexOf(document.activeElement as HTMLElement)
		if (event.key === "ArrowDown") {
			event.preventDefault()
			items[(activeIdx + 1) % items.length]?.focus()
		} else if (event.key === "ArrowUp") {
			event.preventDefault()
			items[(activeIdx - 1 + items.length) % items.length]?.focus()
		} else if (event.key === "Home") {
			event.preventDefault()
			items[0]?.focus()
		} else if (event.key === "End") {
			event.preventDefault()
			items[items.length - 1]?.focus()
		} else if (event.key === "Tab") {
			ctx.setOpen(false)
		}
	}

	return createPortal(
		<div
			id={ctx.menuId}
			role="menu"
			tabIndex={-1}
			ref={mergeRefs(contentRef, ref)}
			data-slot="dropdown-menu-content"
			data-state="open"
			data-side={pos.actualSide}
			onKeyDown={handleKeyDown}
			style={
				{
					position: "fixed",
					top: pos.y,
					left: pos.x,
					maxHeight: pos.maxHeight,
					visibility: pos.ready ? "visible" : "hidden",
					"--trigger-width": `${pos.triggerWidth}px`,
					...style
				} as React.CSSProperties
			}
			className={cn(
				"bg-surface-container-high text-on-surface m3-popover-enter shadow-m3-3 z-70 flex min-w-[10rem] flex-col gap-1 overflow-x-hidden overflow-y-auto rounded-[20px] p-2 outline-none",
				className
			)}
			{...props}
		/>,
		document.body
	)
}

export function DropdownMenuGroup({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div role="group" data-slot="dropdown-menu-group" className={cn("flex flex-col gap-1", className)} {...props} />
	)
}

export interface DropdownMenuItemProps extends Omit<React.ComponentProps<"div">, "onSelect"> {
	inset?: boolean
	variant?: "default" | "destructive"
	disabled?: boolean
	asChild?: boolean
	onSelect?: (event: Event) => void
}

export function DropdownMenuItem({
	className,
	inset,
	variant = "default",
	disabled = false,
	asChild = false,
	onClick,
	onSelect,
	onKeyDown,
	...props
}: DropdownMenuItemProps) {
	const ctx = React.useContext(DropdownMenuContext)

	const activate = () => {
		if (disabled) return
		const selectEvent = new CustomEvent("menu.select", { cancelable: true })
		onSelect?.(selectEvent)
		if (!selectEvent.defaultPrevented) {
			ctx?.closeAll()
		}
	}

	const handleClick: React.MouseEventHandler<HTMLDivElement> = event => {
		if (disabled) {
			event.preventDefault()
			return
		}
		onClick?.(event)
		if (!event.defaultPrevented) {
			activate()
		}
	}

	const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
		onKeyDown?.(event)
		if (!event.defaultPrevented && (event.key === "Enter" || event.key === " ")) {
			event.preventDefault()
			event.currentTarget.click()
		}
	}

	const classes = cn(
		"group/menu-item hover:bg-secondary-container hover:text-on-secondary-container focus:bg-secondary-container focus:text-on-secondary-container data-[variant=destructive]:text-error data-[variant=destructive]:hover:bg-error-container data-[variant=destructive]:hover:text-on-error-container data-[variant=destructive]:focus:bg-error-container data-[variant=destructive]:focus:text-on-error-container data-[variant=destructive]:*:[svg]:!text-current [&_svg:not([class*='text-'])]:text-on-surface-variant m3-effects-fast relative flex shrink-0 cursor-pointer items-center gap-2.5 rounded-full px-3 py-2 text-sm font-medium outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-9 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		className
	)

	const sharedProps = {
		role: "menuitem",
		tabIndex: disabled ? -1 : 0,
		"aria-disabled": disabled || undefined,
		"data-slot": "dropdown-menu-item",
		"data-inset": inset ? "" : undefined,
		"data-variant": variant,
		"data-disabled": disabled ? "" : undefined,
		className: classes,
		onClick: handleClick,
		onKeyDown: handleKeyDown
	}

	if (asChild) {
		return <Slot {...sharedProps} {...props} />
	}

	return <div {...sharedProps} {...props} />
}

export interface DropdownMenuCheckboxItemProps extends Omit<React.ComponentProps<"div">, "onSelect"> {
	checked?: boolean
	onCheckedChange?: (checked: boolean) => void
	disabled?: boolean
	onSelect?: (event: Event) => void
}

export function DropdownMenuCheckboxItem({
	className,
	children,
	checked = false,
	onCheckedChange,
	disabled = false,
	onClick,
	onSelect,
	onKeyDown,
	...props
}: DropdownMenuCheckboxItemProps) {
	const ctx = React.useContext(DropdownMenuContext)

	const handleClick: React.MouseEventHandler<HTMLDivElement> = event => {
		if (disabled) return
		onClick?.(event)
		const selectEvent = new CustomEvent("menu.select", { cancelable: true })
		onSelect?.(selectEvent)
		if (!event.defaultPrevented) {
			onCheckedChange?.(!checked)
			if (!selectEvent.defaultPrevented) {
				ctx?.closeAll()
			}
		}
	}

	const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
		onKeyDown?.(event)
		if (!event.defaultPrevented && (event.key === "Enter" || event.key === " ")) {
			event.preventDefault()
			event.currentTarget.click()
		}
	}

	return (
		<div
			role="menuitemcheckbox"
			aria-checked={checked}
			aria-disabled={disabled || undefined}
			tabIndex={disabled ? -1 : 0}
			data-slot="dropdown-menu-checkbox-item"
			data-state={checked ? "checked" : "unchecked"}
			data-disabled={disabled ? "" : undefined}
			onClick={handleClick}
			onKeyDown={handleKeyDown}
			className={cn(
				"group/menu-item hover:bg-secondary-container hover:text-on-secondary-container focus:bg-secondary-container focus:text-on-secondary-container m3-effects-fast relative flex shrink-0 cursor-pointer items-center gap-2 rounded-full py-2 pr-3 pl-9 text-sm font-medium outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
				className
			)}
			{...props}
		>
			<span className="pointer-events-none absolute left-3 flex size-4 items-center justify-center">
				{checked ? <CheckIcon weight="bold" className="size-3.5" /> : null}
			</span>
			{children}
		</div>
	)
}

interface DropdownRadioGroupContextValue {
	value: string | undefined
	onValueChange?: (value: string) => void
}

const DropdownRadioGroupContext = React.createContext<DropdownRadioGroupContextValue | null>(null)

export interface DropdownMenuRadioGroupProps extends React.ComponentProps<"div"> {
	value?: string
	onValueChange?: (value: string) => void
}

export function DropdownMenuRadioGroup({
	className,
	value,
	onValueChange,
	...props
}: DropdownMenuRadioGroupProps) {
	return (
		<DropdownRadioGroupContext.Provider value={{ value, onValueChange }}>
			<div
				role="group"
				data-slot="dropdown-menu-radio-group"
				className={cn("flex flex-col gap-1", className)}
				{...props}
			/>
		</DropdownRadioGroupContext.Provider>
	)
}

export interface DropdownMenuRadioItemProps extends Omit<React.ComponentProps<"div">, "onSelect"> {
	value: string
	disabled?: boolean
	onSelect?: (event: Event) => void
}

export function DropdownMenuRadioItem({
	className,
	children,
	value,
	disabled = false,
	onClick,
	onSelect,
	onKeyDown,
	...props
}: DropdownMenuRadioItemProps) {
	const menuCtx = React.useContext(DropdownMenuContext)
	const radioCtx = React.useContext(DropdownRadioGroupContext)
	const isChecked = radioCtx?.value === value

	const handleClick: React.MouseEventHandler<HTMLDivElement> = event => {
		if (disabled) return
		onClick?.(event)
		const selectEvent = new CustomEvent("menu.select", { cancelable: true })
		onSelect?.(selectEvent)
		if (!event.defaultPrevented) {
			radioCtx?.onValueChange?.(value)
			if (!selectEvent.defaultPrevented) {
				menuCtx?.closeAll()
			}
		}
	}

	const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
		onKeyDown?.(event)
		if (!event.defaultPrevented && (event.key === "Enter" || event.key === " ")) {
			event.preventDefault()
			event.currentTarget.click()
		}
	}

	return (
		<div
			role="menuitemradio"
			aria-checked={isChecked}
			aria-disabled={disabled || undefined}
			tabIndex={disabled ? -1 : 0}
			data-slot="dropdown-menu-radio-item"
			data-state={isChecked ? "checked" : "unchecked"}
			data-disabled={disabled ? "" : undefined}
			onClick={handleClick}
			onKeyDown={handleKeyDown}
			className={cn(
				"group/menu-item hover:bg-secondary-container hover:text-on-secondary-container focus:bg-secondary-container focus:text-on-secondary-container data-[state=checked]:font-semibold m3-effects-fast relative flex shrink-0 cursor-pointer items-center justify-between gap-2.5 rounded-full px-3.5 py-2 text-sm font-medium outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
				className
			)}
			{...props}
		>
			<span className="flex min-w-0 flex-1 items-center gap-2 truncate">{children}</span>
			<RadioIndicator selected={isChecked} />
		</div>
	)
}

export function DropdownMenuLabel({
	className,
	inset,
	...props
}: React.ComponentProps<"div"> & { inset?: boolean }) {
	return (
		<div
			data-slot="dropdown-menu-label"
			data-inset={inset ? "" : undefined}
			className={cn(
				"font-display text-on-surface-variant px-3 py-1.5 text-xs font-semibold data-[inset]:pl-9",
				className
			)}
			{...props}
		/>
	)
}

export function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			role="separator"
			data-slot="dropdown-menu-separator"
			className={cn("bg-outline-variant/60 mx-2 my-1 h-px shrink-0", className)}
			{...props}
		/>
	)
}

export function DropdownMenuShortcut({ className, ...props }: React.ComponentProps<"span">) {
	return (
		<span
			data-slot="dropdown-menu-shortcut"
			className={cn("text-on-surface-variant ml-auto text-xs tracking-widest", className)}
			{...props}
		/>
	)
}

interface DropdownSubContextValue {
	open: boolean
	setOpen: (open: boolean) => void
	triggerRef: React.RefObject<HTMLDivElement | null>
}

const DropdownSubContext = React.createContext<DropdownSubContextValue | null>(null)

export interface DropdownMenuSubProps {
	open?: boolean
	defaultOpen?: boolean
	onOpenChange?: (open: boolean) => void
	children?: React.ReactNode
}

export function DropdownMenuSub({ open, defaultOpen = false, onOpenChange, children }: DropdownMenuSubProps) {
	const [isOpen, setIsOpen] = useControllableState({
		value: open,
		defaultValue: defaultOpen,
		onChange: onOpenChange
	})
	const triggerRef = React.useRef<HTMLDivElement | null>(null)

	const contextValue = React.useMemo<DropdownSubContextValue>(
		() => ({ open: isOpen, setOpen: setIsOpen, triggerRef }),
		[isOpen, setIsOpen]
	)

	return <DropdownSubContext.Provider value={contextValue}>{children}</DropdownSubContext.Provider>
}

export function DropdownMenuSubTrigger({
	className,
	inset,
	children,
	onClick,
	onPointerEnter,
	onKeyDown,
	ref,
	...props
}: React.ComponentProps<"div"> & { inset?: boolean }) {
	const subCtx = React.useContext(DropdownSubContext)

	return (
		<div
			role="menuitem"
			aria-haspopup="menu"
			aria-expanded={subCtx?.open ?? false}
			tabIndex={0}
			ref={mergeRefs(subCtx?.triggerRef, ref)}
			data-slot="dropdown-menu-sub-trigger"
			data-state={subCtx?.open ? "open" : "closed"}
			data-inset={inset ? "" : undefined}
			onClick={event => {
				onClick?.(event)
				if (!event.defaultPrevented && subCtx) subCtx.setOpen(!subCtx.open)
			}}
			onPointerEnter={event => {
				onPointerEnter?.(event)
				if (event.pointerType !== "touch") subCtx?.setOpen(true)
			}}
			onKeyDown={event => {
				onKeyDown?.(event)
				if (event.key === "ArrowRight" || event.key === "Enter" || event.key === " ") {
					event.preventDefault()
					subCtx?.setOpen(true)
				}
			}}
			className={cn(
				"hover:bg-secondary-container hover:text-on-secondary-container focus:bg-secondary-container focus:text-on-secondary-container data-[state=open]:bg-secondary-container data-[state=open]:text-on-secondary-container flex shrink-0 cursor-pointer items-center rounded-full px-3 py-2 text-sm font-medium outline-none select-none data-[inset]:pl-9",
				className
			)}
			{...props}
		>
			{children}
			<CaretRightIcon weight="bold" className="ml-auto size-3.5" />
		</div>
	)
}

export function DropdownMenuSubContent({
	className,
	style,
	ref,
	...props
}: React.ComponentProps<"div">) {
	const subCtx = React.useContext(DropdownSubContext)
	const contentRef = React.useRef<HTMLDivElement>(null)
	const open = Boolean(subCtx?.open)

	const pos = useFloatingPosition({
		open,
		triggerRef: subCtx?.triggerRef ?? { current: null },
		contentRef,
		side: "right",
		align: "start",
		sideOffset: 6,
		collisionPadding: 8
	})

	useDismissableLayer({
		open,
		onDismiss: () => subCtx?.setOpen(false),
		contentRef,
		triggerRef: subCtx?.triggerRef,
		dismissOnEscape: true,
		dismissOnOutsidePointer: true
	})

	if (!open || typeof document === "undefined") return null

	return createPortal(
		<div
			role="menu"
			ref={mergeRefs(contentRef, ref)}
			data-slot="dropdown-menu-sub-content"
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
				"bg-surface-container-high text-on-surface m3-popover-enter shadow-m3-3 z-70 flex min-w-[10rem] flex-col gap-1 overflow-hidden rounded-[20px] p-2 outline-none",
				className
			)}
			{...props}
		/>,
		document.body
	)
}
