import * as React from "react"

import { MagnifyingGlassIcon } from "@/components/icons"

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	type DialogProps
} from "@/components/composed/dialog"
import { useControllableState } from "@/components/hooks/use-controllable-state"
import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { cn } from "@/app/shared/utils"

interface CommandItemRecord {
	id: string
	value: string
	disabled: boolean
	element: HTMLDivElement | null
	onSelect?: (value: string) => void
}

interface CommandScrollState {
	lastPointer: { x: number; y: number } | null
	scrollingUntil: number
}

interface CommandContextValue {
	search: string
	setSearch: (search: string) => void
	shouldFilter: boolean
	selectedValue: string
	setSelectedValue: (value: string) => void
	matchesFilter: (value: string, keywords?: string[]) => boolean
	registerItem: (record: CommandItemRecord) => () => void
	visibleCount: number
	moveSelection: (delta: number | "first" | "last") => void
	selectActive: () => void
	markScrolling: () => void
	handlePointerMoveForSelect: (x: number, y: number, itemValue: string) => void
}

const CommandContext = React.createContext<CommandContextValue | null>(null)

function defaultMatches(query: string, value: string, keywords?: string[]): boolean {
	const trimmed = query.trim().toLowerCase()
	if (!trimmed) return true
	const haystack = [value, ...(keywords ?? [])].join(" ").toLowerCase()
	const terms = trimmed.split(/\s+/)
	return terms.every(term => haystack.includes(term))
}

export interface CommandProps extends React.ComponentProps<"div"> {
	value?: string
	defaultValue?: string
	onValueChange?: (value: string) => void
	shouldFilter?: boolean
}

export function Command({
	className,
	value,
	defaultValue = "",
	onValueChange,
	shouldFilter = true,
	onKeyDown,
	...props
}: CommandProps) {
	const [search, setSearch] = React.useState("")
	const [selectedValue, setSelectedValue] = useControllableState({
		value,
		defaultValue,
		onChange: onValueChange
	})
	const itemsRef = React.useRef(new Map<string, CommandItemRecord>())
	const mountedRef = React.useRef(true)
	const syncDirtyRef = React.useRef(false)
	const syncScheduledRef = React.useRef(false)
	const scrollStateRef = React.useRef<CommandScrollState>({ lastPointer: null, scrollingUntil: 0 })
	const [visibleCount, setVisibleCount] = React.useState(0)

	React.useEffect(() => {
		mountedRef.current = true
		return () => {
			mountedRef.current = false
		}
	}, [])

	const getOrderedItems = React.useCallback(() => {
		const list = Array.from(itemsRef.current.values())
		list.sort((a, b) => {
			if (!a.element || !b.element || a.element === b.element) return 0
			const pos = a.element.compareDocumentPosition(b.element)
			return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
		})
		return list
	}, [])

	const syncItems = React.useCallback(() => {
		syncDirtyRef.current = false
		const enabled = getOrderedItems().filter(item => !item.disabled)
		setVisibleCount(itemsRef.current.size)
		if (enabled.length === 0) return
		setSelectedValue(prev => {
			if (prev && enabled.some(item => item.value === prev)) return prev
			return enabled[0].value
		})
	}, [getOrderedItems, setSelectedValue])

	const scheduleSync = React.useCallback(() => {
		syncDirtyRef.current = true
		if (syncScheduledRef.current) return
		syncScheduledRef.current = true
		queueMicrotask(() => {
			syncScheduledRef.current = false
			if (!mountedRef.current || !syncDirtyRef.current) return
			syncItems()
		})
	}, [syncItems])

	React.useLayoutEffect(() => {
		if (syncDirtyRef.current) {
			syncItems()
		}
	})

	const registerItem = React.useCallback(
		(record: CommandItemRecord) => {
			itemsRef.current.set(record.id, record)
			scheduleSync()
			return () => {
				itemsRef.current.delete(record.id)
				scheduleSync()
			}
		},
		[scheduleSync]
	)

	const markScrolling = React.useCallback(() => {
		scrollStateRef.current.scrollingUntil = performance.now() + 180
	}, [])

	const handlePointerMoveForSelect = React.useCallback(
		(x: number, y: number, itemValue: string) => {
			const state = scrollStateRef.current
			const now = performance.now()
			const prev = state.lastPointer
			const moved = !prev || Math.abs(x - prev.x) >= 1 || Math.abs(y - prev.y) >= 1

			if (now < state.scrollingUntil || !moved) return

			state.lastPointer = { x, y }
			setSelectedValue(prevSelected => (prevSelected === itemValue ? prevSelected : itemValue))
		},
		[setSelectedValue]
	)

	const matchesFilter = React.useCallback(
		(itemValue: string, keywords?: string[]) => {
			if (!shouldFilter) return true
			return defaultMatches(search, itemValue, keywords)
		},
		[shouldFilter, search]
	)

	const moveSelection = React.useCallback(
		(delta: number | "first" | "last") => {
			const enabled = getOrderedItems().filter(item => !item.disabled)
			if (enabled.length === 0) return

			let next: CommandItemRecord
			if (delta === "first") {
				next = enabled[0]
			} else if (delta === "last") {
				next = enabled[enabled.length - 1]
			} else {
				const idx = enabled.findIndex(item => item.value === selectedValue)
				const nextIdx = idx === -1 ? 0 : (idx + delta + enabled.length) % enabled.length
				next = enabled[nextIdx]
			}

			setSelectedValue(next.value)
			next.element?.scrollIntoView({ block: "nearest" })
		},
		[getOrderedItems, selectedValue, setSelectedValue]
	)

	const selectActive = React.useCallback(() => {
		const enabled = getOrderedItems().filter(item => !item.disabled)
		const active = enabled.find(item => item.value === selectedValue) ?? enabled[0]
		if (active) {
			active.onSelect?.(active.value)
		}
	}, [getOrderedItems, selectedValue])

	const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
		onKeyDown?.(event)
		if (event.defaultPrevented) return

		if (event.key === "ArrowDown") {
			event.preventDefault()
			moveSelection(1)
		} else if (event.key === "ArrowUp") {
			event.preventDefault()
			moveSelection(-1)
		} else if (event.key === "Home") {
			event.preventDefault()
			moveSelection("first")
		} else if (event.key === "End") {
			event.preventDefault()
			moveSelection("last")
		} else if (event.key === "Enter") {
			event.preventDefault()
			selectActive()
		}
	}

	const contextValue = React.useMemo<CommandContextValue>(
		() => ({
			search,
			setSearch,
			shouldFilter,
			selectedValue,
			setSelectedValue,
			matchesFilter,
			registerItem,
			visibleCount,
			moveSelection,
			selectActive,
			markScrolling,
			handlePointerMoveForSelect
		}),
		[
			search,
			shouldFilter,
			selectedValue,
			setSelectedValue,
			matchesFilter,
			registerItem,
			visibleCount,
			moveSelection,
			selectActive,
			markScrolling,
			handlePointerMoveForSelect
		]
	)

	return (
		<CommandContext.Provider value={contextValue}>
			<div
				data-slot="command"
				onKeyDown={handleKeyDown}
				className={cn("bg-surface-container-high text-on-surface flex h-full w-full flex-col overflow-hidden rounded-[20px]", className)}
				{...props}
			/>
		</CommandContext.Provider>
	)
}

