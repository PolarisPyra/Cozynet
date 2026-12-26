import * as React from "react"

import { ListIcon } from "@phosphor-icons/react"

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/composed/sheet"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/composed/tooltip"
import { Button } from "@/components/primitives/button"
import { Input } from "@/components/primitives/input"
import { Skeleton } from "@/components/primitives/skeleton"
import { Slot } from "@/components/primitives/slot"
import { useIsMobile } from "@/app/shared/hooks/use-mobile"
import { cn } from "@/app/shared/utils"

const SIDEBAR_COOKIE_NAME = "sidebar_state"
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
const SIDEBAR_WIDTH = "16.5rem"
const SIDEBAR_WIDTH_MOBILE = "18.5rem"
const SIDEBAR_WIDTH_ICON = "4.25rem"
const SIDEBAR_KEYBOARD_SHORTCUT = "b"

const SIDEBAR_SLIDE: KeyframeAnimationOptions = { duration: 300, easing: "cubic-bezier(0.2, 0, 0, 1)" }

type SidebarContextProps = {
	state: "expanded" | "collapsed"
	open: boolean
	setOpen: (open: boolean) => void
	openMobile: boolean
	setOpenMobile: (open: boolean) => void
	isMobile: boolean
	toggleSidebar: () => void
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null)

export function useSidebar() {
	const context = React.useContext(SidebarContext)
	if (!context) {
		throw new Error("useSidebar must be used within a SidebarProvider.")
	}
	return context
}

