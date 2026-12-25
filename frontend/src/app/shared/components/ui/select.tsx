import * as React from "react"

import * as SelectPrimitive from "@radix-ui/react-select"
import { CaretDownIcon, CaretUpIcon } from "@phosphor-icons/react"

import { cn } from "@/app/shared/utils"

interface SelectScrollState {
	lastPointer: { x: number; y: number } | null
	scrollingUntil: number
}

const SelectScrollContext = React.createContext<React.RefObject<SelectScrollState> | null>(null)

function Select({ ...props }: React.ComponentProps<typeof SelectPrimitive.Root>) {
	return <SelectPrimitive.Root data-slot="select" {...props} />
}

function SelectGroup({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.Group>) {
	return <SelectPrimitive.Group data-slot="select-group" className={cn("space-y-1", className)} {...props} />
}

function SelectValue({ ...props }: React.ComponentProps<typeof SelectPrimitive.Value>) {
	return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

function SelectTrigger({
	className,
	size = "default",
	children,
	...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger> & {
	size?: "sm" | "default"
}) {
	return (
		<SelectPrimitive.Trigger
			data-slot="select-trigger"
			data-size={size}
			className={cn(
				"m3-effects-fast bg-surface-container-high text-on-surface data-[placeholder]:text-on-surface-variant [&_svg:not([class*='text-'])]:text-on-surface-variant hover:bg-surface-container-highest focus-visible:bg-surface-container-highest flex w-fit items-center justify-between gap-2 rounded-[14px] border-0 px-3.5 py-2 text-sm font-medium whitespace-nowrap outline-none hover:cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 data-[size=default]:h-11 data-[size=sm]:h-9 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
				className
			)}
			{...props}
		>
			{children}
			<SelectPrimitive.Icon asChild>
				<CaretDownIcon weight="bold" className="size-3.5 opacity-75 transition-transform duration-200 [[data-state=open]>&]:rotate-180" />
			</SelectPrimitive.Icon>
		</SelectPrimitive.Trigger>
	)
}

function SelectContent({
	className,
	children,
	position = "popper",
	...props
}: React.ComponentProps<typeof SelectPrimitive.Content>) {
	const scrollStateRef = React.useRef<SelectScrollState>({
		lastPointer: null,
		scrollingUntil: 0
	})

	const markScrolling = () => {
		scrollStateRef.current.scrollingUntil = performance.now() + 180
	}

	return (
		<SelectPrimitive.Portal>
			<SelectScrollContext.Provider value={scrollStateRef}>
				<SelectPrimitive.Content
					data-slot="select-content"
					className={cn(
						"bg-surface-container-high text-on-surface data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[side=bottom]:slide-in-from-top-1 data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1 data-[side=top]:slide-in-from-bottom-1 relative z-50 flex max-h-[min(22rem,var(--radix-select-content-available-height))] min-w-[9rem] origin-(--radix-select-content-transform-origin) flex-col overflow-hidden rounded-[20px] shadow-xl",
						position === "popper" &&
							"data-[side=bottom]:translate-y-1.5 data-[side=left]:-translate-x-1.5 data-[side=right]:translate-x-1.5 data-[side=top]:-translate-y-1.5",
						className
					)}
					position={position}
					{...props}
				>
					<SelectPrimitive.Viewport
						onWheel={markScrolling}
						onScroll={markScrolling}
						className={cn(
							"min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 [scrollbar-width:thin]!",
							position === "popper" && "w-full min-w-[var(--radix-select-trigger-width)]"
						)}
					>
						{children}
					</SelectPrimitive.Viewport>
				</SelectPrimitive.Content>
			</SelectScrollContext.Provider>
		</SelectPrimitive.Portal>
	)
}

function SelectLabel({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.Label>) {
	return (
		<SelectPrimitive.Label
			data-slot="select-label"
			className={cn("text-on-surface-variant px-3 py-1.5 text-xs font-semibold", className)}
			{...props}
		/>
	)
}

function SelectItem({
	className,
	children,
	onPointerMove,
	onPointerLeave,
	...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {
	const scrollStateRef = React.useContext(SelectScrollContext)

	const handlePointerMove: React.PointerEventHandler<HTMLDivElement> = event => {
		onPointerMove?.(event)
		if (event.defaultPrevented || event.pointerType !== "mouse" || !scrollStateRef) return

		const state = scrollStateRef.current
		const now = performance.now()
		const prev = state.lastPointer
		const moved = !prev || Math.abs(event.clientX - prev.x) >= 1 || Math.abs(event.clientY - prev.y) >= 1

		if (now < state.scrollingUntil || !moved) {
			event.preventDefault()
			return
		}

		state.lastPointer = { x: event.clientX, y: event.clientY }
	}

	const handlePointerLeave: React.PointerEventHandler<HTMLDivElement> = event => {
		onPointerLeave?.(event)
		if (event.defaultPrevented || event.pointerType !== "mouse" || !scrollStateRef) return

		const state = scrollStateRef.current
		const now = performance.now()
		const prev = state.lastPointer
		const moved = !prev || Math.abs(event.clientX - prev.x) >= 1 || Math.abs(event.clientY - prev.y) >= 1

		if (now < state.scrollingUntil || !moved) {
			event.preventDefault()
		}
	}

	return (
		<SelectPrimitive.Item
			data-slot="select-item"
			onPointerMove={handlePointerMove}
			onPointerLeave={handlePointerLeave}
			className={cn(
				"group/select-item m3-effects-fast data-[highlighted]:bg-secondary-container data-[highlighted]:text-on-secondary-container data-[state=checked]:font-semibold [&_svg:not([class*='text-'])]:text-on-surface-variant relative flex w-full cursor-pointer items-center gap-2 rounded-full py-2 pr-9 pl-3.5 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
				className
			)}
			{...props}
		>
			<span
				aria-hidden="true"
				className="ring-on-surface-variant/35 group-data-[highlighted]/select-item:ring-on-secondary-container/60 group-data-[state=checked]/select-item:bg-primary/15 group-data-[state=checked]/select-item:ring-primary group-data-[state=checked]/select-item:group-data-[highlighted]/select-item:bg-on-secondary-container/15 group-data-[state=checked]/select-item:group-data-[highlighted]/select-item:ring-on-secondary-container absolute right-3 flex size-4 items-center justify-center rounded-full ring-[1.75px] ring-inset transition-all duration-150"
			>
				<span className="bg-primary group-data-[highlighted]/select-item:bg-on-secondary-container size-2 scale-0 rounded-full transition-transform duration-150 ease-out group-data-[state=checked]/select-item:scale-100" />
			</span>
			<SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
		</SelectPrimitive.Item>
	)
}

function SelectSeparator({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.Separator>) {
	return (
		<SelectPrimitive.Separator
			data-slot="select-separator"
			className={cn("bg-outline-variant/60 pointer-events-none mx-2 my-1.5 h-px", className)}
			{...props}
		/>
	)
}

function SelectScrollUpButton({ className, ...props }: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
	return (
		<SelectPrimitive.ScrollUpButton
			data-slot="select-scroll-up-button"
			className={cn("flex cursor-default items-center justify-center py-1", className)}
			{...props}
		>
			<CaretUpIcon weight="bold" className="size-3.5" />
		</SelectPrimitive.ScrollUpButton>
	)
}

function SelectScrollDownButton({
	className,
	...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
	return (
		<SelectPrimitive.ScrollDownButton
			data-slot="select-scroll-down-button"
			className={cn("flex cursor-default items-center justify-center py-1", className)}
			{...props}
		>
			<CaretDownIcon weight="bold" className="size-3.5" />
		</SelectPrimitive.ScrollDownButton>
	)
}

export {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectScrollDownButton,
	SelectScrollUpButton,
	SelectSeparator,
	SelectTrigger,
	SelectValue
}
