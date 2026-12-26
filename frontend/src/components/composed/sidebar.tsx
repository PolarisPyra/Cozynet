import * as React from "react"

import { ListIcon, SidebarSimpleIcon } from "@/components/icons"

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/composed/sheet"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/composed/tooltip"
import { Button } from "@/components/primitives/button"
import { Slot } from "@/components/primitives/slot"
import { useIsMobile } from "@/app/shared/hooks/use-mobile"
import { cn } from "@/app/shared/utils"

const SIDEBAR_STORAGE_KEY = "cozynet-sidebar-open"
const SIDEBAR_WIDTH_REM = 16.75
const SIDEBAR_WIDTH = `${SIDEBAR_WIDTH_REM}rem`
const SIDEBAR_WIDTH_MOBILE = "18.5rem"
const SIDEBAR_PANEL_MARGIN_REM = 0.625
const SIDEBAR_KEYBOARD_SHORTCUT = "b"

// M3 Emphasized Decelerate for spatial container slides without left-edge overshoot
const SIDEBAR_SLIDE: KeyframeAnimationOptions = {
	duration: 350,
	easing: "cubic-bezier(0.05, 0.7, 0.1, 1)"
}

type SidebarContextProps = {
	state: "expanded" | "collapsed"
	open: boolean
	setOpen: (open: boolean | ((value: boolean) => boolean)) => void
	openMobile: boolean
	setOpenMobile: (open: boolean) => void
	isMobile: boolean
	toggleSidebar: () => void
	contentScrolled: boolean
	setContentScrolled: (scrolled: boolean) => void
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null)

export function useSidebar() {
	const context = React.useContext(SidebarContext)
	if (!context) {
		throw new Error("useSidebar must be used within a SidebarProvider.")
	}
	return context
}

