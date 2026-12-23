import * as React from "react"

import * as TabsPrimitive from "@radix-ui/react-tabs"

import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { cn } from "@/app/shared/utils"

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
	return <TabsPrimitive.Root data-slot="tabs" className={cn("flex flex-col gap-4", className)} {...props} />
}

function TabsList({ className, children, ref, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
	const internalRef = React.useRef<HTMLDivElement>(null)

	const setRefs = React.useCallback(
		(node: HTMLDivElement | null) => {
			internalRef.current = node
			if (typeof ref === "function") {
				ref(node)
			} else if (ref) {
				ref.current = node
			}
		},
		[ref]
	)

	return (
		<TabsPrimitive.List
			ref={setRefs}
			data-slot="tabs-list"
			className={cn(
				"bg-surface-container-high text-on-surface-variant relative inline-flex h-11 w-fit items-center justify-center gap-1 rounded-full p-1",
				className
			)}
			{...props}
		>
			<SlidingIndicator containerRef={internalRef} activeSelector=':scope > [data-state="active"]' observeMutations />
			{children}
		</TabsPrimitive.List>
	)
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
	return (
		<TabsPrimitive.Trigger
			data-slot="tabs-trigger"
			className={cn(
				"text-on-surface-variant data-[state=inactive]:hover:text-on-surface data-[state=inactive]:hover:bg-on-surface/6 data-[state=active]:text-on-primary relative z-10 inline-flex h-full cursor-pointer items-center justify-center rounded-full px-4 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors duration-200 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-45",
				className
			)}
			{...props}
		/>
	)
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
	return <TabsPrimitive.Content data-slot="tabs-content" className={cn("mt-1 flex-1 outline-none", className)} {...props} />
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
