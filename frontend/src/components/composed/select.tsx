import * as React from "react"
import { createPortal } from "react-dom"

import { CaretDownIcon, CaretUpIcon } from "@/components/icons"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { useDismissableLayer } from "@/components/hooks/use-dismissable-layer"
import {
	useFloatingPosition,
	type FloatingAlign,
	type FloatingSide
} from "@/components/hooks/use-floating-position"
import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { RadioIndicator } from "@/components/primitives/radio-indicator"
import { cn } from "@/app/shared/utils"

interface SelectScrollState {
	lastPointer: { x: number; y: number } | null
	scrollingUntil: number
}

interface SelectItemEntry {
	value: string
	disabled: boolean
	textValue: string
	element: HTMLDivElement | null
}

interface SelectContextValue {
	value: string | undefined
	setValue: (value: string) => void
	open: boolean
	setOpen: (open: boolean) => void
	disabled: boolean
	highlightedValue: string | null
	setHighlightedValue: (value: string | null) => void
	triggerRef: React.RefObject<HTMLButtonElement | null>
	listboxId: string
	labelsMap: Map<string, React.ReactNode>
	registerItem: (entry: SelectItemEntry) => () => void
	getOrderedItems: () => SelectItemEntry[]
	markScrolling: () => void
	handlePointerMoveForHighlight: (x: number, y: number, itemValue: string) => void
}

const SelectContext = React.createContext<SelectContextValue | null>(null)

function extractText(node: React.ReactNode): string {
	if (typeof node === "string" || typeof node === "number") return String(node)
	if (Array.isArray(node)) return node.map(extractText).join("")
	if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
		return extractText(node.props.children)
	}
	return ""
}

function collectSelectLabels(children: React.ReactNode, map: Map<string, React.ReactNode>) {
	React.Children.forEach(children, child => {
		if (!React.isValidElement<{ value?: string; children?: React.ReactNode }>(child)) return
		if (child.type === SelectItem && typeof child.props.value === "string") {
			map.set(child.props.value, child.props.children)
			return
		}
		if (child.props.children) {
			collectSelectLabels(child.props.children, map)
		}
	})
}

export interface SelectProps {
	value?: string
	defaultValue?: string
	onValueChange?: (value: string) => void
	open?: boolean
	defaultOpen?: boolean
	onOpenChange?: (open: boolean) => void
	disabled?: boolean
	name?: string
	required?: boolean
	children?: React.ReactNode
}

export function Select({
	value,
	defaultValue,
	onValueChange,
	open,
	defaultOpen = false,
	onOpenChange,
	disabled = false,
	name,
	required,
	children
}: SelectProps) {
	const [currentValue, setCurrentValue] = useControllableState<string | undefined>({
		value,
		defaultValue,
		onChange: next => {
			if (next !== undefined) onValueChange?.(next)
		}
	})
	const [isOpen, setIsOpen] = useControllableState({
		value: open,
		defaultValue: defaultOpen,
		onChange: onOpenChange
	})
	const [highlightedValue, setHighlightedValue] = React.useState<string | null>(null)
	const triggerRef = React.useRef<HTMLButtonElement | null>(null)
	const listboxId = React.useId()
	const itemsMapRef = React.useRef(new Map<string, SelectItemEntry>())
	const scrollStateRef = React.useRef<SelectScrollState>({ lastPointer: null, scrollingUntil: 0 })

	const labelsMap = React.useMemo(() => {
		const map = new Map<string, React.ReactNode>()
		collectSelectLabels(children, map)
		return map
	}, [children])

	const registerItem = React.useCallback((entry: SelectItemEntry) => {
		itemsMapRef.current.set(entry.value, entry)
		return () => {
			itemsMapRef.current.delete(entry.value)
		}
	}, [])

	const getOrderedItems = React.useCallback(() => {
		const entries = Array.from(itemsMapRef.current.values())
		entries.sort((a, b) => {
			if (!a.element || !b.element || a.element === b.element) return 0
			const pos = a.element.compareDocumentPosition(b.element)
			return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
		})
		return entries
	}, [])

	const markScrolling = React.useCallback(() => {
		scrollStateRef.current.scrollingUntil = performance.now() + 180
	}, [])

	const handlePointerMoveForHighlight = React.useCallback((x: number, y: number, itemValue: string) => {
		const state = scrollStateRef.current
		const now = performance.now()
		const prev = state.lastPointer
		const moved = !prev || Math.abs(x - prev.x) >= 1 || Math.abs(y - prev.y) >= 1

		if (now < state.scrollingUntil || !moved) return

		state.lastPointer = { x, y }
		setHighlightedValue(prevHighlight => (prevHighlight === itemValue ? prevHighlight : itemValue))
	}, [])

	const setValue = React.useCallback(
		(next: string) => {
			setCurrentValue(next)
			setIsOpen(false)
			requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }))
		},
		[setCurrentValue, setIsOpen]
	)

	const setOpen = React.useCallback(
		(next: boolean) => {
			if (disabled && next) return
			setIsOpen(next)
		},
		[disabled, setIsOpen]
	)

	const contextValue = React.useMemo<SelectContextValue>(
		() => ({
			value: currentValue,
			setValue,
			open: isOpen,
			setOpen,
			disabled,
			highlightedValue,
			setHighlightedValue,
			triggerRef,
			listboxId,
			labelsMap,
			registerItem,
			getOrderedItems,
			markScrolling,
			handlePointerMoveForHighlight
		}),
		[
			currentValue,
			setValue,
			isOpen,
			setOpen,
			disabled,
			highlightedValue,
			listboxId,
			labelsMap,
			registerItem,
			getOrderedItems,
			markScrolling,
			handlePointerMoveForHighlight
		]
	)

	return (
		<SelectContext.Provider value={contextValue}>
			{children}
			{name ? <input type="hidden" name={name} value={currentValue ?? ""} required={required} /> : null}
		</SelectContext.Provider>
	)
}