function readStoredSidebarOpen(fallback: boolean): boolean {
	if (typeof window === "undefined") return fallback
	try {
		const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY)
		if (saved === "true") return true
		if (saved === "false") return false
	} catch {
		// Ignore storage access errors
	}
	return fallback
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
	const [contentScrolled, setContentScrolled] = React.useState(false)
	const [_open, _setOpen] = React.useState(() => readStoredSidebarOpen(defaultOpen))

	const open = openProp ?? _open
	const setOpen = React.useCallback(
		(value: boolean | ((value: boolean) => boolean)) => {
			const openState = typeof value === "function" ? value(open) : value
			if (setOpenProp) {
				setOpenProp(openState)
			} else {
				_setOpen(openState)
			}

			try {
				window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(openState))
			} catch {
				// Ignore storage access errors
			}
		},
		[setOpenProp, open]
	)

	const toggleSidebar = React.useCallback(() => {
		return isMobile ? setOpenMobile(prev => !prev) : setOpen(prev => !prev)
	}, [isMobile, setOpen, setOpenMobile])

	React.useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key.toLowerCase() === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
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
			toggleSidebar,
			contentScrolled,
			setContentScrolled
		}),
		[state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar, contentScrolled]
	)

	return (
		<SidebarContext.Provider value={contextValue}>
			<TooltipProvider delayDuration={0}>
				<div
					data-slot="sidebar-wrapper"
					style={
						{
							"--sidebar-width": SIDEBAR_WIDTH,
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

function useSidebarSlide(
	ref: React.RefObject<HTMLElement | null>,
	{ side = "left", deltaRem = SIDEBAR_WIDTH_REM }: { side?: "left" | "right"; deltaRem?: number } = {}
) {
	const { open, isMobile } = useSidebar()
	const previousOpen = React.useRef(open)

	React.useLayoutEffect(() => {
		if (previousOpen.current === open) return
		previousOpen.current = open

		const element = ref.current
		if (!element || isMobile || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

		const currentX = new DOMMatrixReadOnly(getComputedStyle(element).transform).m41
		const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize)
		const shiftPx = deltaRem * rootFontSize
		const fromX = currentX + (open === (side === "left") ? -shiftPx : shiftPx)

		for (const animation of element.getAnimations()) animation.cancel()
		element.animate([{ transform: `translateX(${fromX}px)` }, { transform: "translateX(0)" }], SIDEBAR_SLIDE)
	}, [ref, side, deltaRem, open, isMobile])
}

export function Sidebar({
	side = "left",
	collapsible = "offcanvas",
	className,
	children,
	...props
}: React.ComponentProps<"aside"> & {
	side?: "left" | "right"
	collapsible?: "offcanvas" | "none"
}) {
	const { isMobile, state, openMobile, setOpenMobile } = useSidebar()
	const containerRef = React.useRef<HTMLDivElement>(null)
	useSidebarSlide(containerRef, { side, deltaRem: SIDEBAR_WIDTH_REM })

	if (collapsible === "none") {
		return (
			<aside
				aria-label="Primary navigation"
				data-slot="sidebar"
				className={cn("bg-shell text-on-surface relative flex h-full w-(--sidebar-width) shrink-0 flex-col", className)}
				{...props}
			>
				{children}
			</aside>
		)
	}

	if (isMobile) {
		return (
			<Sheet open={openMobile} onOpenChange={setOpenMobile}>
				<SheetContent
					data-sidebar="sidebar"
					data-slot="sidebar"
					data-mobile="true"
					className="bg-surface-container-low text-on-surface shadow-m3-3 w-(--sidebar-width) gap-0 p-0 [&>button]:hidden"
					style={
						{
							"--sidebar-width": SIDEBAR_WIDTH_MOBILE
						} as React.CSSProperties
					}
					side={side}
				>
					<SheetHeader className="sr-only">
						<SheetTitle>Navigation</SheetTitle>
						<SheetDescription>Application navigation drawer.</SheetDescription>
					</SheetHeader>
					<nav
						aria-label="Primary navigation"
						className="relative flex h-[var(--visual-viewport-height,100svh)] min-h-0 w-full flex-col overflow-hidden"
					>
						{children}
					</nav>
				</SheetContent>
			</Sheet>
		)
	}

	return (
		<div
			className="group peer text-on-surface hidden md:block"
			data-state={state}
			data-collapsible={state === "collapsed" ? collapsible : ""}
			data-side={side}
			data-slot="sidebar"
		>
			<div
				data-slot="sidebar-gap"
				className={cn(
					"relative w-(--sidebar-width) bg-transparent",
					"group-data-[collapsible=offcanvas]:w-0",
					"group-data-[side=right]:rotate-180"
				)}
			/>
			<aside
				ref={containerRef}
				aria-label="Primary navigation"
				aria-hidden={state === "collapsed"}
				inert={state === "collapsed"}
				data-slot="sidebar-container"
				className={cn(
					"fixed inset-y-0 z-10 hidden h-[var(--visual-viewport-height,100dvh)] w-(--sidebar-width) md:flex",
					side === "left"
						? "left-0 group-data-[collapsible=offcanvas]:-translate-x-full"
						: "right-0 group-data-[collapsible=offcanvas]:translate-x-full",
					className
				)}
				{...props}
			>
				<div
					data-sidebar="sidebar"
					data-slot="sidebar-inner"
					className="bg-shell relative flex h-full w-full flex-col"
				>
					{children}
				</div>
			</aside>
		</div>
	)
}

export function SidebarTrigger({ className, onClick, ...props }: React.ComponentProps<typeof Button>) {
	const { toggleSidebar, open, openMobile, isMobile } = useSidebar()
	const isOpen = isMobile ? openMobile : open

	return (
		<Button
			type="button"
			data-sidebar="trigger"
			data-slot="sidebar-trigger"
			aria-expanded={isOpen}
			aria-label={isOpen ? "Close navigation" : "Open navigation"}
			variant="ghost"
			size="icon"
			className={cn("size-10 rounded-full", className)}
			onClick={event => {
				onClick?.(event)
				toggleSidebar()
			}}
			{...props}
		>
			<ListIcon weight="bold" className="size-5 md:hidden" />
			<SidebarSimpleIcon weight={isOpen ? "fill" : "regular"} className="hidden size-5 md:block" />
			<span className="sr-only">{isOpen ? "Close navigation" : "Open navigation"}</span>
		</Button>
	)
}

export function SidebarPanel({ className, children }: { className?: string; children: React.ReactNode }) {
	const { open } = useSidebar()
	const panelRef = React.useRef<HTMLDivElement>(null)
	useSidebarSlide(panelRef, { deltaRem: SIDEBAR_WIDTH_REM - SIDEBAR_PANEL_MARGIN_REM })

	return (
		<div
			className={cn(
				"relative flex min-h-0 min-w-0 flex-1 flex-col md:my-2.5 md:mr-2.5",
				!open && "md:ml-2.5"
			)}
		>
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

export function SidebarHeader({ className, children, ...props }: React.ComponentProps<"div">) {
	const { isMobile } = useSidebar()

	return (
		<div
			data-slot="sidebar-header"
			data-sidebar="header"
			className={cn(
				"pointer-events-none absolute inset-x-0 top-0 z-20 pt-4 pb-6",
				isMobile ? "px-3" : "pr-5 pl-3"
			)}
			{...props}
		>
			<div
				aria-hidden="true"
				className={cn(
					"pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-b from-65% via-85% to-transparent",
					isMobile
						? "right-0 from-surface-container-low via-surface-container-low/90"
						: "right-2.5 from-shell via-shell/90"
				)}
			/>
			{!isMobile && (
				<div
					aria-hidden="true"
					className="from-shell pointer-events-none absolute top-0 right-0 h-6 w-3 bg-gradient-to-b to-transparent"
				/>
			)}
			<div className={cn("pointer-events-auto relative flex flex-col gap-2", className)}>{children}</div>
		</div>
	)
}

export function SidebarFooter({ className, children, ...props }: React.ComponentProps<"div">) {
	const { contentScrolled, isMobile } = useSidebar()

	return (
		<div
			data-slot="sidebar-footer"
			data-sidebar="footer"
			data-scrolled={contentScrolled ? "true" : "false"}
			className={cn(
				"pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col pt-6 pb-2.5",
				isMobile ? "px-3" : "pr-5 pl-3",
				className
			)}
			{...props}
		>
			<div
				aria-hidden="true"
				className={cn(
					"pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-t from-65% via-85% to-transparent",
					isMobile
						? "right-0 from-surface-container-low via-surface-container-low/90"
						: "right-2.5 from-shell via-shell/90"
				)}
			/>
			{!isMobile && (
				<div
					aria-hidden="true"
					className="from-shell pointer-events-none absolute right-0 bottom-0 h-6 w-3 bg-gradient-to-t to-transparent"
				/>
			)}
			<div className="pointer-events-auto relative">{children}</div>
		</div>
	)
}

export function SidebarSeparator({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			role="separator"
			data-slot="sidebar-separator"
			data-sidebar="separator"
			className={cn("bg-outline-variant/55 mx-3.5 my-1 h-px w-auto shrink-0", className)}
			{...props}
		/>
	)
}

export function SidebarContent({ className, onScroll, ...props }: React.ComponentProps<"div">) {
	const { contentScrolled, setContentScrolled } = useSidebar()

	const handleScroll: React.UIEventHandler<HTMLDivElement> = event => {
		onScroll?.(event)
		const top = event.currentTarget.scrollTop
		if (!contentScrolled && top > 24) {
			setContentScrolled(true)
		} else if (contentScrolled && top < 4) {
			setContentScrolled(false)
		}
	}

	return (
		<div
			data-slot="sidebar-content"
			data-sidebar="content"
			onScroll={handleScroll}
			className={cn(
				"flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 pt-[4.5rem] pb-[4.75rem] [scrollbar-gutter:stable]",
				className
			)}
			{...props}
		/>
	)
}

export function SidebarGroup({ className, ...props }: React.ComponentProps<"section">) {
	return (
		<section
			data-slot="sidebar-group"
			data-sidebar="group"
			className={cn("relative flex w-full min-w-0 flex-col gap-0.5", className)}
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
				"font-display text-on-surface-variant flex h-8 shrink-0 items-center px-3.5 text-xs leading-snug font-semibold tracking-[0.01em] select-none [&>svg]:size-4 [&>svg]:shrink-0",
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
			className={cn("flex w-full min-w-0 flex-col gap-1.5", className)}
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
	"peer/menu-button m3-state-layer flex w-full cursor-pointer items-center gap-3 overflow-hidden rounded-full px-3.5 text-left text-sm leading-snug font-medium text-on-surface-variant outline-none select-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-1 focus-visible:ring-offset-shell hover:text-on-surface active:scale-[0.985] disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 data-[active=true]:bg-secondary-container data-[active=true]:text-on-secondary-container data-[active=true]:hover:text-on-secondary-container data-[active=true]:font-semibold [&>span:last-child]:truncate [&>svg]:size-5 [&>svg]:shrink-0"

const SIDEBAR_MENU_BUTTON_MOTION = {
	spring: "m3-spring-fast",
	emphasized:
		"transition-[height,padding,gap,box-shadow,background-color,color,transform] duration-[280ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
} as const

const SIDEBAR_MENU_BUTTON_SIZES = {
	default: "h-11 text-sm",
	sm: "h-9 text-xs",
	lg: "h-14 text-sm"
} as const

export interface SidebarMenuButtonProps extends React.ComponentProps<"button"> {
	asChild?: boolean
	isActive?: boolean
	size?: keyof typeof SIDEBAR_MENU_BUTTON_SIZES
	motion?: keyof typeof SIDEBAR_MENU_BUTTON_MOTION
	tooltip?: string | React.ComponentProps<typeof TooltipContent>
}

export function SidebarMenuButton({
	asChild = false,
	isActive = false,
	size = "default",
	motion = "spring",
	tooltip,
	className,
	...props
}: SidebarMenuButtonProps) {
	const Comp = asChild ? Slot : "button"

	const button = (
		<Comp
			data-slot="sidebar-menu-button"
			data-sidebar="menu-button"
			data-size={size}
			data-active={isActive}
			className={cn(
				SIDEBAR_MENU_BUTTON_BASE,
				SIDEBAR_MENU_BUTTON_MOTION[motion],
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
			<TooltipContent side="right" align="center" {...tooltipProps} />
		</Tooltip>
	)
}

export function SidebarMenuSub({ className, ...props }: React.ComponentProps<"ul">) {
	return (
		<ul
			data-slot="sidebar-menu-sub"
			data-sidebar="menu-sub"
			className={cn(
				"border-outline-variant/55 my-1.5 ml-3.5 flex min-w-0 flex-col gap-1 border-l py-0.5 pl-2.5",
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
				"m3-state-layer m3-spring-fast text-on-surface-variant hover:text-on-surface focus-visible:ring-primary/60 focus-visible:ring-offset-shell flex h-9 w-full min-w-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-full px-3 leading-snug font-medium outline-none select-none focus-visible:ring-2 focus-visible:ring-offset-1 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 [&>span:last-child]:truncate [&>svg]:size-5 [&>svg]:shrink-0",
				"data-[active=true]:bg-secondary-container data-[active=true]:text-on-secondary-container data-[active=true]:hover:text-on-secondary-container data-[active=true]:font-semibold",
				size === "sm" && "h-8 text-xs",
				size === "md" && "text-[13px]",
				className
			)}
			{...props}
		/>
	)
}