export function SidebarProvider({
	defaultOpen = true,
	open: openProp,
	onOpenChange: setOpenProp,
	className,
	style,
	children,
	...props
}: React.ComponentProps<"div"> & {
	defaultOpen?: boolean
	open?: boolean
	onOpenChange?: (open: boolean) => void
}) {
	const isMobile = useIsMobile()
	const [openMobile, setOpenMobile] = React.useState(false)

	const [_open, _setOpen] = React.useState(defaultOpen)
	const open = openProp ?? _open
	const setOpen = React.useCallback(
		(value: boolean | ((value: boolean) => boolean)) => {
			const openState = typeof value === "function" ? value(open) : value
			if (setOpenProp) {
				setOpenProp(openState)
			} else {
				_setOpen(openState)
			}

			const secure = window.location.protocol === "https:" ? "; Secure" : ""
			document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}; SameSite=Lax${secure}`
		},
		[setOpenProp, open]
	)

	const toggleSidebar = React.useCallback(() => {
		return isMobile ? setOpenMobile(prev => !prev) : setOpen(prev => !prev)
	}, [isMobile, setOpen, setOpenMobile])

	React.useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
				event.preventDefault()
				toggleSidebar()
			}
		}

		window.addEventListener("keydown", handleKeyDown)
		return () => window.removeEventListener("keydown", handleKeyDown)
	}, [toggleSidebar])

	const state = open ? "expanded" : "collapsed"

	const contextValue = React.useMemo<SidebarContextProps>(
		() => ({
			state,
			open,
			setOpen,
			isMobile,
			openMobile,
			setOpenMobile,
			toggleSidebar
		}),
		[state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar]
	)

	return (
		<SidebarContext.Provider value={contextValue}>
			<TooltipProvider delayDuration={0}>
				<div
					data-slot="sidebar-wrapper"
					style={
						{
							"--sidebar-width": SIDEBAR_WIDTH,
							"--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
							...style
						} as React.CSSProperties
					}
					className={cn("group/sidebar-wrapper bg-shell flex h-full min-h-0 w-full", className)}
					{...props}
				>
					{children}
				</div>
			</TooltipProvider>
		</SidebarContext.Provider>
	)
}

function useSidebarSlide(ref: React.RefObject<HTMLElement | null>, side: "left" | "right" = "left") {
	const { open, isMobile } = useSidebar()
	const previousOpen = React.useRef(open)

	React.useLayoutEffect(() => {
		if (previousOpen.current === open) return
		previousOpen.current = open

		const element = ref.current
		if (!element || isMobile || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

		const currentX = new DOMMatrixReadOnly(getComputedStyle(element).transform).m41
		const sidebarWidth = parseFloat(SIDEBAR_WIDTH) * parseFloat(getComputedStyle(document.documentElement).fontSize)
		const fromX = currentX + (open === (side === "left") ? -sidebarWidth : sidebarWidth)

		for (const animation of element.getAnimations()) animation.cancel()
		element.animate([{ transform: `translateX(${fromX}px)` }, { transform: "translateX(0)" }], SIDEBAR_SLIDE)
	}, [ref, side, open, isMobile])
}

export function Sidebar({
	side = "left",
	variant = "sidebar",
	collapsible = "offcanvas",
	className,
	children,
	...props
}: React.ComponentProps<"div"> & {
	side?: "left" | "right"
	variant?: "sidebar" | "floating" | "inset"
	collapsible?: "offcanvas" | "icon" | "none"
}) {
	const { isMobile, state, openMobile, setOpenMobile } = useSidebar()
	const containerRef = React.useRef<HTMLDivElement>(null)
	useSidebarSlide(containerRef, side)

	if (collapsible === "none") {
		return (
			<div
				data-slot="sidebar"
				className={cn("bg-shell text-on-surface flex h-full w-(--sidebar-width) flex-col", className)}
				{...props}
			>
				{children}
			</div>
		)
	}

	if (isMobile) {
		return (
			<Sheet open={openMobile} onOpenChange={setOpenMobile}>
				<SheetContent
					data-sidebar="sidebar"
					data-slot="sidebar"
					data-mobile="true"
					className="bg-shell text-on-surface w-(--sidebar-width) p-0 [&>button]:hidden"
					style={
						{
							"--sidebar-width": SIDEBAR_WIDTH_MOBILE
						} as React.CSSProperties
					}
					side={side}
				>
					<SheetHeader className="sr-only">
						<SheetTitle>Navigation</SheetTitle>
						<SheetDescription>Application navigation menu.</SheetDescription>
					</SheetHeader>
					<div className="bg-shell flex h-[var(--visual-viewport-height,100svh)] min-h-0 w-full flex-col overflow-hidden">
						{children}
					</div>
				</SheetContent>
			</Sheet>
		)
	}

	return (
		<div
			className="group peer text-on-surface hidden md:block"
			data-state={state}
			data-collapsible={state === "collapsed" ? collapsible : ""}
			data-variant={variant}
			data-side={side}
			data-slot="sidebar"
		>
			<div
				data-slot="sidebar-gap"
				className={cn(
					"relative w-(--sidebar-width) bg-transparent",
					"group-data-[collapsible=offcanvas]:w-0",
					"group-data-[side=right]:rotate-180",
					variant === "floating" || variant === "inset"
						? "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]"
						: "group-data-[collapsible=icon]:w-(--sidebar-width-icon)"
				)}
			/>
			<div
				ref={containerRef}
				data-slot="sidebar-container"
				className={cn(
					"fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) md:flex",
					side === "left"
						? "left-0 group-data-[collapsible=offcanvas]:-translate-x-full"
						: "right-0 group-data-[collapsible=offcanvas]:translate-x-full",
					variant === "floating" || variant === "inset"
						? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]"
						: "group-data-[collapsible=icon]:w-(--sidebar-width-icon)",
					className
				)}
				{...props}
			>
				<div
					data-sidebar="sidebar"
					data-slot="sidebar-inner"
					className="bg-shell flex h-full w-full flex-col group-data-[variant=floating]:rounded-[28px] group-data-[variant=floating]:shadow-md"
				>
					{children}
				</div>
			</div>
		</div>
	)
}

export function SidebarTrigger({ className, onClick, ...props }: React.ComponentProps<typeof Button>) {
	const { toggleSidebar } = useSidebar()

	return (
		<Button
			type="button"
			data-sidebar="trigger"
			data-slot="sidebar-trigger"
			variant="ghost"
			size="icon"
			className={cn("size-10 rounded-full", className)}
			onClick={event => {
				onClick?.(event)
				toggleSidebar()
			}}
			{...props}
		>
			<ListIcon className="size-5" />
			<span className="sr-only">Toggle Sidebar</span>
		</Button>
	)
}

export function SidebarRail({ className, ...props }: React.ComponentProps<"button">) {
	const { toggleSidebar } = useSidebar()

	return (
		<button
			type="button"
			data-sidebar="rail"
			data-slot="sidebar-rail"
			aria-label="Toggle Sidebar"
			tabIndex={-1}
			onClick={toggleSidebar}
			title="Toggle Sidebar"
			className={cn(
				"hover:after:bg-outline-variant absolute inset-y-0 z-20 hidden w-4 -translate-x-1/2 transition-all ease-linear group-data-[side=left]:-right-4 group-data-[side=right]:left-0 after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] sm:flex",
				"in-data-[side=left]:cursor-w-resize in-data-[side=right]:cursor-e-resize",
				"[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize",
				"hover:group-data-[collapsible=offcanvas]:bg-shell group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full",
				"[[data-side=left][data-collapsible=offcanvas]_&]:-right-2",
				"[[data-side=right][data-collapsible=offcanvas]_&]:-left-2",
				className
			)}
			{...props}
		/>
	)
}

export function SidebarInset({ className, ...props }: React.ComponentProps<"main">) {
	return (
		<main
			data-slot="sidebar-inset"
			className={cn(
				"bg-surface relative flex w-full flex-1 flex-col",
				"md:peer-data-[variant=inset]:m-2.5 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-[28px] md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-2.5",
				className
			)}
			{...props}
		/>
	)
}

export function SidebarPanel({ className, children }: { className?: string; children: React.ReactNode }) {
	const panelRef = React.useRef<HTMLDivElement>(null)
	useSidebarSlide(panelRef)

	return (
		<div className="relative flex min-h-0 min-w-0 flex-1 flex-col md:my-2.5 md:mr-2.5">
			<div aria-hidden="true" className={cn("absolute inset-y-0 right-0 left-1/3 hidden md:block", className)} />
			<div
				ref={panelRef}
				data-slot="sidebar-panel"
				className={cn("relative flex min-h-0 flex-1 flex-col overflow-hidden", className)}
			>
				{children}
			</div>
		</div>
	)
}

export function SidebarInput({ className, ...props }: React.ComponentProps<typeof Input>) {
	return (
		<Input
			data-slot="sidebar-input"
			data-sidebar="input"
			className={cn("bg-surface-container-high h-10 w-full rounded-full border-0 shadow-none", className)}
			{...props}
		/>
	)
}

export function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-header"
			data-sidebar="header"
			className={cn("flex shrink-0 flex-col gap-2 px-3 pt-4 pb-2", className)}
			{...props}
		/>
	)
}

export function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-footer"
			data-sidebar="footer"
			className={cn("flex shrink-0 flex-col gap-2 p-3", className)}
			{...props}
		/>
	)
}

export function SidebarSeparator({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			role="separator"
			data-slot="sidebar-separator"
			data-sidebar="separator"
			className={cn("bg-outline-variant/60 mx-3 my-1 h-px w-auto shrink-0", className)}
			{...props}
		/>
	)
}

export function SidebarContent({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-content"
			data-sidebar="content"
			className={cn(
				"flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 [scrollbar-gutter:stable] group-data-[collapsible=icon]:overflow-hidden",
				className
			)}
			{...props}
		/>
	)
}

export function SidebarGroup({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-group"
			data-sidebar="group"
			className={cn("relative flex w-full min-w-0 flex-col px-1 py-1.5", className)}
			{...props}
		/>
	)
}

export function SidebarGroupLabel({
	className,
	asChild = false,
	...props
}: React.ComponentProps<"div"> & { asChild?: boolean }) {
	const Comp = asChild ? Slot : "div"

	return (
		<Comp
			data-slot="sidebar-group-label"
			data-sidebar="group-label"
			className={cn(
				"font-display text-on-surface-variant flex h-8 shrink-0 items-center rounded-full px-3.5 text-[11px] font-semibold tracking-wider uppercase outline-none transition-[margin,opacity] duration-200 ease-linear [&>svg]:size-4 [&>svg]:shrink-0",
				"group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0",
				className
			)}
			{...props}
		/>
	)
}

export function SidebarGroupAction({
	className,
	asChild = false,
	...props
}: React.ComponentProps<"button"> & { asChild?: boolean }) {
	const Comp = asChild ? Slot : "button"

	return (
		<Comp
			data-slot="sidebar-group-action"
			data-sidebar="group-action"
			className={cn(
				"text-on-surface-variant hover:bg-on-surface/8 hover:text-on-surface focus-visible:ring-primary/60 absolute top-3.5 right-3 flex aspect-square w-6 items-center justify-center rounded-full p-0 outline-none transition-transform focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0",
				"after:absolute after:-inset-2 md:after:hidden",
				"group-data-[collapsible=icon]:hidden",
				className
			)}
			{...props}
		/>
	)
}

export function SidebarGroupContent({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-group-content"
			data-sidebar="group-content"
			className={cn("w-full text-sm", className)}
			{...props}
		/>
	)
}

export function SidebarMenu({ className, ...props }: React.ComponentProps<"ul">) {
	return (
		<ul
			data-slot="sidebar-menu"
			data-sidebar="menu"
			className={cn("flex w-full min-w-0 flex-col gap-1", className)}
			{...props}
		/>
	)
}

export function SidebarMenuItem({ className, ...props }: React.ComponentProps<"li">) {
	return (
		<li
			data-slot="sidebar-menu-item"
			data-sidebar="menu-item"
			className={cn("group/menu-item relative", className)}
			{...props}
		/>
	)
}

const SIDEBAR_MENU_BUTTON_BASE =
	"peer/menu-button flex w-full items-center gap-3 overflow-hidden rounded-full px-3.5 py-2 text-left text-sm font-medium text-on-surface-variant outline-none focus-visible:ring-2 focus-visible:ring-primary/60 hover:bg-on-surface/8 hover:text-on-surface disabled:pointer-events-none disabled:opacity-50 group-has-data-[sidebar=menu-action]/menu-item:pr-8 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[active=true]:bg-secondary-container data-[active=true]:text-on-secondary-container data-[state=open]:hover:bg-on-surface/8 data-[state=open]:hover:text-on-surface group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0! [&>span:last-child]:truncate [&>svg]:size-5 [&>svg]:shrink-0"

const SIDEBAR_MENU_BUTTON_VARIANTS = {
	default: "",
	outline: "bg-surface-container-low hover:bg-secondary-container/60 hover:text-on-secondary-container"
} as const

const SIDEBAR_MENU_BUTTON_SIZES = {
	default: "h-10 text-sm",
	sm: "h-9 text-xs",
	lg: "h-12 text-sm group-data-[collapsible=icon]:p-0!"
} as const

export interface SidebarMenuButtonProps extends React.ComponentProps<"button"> {
	asChild?: boolean
	isActive?: boolean
	variant?: keyof typeof SIDEBAR_MENU_BUTTON_VARIANTS
	size?: keyof typeof SIDEBAR_MENU_BUTTON_SIZES
	tooltip?: string | React.ComponentProps<typeof TooltipContent>
}

export function SidebarMenuButton({
	asChild = false,
	isActive = false,
	variant = "default",
	size = "default",
	tooltip,
	className,
	...props
}: SidebarMenuButtonProps) {
	const Comp = asChild ? Slot : "button"
	const { isMobile, state } = useSidebar()

	const button = (
		<Comp
			data-slot="sidebar-menu-button"
			data-sidebar="menu-button"
			data-size={size}
			data-active={isActive}
			className={cn(
				SIDEBAR_MENU_BUTTON_BASE,
				SIDEBAR_MENU_BUTTON_VARIANTS[variant],
				SIDEBAR_MENU_BUTTON_SIZES[size],
				className
			)}
			{...props}
		/>
	)

	if (!tooltip) return button

	const tooltipProps = typeof tooltip === "string" ? { children: tooltip } : tooltip

	return (
		<Tooltip>
			<TooltipTrigger asChild>{button}</TooltipTrigger>
			<TooltipContent side="right" align="center" hidden={state !== "collapsed" || isMobile} {...tooltipProps} />
		</Tooltip>
	)
}

export function SidebarMenuAction({
	className,
	asChild = false,
	showOnHover = false,
	...props
}: React.ComponentProps<"button"> & {
	asChild?: boolean
	showOnHover?: boolean
}) {
	const Comp = asChild ? Slot : "button"

	return (
		<Comp
			data-slot="sidebar-menu-action"
			data-sidebar="menu-action"
			className={cn(
				"text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface peer-hover/menu-button:text-on-surface focus-visible:ring-primary/60 absolute top-2 right-1.5 flex aspect-square w-6 items-center justify-center rounded-full p-0 outline-none transition-transform focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0",
				"after:absolute after:-inset-2 md:after:hidden",
				"peer-data-[size=sm]/menu-button:top-1.5",
				"peer-data-[size=default]/menu-button:top-2",
				"peer-data-[size=lg]/menu-button:top-3",
				"group-data-[collapsible=icon]:hidden",
				showOnHover &&
					"peer-data-[active=true]/menu-button:text-on-secondary-container group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 data-[state=open]:opacity-100 md:opacity-0",
				className
			)}
			{...props}
		/>
	)
}

export function SidebarMenuBadge({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-menu-badge"
			data-sidebar="menu-badge"
			className={cn(
				"bg-tertiary-container text-on-tertiary-container pointer-events-none absolute right-2 flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums select-none",
				"peer-data-[size=sm]/menu-button:top-2",
				"peer-data-[size=default]/menu-button:top-2.5",
				"peer-data-[size=lg]/menu-button:top-3.5",
				"group-data-[collapsible=icon]:hidden",
				className
			)}
			{...props}
		/>
	)
}

export function SidebarMenuSkeleton({
	className,
	showIcon = false,
	...props
}: React.ComponentProps<"div"> & {
	showIcon?: boolean
}) {
	const id = React.useId()
	const width = React.useMemo(() => {
		let hash = 0
		for (let i = 0; i < id.length; i += 1) {
			hash = (hash * 31 + id.charCodeAt(i)) % 40
		}
		return `${50 + hash}%`
	}, [id])

	return (
		<div
			data-slot="sidebar-menu-skeleton"
			data-sidebar="menu-skeleton"
			className={cn("flex h-10 items-center gap-3 rounded-full px-3.5", className)}
			{...props}
		>
			{showIcon && <Skeleton className="size-4 rounded-full" data-sidebar="menu-skeleton-icon" />}
			<Skeleton
				className="h-4 max-w-(--skeleton-width) flex-1 rounded-full"
				data-sidebar="menu-skeleton-text"
				style={{ "--skeleton-width": width } as React.CSSProperties}
			/>
		</div>
	)
}

export function SidebarMenuSub({ className, ...props }: React.ComponentProps<"ul">) {
	return (
		<ul
			data-slot="sidebar-menu-sub"
			data-sidebar="menu-sub"
			className={cn(
				"my-1 flex min-w-0 flex-col gap-0.5 py-0.5 pl-3",
				"group-data-[collapsible=icon]:hidden",
				className
			)}
			{...props}
		/>
	)
}

export function SidebarMenuSubItem({ className, ...props }: React.ComponentProps<"li">) {
	return (
		<li
			data-slot="sidebar-menu-sub-item"
			data-sidebar="menu-sub-item"
			className={cn("group/menu-sub-item relative", className)}
			{...props}
		/>
	)
}

export function SidebarMenuSubButton({
	asChild = false,
	size = "md",
	isActive = false,
	className,
	...props
}: React.ComponentProps<"a"> & {
	asChild?: boolean
	size?: "sm" | "md"
	isActive?: boolean
}) {
	const Comp = asChild ? Slot : "a"

	return (
		<Comp
			data-slot="sidebar-menu-sub-button"
			data-sidebar="menu-sub-button"
			data-size={size}
			data-active={isActive}
			className={cn(
				"text-on-surface-variant hover:bg-on-surface/8 hover:text-on-surface focus-visible:ring-primary/60 flex h-9 w-full min-w-0 items-center gap-2.5 overflow-hidden rounded-full px-3 font-medium outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&>span:last-child]:truncate [&>svg]:size-[18px] [&>svg]:shrink-0",
				"data-[active=true]:bg-secondary-container data-[active=true]:text-on-secondary-container",
				size === "sm" && "h-8 text-xs",
				size === "md" && "text-sm",
				"group-data-[collapsible=icon]:hidden",
				className
			)}
			{...props}
		/>
	)
}