export function SelectGroup({ className, ...props }: React.ComponentProps<"div">) {
	return <div role="group" data-slot="select-group" className={cn("flex flex-col gap-1", className)} {...props} />
}

export interface SelectValueProps extends React.ComponentProps<"span"> {
	placeholder?: React.ReactNode
}

export function SelectValue({ placeholder, children, className, ...props }: SelectValueProps) {
	const ctx = React.useContext(SelectContext)
	const hasValue = ctx?.value !== undefined && ctx.value !== ""
	const label = hasValue ? (children ?? ctx.labelsMap.get(ctx.value!) ?? ctx.value) : placeholder

	return (
		<span
			data-slot="select-value"
			data-placeholder={!hasValue ? "" : undefined}
			className={cn("truncate", !hasValue && "text-on-surface-variant", className)}
			{...props}
		>
			{label}
		</span>
	)
}

export interface SelectTriggerProps extends React.ComponentProps<"button"> {
	size?: "sm" | "default"
}

export function SelectTrigger({
	className,
	size = "default",
	children,
	disabled,
	onClick,
	onKeyDown,
	ref,
	...props
}: SelectTriggerProps) {
	const ctx = React.useContext(SelectContext)
	const isDisabled = disabled ?? ctx?.disabled ?? false
	const hasValue = ctx?.value !== undefined && ctx.value !== ""

	const handleClick: React.MouseEventHandler<HTMLButtonElement> = event => {
		onClick?.(event)
		if (!event.defaultPrevented && !isDisabled && ctx) {
			ctx.setOpen(!ctx.open)
		}
	}

	const handleKeyDown: React.KeyboardEventHandler<HTMLButtonElement> = event => {
		onKeyDown?.(event)
		if (event.defaultPrevented || isDisabled || !ctx) return
		if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
			event.preventDefault()
			ctx.setOpen(true)
		}
	}

	return (
		<button
			type="button"
			role="combobox"
			ref={mergeRefs(ctx?.triggerRef, ref)}
			disabled={isDisabled}
			aria-expanded={ctx?.open ?? false}
			aria-controls={ctx?.open ? ctx.listboxId : undefined}
			aria-haspopup="listbox"
			data-slot="select-trigger"
			data-size={size}
			data-state={ctx?.open ? "open" : "closed"}
			data-placeholder={!hasValue ? "" : undefined}
			onClick={handleClick}
			onKeyDown={handleKeyDown}
			className={cn(
				"m3-effects-fast bg-surface-container-high text-on-surface data-[placeholder]:text-on-surface-variant [&_svg:not([class*='text-'])]:text-on-surface-variant hover:bg-surface-container-highest focus-visible:bg-surface-container-highest focus-visible:ring-primary/50 flex w-fit items-center justify-between gap-2 rounded-[14px] border-0 px-3.5 py-2 text-sm font-medium whitespace-nowrap outline-none hover:cursor-pointer focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-45 data-[size=default]:h-11 data-[size=sm]:h-9 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
				className
			)}
			{...props}
		>
			{children}
			<CaretDownIcon
				weight="bold"
				className="size-3.5 opacity-75 transition-transform duration-200 [[data-state=open]>&]:rotate-180"
			/>
		</button>
	)
}