export function CommandDialog({
	title = "Command Palette",
	description = "Search for a command to run...",
	children,
	className,
	showCloseButton = true,
	...props
}: DialogProps & {
	title?: string
	description?: string
	className?: string
	showCloseButton?: boolean
}) {
	return (
		<Dialog {...props}>
			<DialogHeader className="sr-only">
				<DialogTitle>{title}</DialogTitle>
				<DialogDescription>{description}</DialogDescription>
			</DialogHeader>
			<DialogContent className={cn("overflow-hidden p-0", className)} showCloseButton={showCloseButton}>
				<Command className="bg-transparent">{children}</Command>
			</DialogContent>
		</Dialog>
	)
}

export interface CommandInputProps extends Omit<React.ComponentProps<"input">, "onChange"> {
	value?: string
	onValueChange?: (value: string) => void
	onChange?: React.ChangeEventHandler<HTMLInputElement>
}

export function CommandInput({
	className,
	value,
	onValueChange,
	onChange,
	...props
}: CommandInputProps) {
	const ctx = React.useContext(CommandContext)
	const inputValue = value !== undefined ? value : (ctx?.search ?? "")

	return (
		<div
			data-slot="command-input-wrapper"
			className="bg-surface-container-high border-outline-variant/40 flex h-10 items-center gap-2 border-b px-3"
		>
			<MagnifyingGlassIcon className="text-on-surface-variant size-[18px] shrink-0" />
			<input
				type="text"
				autoComplete="off"
				autoCorrect="off"
				spellCheck={false}
				data-slot="command-input"
				value={inputValue}
				onChange={event => {
					const next = event.target.value
					ctx?.setSearch(next)
					onValueChange?.(next)
					onChange?.(event)
				}}
				className={cn(
					"text-on-surface placeholder:text-on-surface-variant flex h-10 w-full bg-transparent py-2 text-sm outline-none disabled:cursor-not-allowed disabled:opacity-50",
					className
				)}
				{...props}
			/>
		</div>
	)
}

