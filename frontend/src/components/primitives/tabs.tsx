import * as React from "react"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { SlidingIndicator } from "@/components/primitives/sliding-indicator"
import { cn } from "@/app/shared/utils"

interface TabsContextValue {
	baseId: string
	value: string
	onValueChange: (value: string) => void
}

const TabsContext = React.createContext<TabsContextValue | null>(null)

export interface TabsProps extends React.ComponentProps<"div"> {
	value?: string
	defaultValue?: string
	onValueChange?: (value: string) => void
}

export function Tabs({
	value,
	defaultValue = "",
	onValueChange,
	className,
	...props
}: TabsProps) {
	const baseId = React.useId()
	const [activeValue, setActiveValue] = useControllableState({
		value,
		defaultValue,
		onChange: onValueChange
	})

	return (
		<TabsContext.Provider value={{ baseId, value: activeValue, onValueChange: setActiveValue }}>
			<div data-slot="tabs" className={cn("flex flex-col gap-4", className)} {...props} />
		</TabsContext.Provider>
	)
}

export function TabsList({ className, children, ref, onKeyDown, ...props }: React.ComponentProps<"div">) {
	const ctx = React.useContext(TabsContext)
	const internalRef = React.useRef<HTMLDivElement>(null)

	const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
		onKeyDown?.(event)
		if (event.defaultPrevented) return

		const list = internalRef.current
		if (!list) return

		const triggers = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])'))
		if (triggers.length === 0) return

		const currentIndex = triggers.indexOf(document.activeElement as HTMLButtonElement)
		if (currentIndex === -1) return

		let nextIndex = -1
		if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % triggers.length
		else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + triggers.length) % triggers.length
		else if (event.key === "Home") nextIndex = 0
		else if (event.key === "End") nextIndex = triggers.length - 1

		if (nextIndex !== -1) {
			event.preventDefault()
			const target = triggers[nextIndex]
			target.focus()
			const nextVal = target.getAttribute("data-value")
			if (nextVal !== null) ctx?.onValueChange(nextVal)
		}
	}

	return (
		<div
			ref={mergeRefs(internalRef, ref)}
			role="tablist"
			data-slot="tabs-list"
			onKeyDown={handleKeyDown}
			className={cn(
				"bg-surface-container-high text-on-surface-variant relative inline-flex h-11 w-fit items-center justify-center gap-1 rounded-full p-1",
				className
			)}
			{...props}
		>
			<SlidingIndicator
				containerRef={internalRef}
				activeKey={ctx?.value}
				activeSelector=':scope > [data-state="active"]'
				observeMutations
			/>
			{children}
		</div>
	)
}

export interface TabsTriggerProps extends Omit<React.ComponentProps<"button">, "value"> {
	value: string
}

export function TabsTrigger({ value, className, onClick, disabled, ...props }: TabsTriggerProps) {
	const ctx = React.useContext(TabsContext)
	const isActive = ctx?.value === value

	return (
		<button
			type="button"
			role="tab"
			id={ctx ? `${ctx.baseId}-trigger-${value}` : undefined}
			aria-selected={isActive}
			aria-controls={ctx ? `${ctx.baseId}-content-${value}` : undefined}
			tabIndex={isActive ? 0 : -1}
			disabled={disabled}
			data-slot="tabs-trigger"
			data-value={value}
			data-state={isActive ? "active" : "inactive"}
			onClick={event => {
				onClick?.(event)
				if (!event.defaultPrevented && !disabled) {
					ctx?.onValueChange(value)
				}
			}}
			className={cn(
				"text-on-surface-variant data-[state=inactive]:hover:text-on-surface data-[state=inactive]:hover:bg-on-surface/6 data-[state=active]:text-on-primary focus-visible:ring-primary/60 relative z-10 inline-flex h-full cursor-pointer items-center justify-center rounded-full px-4 py-1.5 text-sm leading-none font-semibold whitespace-nowrap transition-colors duration-200 outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-45",
				className
			)}
			{...props}
		/>
	)
}

export interface TabsContentProps extends React.ComponentProps<"div"> {
	value: string
	forceMount?: boolean
}

export function TabsContent({ value, forceMount = false, className, children, ...props }: TabsContentProps) {
	const ctx = React.useContext(TabsContext)
	const isActive = ctx?.value === value

	if (!isActive && !forceMount) {
		return null
	}

	return (
		<div
			role="tabpanel"
			id={ctx ? `${ctx.baseId}-content-${value}` : undefined}
			aria-labelledby={ctx ? `${ctx.baseId}-trigger-${value}` : undefined}
			tabIndex={0}
			hidden={!isActive}
			data-slot="tabs-content"
			data-state={isActive ? "active" : "inactive"}
			className={cn("mt-1 flex-1 outline-none", className)}
			{...props}
		>
			{children}
		</div>
	)
}