export interface SelectContentProps extends React.ComponentProps<"div"> {
	position?: "popper" | "item-aligned"
	side?: FloatingSide
	align?: FloatingAlign
	sideOffset?: number
}

export function SelectContent({
	className,
	children,
	position = "popper",
	side = "bottom",
	align = "start",
	sideOffset = 6,
	style,
	ref,
	...props
}: SelectContentProps) {
	const ctx = React.useContext(SelectContext)
	const contentRef = React.useRef<HTMLDivElement>(null)
	const viewportRef = React.useRef<HTMLDivElement>(null)
	const typeaheadRef = React.useRef({ query: "", timer: 0 })
	const open = Boolean(ctx?.open)
	const currentValueRef = React.useRef(ctx?.value)
	React.useLayoutEffect(() => {
		currentValueRef.current = ctx?.value
	})
	const getOrderedItems = ctx?.getOrderedItems
	const setHighlightedValue = ctx?.setHighlightedValue

	const pos = useFloatingPosition({
		open,
		triggerRef: ctx?.triggerRef ?? { current: null },
		contentRef,
		side,
		align,
		sideOffset,
		collisionPadding: 8,
		matchTriggerWidth: true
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
		if (!open || !getOrderedItems || !setHighlightedValue) return
		const rafId = requestAnimationFrame(() => {
			const items = getOrderedItems().filter(i => !i.disabled)
			const selected = items.find(i => i.value === currentValueRef.current) ?? items[0] ?? null
			setHighlightedValue(selected?.value ?? null)
			viewportRef.current?.focus({ preventScroll: true })
			selected?.element?.scrollIntoView({ block: "nearest" })
		})
		return () => cancelAnimationFrame(rafId)
	}, [open, getOrderedItems, setHighlightedValue])

	if (!open || !ctx || typeof document === "undefined") return null

	const markScrolling = ctx.markScrolling

	const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
		const enabled = ctx.getOrderedItems().filter(i => !i.disabled)
		if (enabled.length === 0) return

		const currentIdx = enabled.findIndex(i => i.value === ctx.highlightedValue)

		if (event.key === "ArrowDown") {
			event.preventDefault()
			const next = enabled[(currentIdx + 1) % enabled.length]
			ctx.setHighlightedValue(next.value)
			next.element?.scrollIntoView({ block: "nearest" })
		} else if (event.key === "ArrowUp") {
			event.preventDefault()
			const prev = enabled[(currentIdx - 1 + enabled.length) % enabled.length]
			ctx.setHighlightedValue(prev.value)
			prev.element?.scrollIntoView({ block: "nearest" })
		} else if (event.key === "Home") {
			event.preventDefault()
			ctx.setHighlightedValue(enabled[0].value)
			enabled[0].element?.scrollIntoView({ block: "nearest" })
		} else if (event.key === "End") {
			event.preventDefault()
			const last = enabled[enabled.length - 1]
			ctx.setHighlightedValue(last.value)
			last.element?.scrollIntoView({ block: "nearest" })
		} else if (event.key === "Enter" || event.key === " ") {
			event.preventDefault()
			if (ctx.highlightedValue !== null) {
				ctx.setValue(ctx.highlightedValue)
			}
		} else if (event.key === "Tab") {
			ctx.setOpen(false)
		} else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
			window.clearTimeout(typeaheadRef.current.timer)
			typeaheadRef.current.query += event.key.toLowerCase()
			typeaheadRef.current.timer = window.setTimeout(() => {
				typeaheadRef.current.query = ""
			}, 500)
			const match = enabled.find(i => i.textValue.toLowerCase().startsWith(typeaheadRef.current.query))
			if (match) {
				ctx.setHighlightedValue(match.value)
				match.element?.scrollIntoView({ block: "nearest" })
			}
		}
	}

	return createPortal(
		<div
			ref={mergeRefs(contentRef, ref)}
			data-slot="select-content"
			data-state="open"
			data-side={pos.actualSide}
			data-position={position}
			style={{
				position: "fixed",
				top: pos.y,
				left: pos.x,
				minWidth: Math.max(pos.triggerWidth, 144),
				maxHeight: Math.min(352, pos.maxHeight),
				visibility: pos.ready ? "visible" : "hidden",
				...style
			}}
			className={cn(
				"bg-surface-container-high text-on-surface m3-popover-enter shadow-m3-3 z-70 flex flex-col overflow-hidden rounded-[20px]",
				className
			)}
			{...props}
		>
			<div
				ref={viewportRef}
				id={ctx.listboxId}
				role="listbox"
				tabIndex={-1}
				onKeyDown={handleKeyDown}
				onWheel={markScrolling}
				onScroll={markScrolling}
				className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain p-2 outline-none [scrollbar-width:thin]!"
			>
				{children}
			</div>
		</div>,
		document.body
	)
}