export function CommandList({ className, onWheel, onScroll, ...props }: React.ComponentProps<"div">) {
	const ctx = React.useContext(CommandContext)
	return (
		<div
			role="listbox"
			data-slot="command-list"
			onWheel={event => {
				ctx?.markScrolling()
				onWheel?.(event)
			}}
			onScroll={event => {
				ctx?.markScrolling()
				onScroll?.(event)
			}}
			className={cn("max-h-[300px] scroll-py-1 overflow-x-hidden overflow-y-auto overscroll-contain", className)}
			{...props}
		/>
	)
}

export function CommandEmpty({ className, ...props }: React.ComponentProps<"div">) {
	const ctx = React.useContext(CommandContext)
	if (ctx && ctx.shouldFilter && ctx.visibleCount > 0) return null
	return (
		<div
			data-slot="command-empty"
			className={cn("text-on-surface-variant py-6 text-center text-sm", className)}
			{...props}
		/>
	)
}

export interface CommandGroupProps extends React.ComponentProps<"div"> {
	heading?: React.ReactNode
}

export function CommandGroup({ className, heading, children, ...props }: CommandGroupProps) {
	return (
		<div
			role="group"
			data-slot="command-group"
			className={cn("text-on-surface overflow-hidden p-1.5", className)}
			{...props}
		>
			{heading ? (
				<div
					data-slot="command-group-heading"
					className="font-display text-on-surface-variant px-2.5 py-1.5 text-xs font-semibold"
				>
					{heading}
				</div>
			) : null}
			<div data-slot="command-group-items" className="flex flex-col gap-1">
				{children}
			</div>
		</div>
	)
}

export function CommandSeparator({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			role="separator"
			data-slot="command-separator"
			className={cn("bg-outline-variant/60 mx-2 my-1 h-px", className)}
			{...props}
		/>
	)
}

export interface CommandItemProps extends Omit<React.ComponentProps<"div">, "onSelect"> {
	value?: string
	keywords?: string[]
	disabled?: boolean
	onSelect?: (value: string) => void
}

export function CommandItem({
	className,
	value = "",
	keywords,
	disabled = false,
	onSelect,
	onClick,
	onPointerMove,
	ref,
	children,
	...props
}: CommandItemProps) {
	const ctx = React.useContext(CommandContext)
	const id = React.useId()
	const itemRef = React.useRef<HTMLDivElement>(null)
	const onSelectRef = React.useRef(onSelect)
	React.useLayoutEffect(() => {
		onSelectRef.current = onSelect
	})

	const visible = ctx ? ctx.matchesFilter(value, keywords) : true
	const registerItem = ctx?.registerItem

	React.useLayoutEffect(() => {
		if (!registerItem || !visible) return
		return registerItem({
			id,
			value,
			disabled,
			element: itemRef.current,
			onSelect: val => onSelectRef.current?.(val)
		})
	}, [registerItem, id, value, disabled, visible])

	if (!visible) return null

	const isSelected = ctx?.selectedValue === value

	return (
		<div
			ref={mergeRefs(itemRef, ref)}
			role="option"
			aria-selected={isSelected}
			aria-disabled={disabled || undefined}
			data-slot="command-item"
			data-selected={isSelected ? "true" : "false"}
			data-disabled={disabled ? "true" : undefined}
			onPointerMove={event => {
				onPointerMove?.(event)
				if (event.defaultPrevented || disabled || !ctx || event.pointerType !== "mouse") return
				ctx.handlePointerMoveForSelect(event.clientX, event.clientY, value)
			}}
			onClick={event => {
				onClick?.(event)
				if (!event.defaultPrevented && !disabled) {
					onSelect?.(value)
				}
			}}
			className={cn(
				"group/menu-item data-[selected=true]:bg-secondary-container data-[selected=true]:text-on-secondary-container [&_svg:not([class*='text-'])]:text-on-surface-variant m3-effects-fast relative flex cursor-pointer items-center gap-2 rounded-full px-3 py-2 text-sm outline-none select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0",
				className
			)}
			{...props}
		>
			{children}
		</div>
	)
}

export function CommandShortcut({ className, ...props }: React.ComponentProps<"span">) {
	return (
		<span
			data-slot="command-shortcut"
			className={cn("text-on-surface-variant ml-auto text-xs tracking-widest", className)}
			{...props}
		/>
	)
}