export function SelectLabel({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="select-label"
			className={cn("font-display text-on-surface-variant px-3 py-1.5 text-xs font-semibold", className)}
			{...props}
		/>
	)
}

export interface SelectItemProps extends React.ComponentProps<"div"> {
	value: string
	disabled?: boolean
	textValue?: string
}

export function SelectItem({
	className,
	children,
	value,
	disabled = false,
	textValue,
	onClick,
	onPointerMove,
	ref,
	...props
}: SelectItemProps) {
	const ctx = React.useContext(SelectContext)
	const itemRef = React.useRef<HTMLDivElement>(null)
	const resolvedText = textValue ?? extractText(children)

	const registerItem = ctx?.registerItem

	React.useEffect(() => {
		if (!registerItem) return
		return registerItem({
			value,
			disabled,
			textValue: resolvedText,
			element: itemRef.current
		})
	}, [registerItem, value, disabled, resolvedText])

	const isSelected = ctx?.value === value
	const isHighlighted = ctx?.highlightedValue === value

	const handlePointerMove: React.PointerEventHandler<HTMLDivElement> = event => {
		onPointerMove?.(event)
		if (event.defaultPrevented || disabled || !ctx || event.pointerType !== "mouse") return
		ctx.handlePointerMoveForHighlight(event.clientX, event.clientY, value)
	}

	const handleClick: React.MouseEventHandler<HTMLDivElement> = event => {
		onClick?.(event)
		if (!event.defaultPrevented && !disabled) {
			ctx?.setValue(value)
		}
	}

	return (
		<div
			ref={mergeRefs(itemRef, ref)}
			role="option"
			aria-selected={isSelected}
			aria-disabled={disabled || undefined}
			data-slot="select-item"
			data-state={isSelected ? "checked" : "unchecked"}
			data-highlighted={isHighlighted ? "" : undefined}
			data-disabled={disabled ? "" : undefined}
			onPointerMove={handlePointerMove}
			onClick={handleClick}
			className={cn(
				"group/menu-item m3-effects-fast data-[highlighted]:bg-secondary-container data-[highlighted]:text-on-secondary-container data-[state=checked]:font-semibold [&_svg:not([class*='text-'])]:text-on-surface-variant relative flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-full px-3.5 py-2 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0",
				className
			)}
			{...props}
		>
			<span className="flex min-w-0 flex-1 items-center gap-2 truncate">{children}</span>
			<RadioIndicator selected={isSelected} />
		</div>
	)
}

export function SelectSeparator({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			role="separator"
			data-slot="select-separator"
			className={cn("bg-outline-variant/60 pointer-events-none mx-2 my-1.5 h-px", className)}
			{...props}
		/>
	)
}

export function SelectScrollUpButton({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="select-scroll-up-button"
			className={cn("flex cursor-default items-center justify-center py-1", className)}
			{...props}
		>
			<CaretUpIcon weight="bold" className="size-3.5" />
		</div>
	)
}

export function SelectScrollDownButton({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="select-scroll-down-button"
			className={cn("flex cursor-default items-center justify-center py-1", className)}
			{...props}
		>
			<CaretDownIcon weight="bold" className="size-3.5" />
		</div>
	)
}
