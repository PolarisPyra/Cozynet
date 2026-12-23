import React from "react"

import { M3CloverShape } from "@/app/shared/components/ui/m3-shapes"
import { cn } from "@/app/shared/utils"

type LayoutProps = React.HTMLAttributes<HTMLDivElement> & {
	children: React.ReactNode
}

export const Container = ({ className, children, ...props }: LayoutProps) => (
	<div
		className={cn(
			"relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-transparent lg:overflow-hidden",
			className
		)}
		{...props}
	>
		{children}
	</div>
)

type BodyProps = LayoutProps & {
	size?: "default" | "narrow" | "wide" | "full"
}

export const Body = ({ className, children, size: _size = "default", ...props }: BodyProps) => (
	<div className={cn("flex min-h-0 w-full flex-1 flex-col px-4 py-4 sm:px-6 lg:px-8", className)} {...props}>
		{children}
	</div>
)

export const FilterArea = ({ className, children, ...props }: LayoutProps) => (
	<div className={cn("mb-3.5 flex shrink-0 flex-col gap-3", className)} {...props}>
		{children}
	</div>
)

export const CardGrid = ({ className, children, ...props }: LayoutProps) => (
	<div
		className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 min-[2000px]:grid-cols-5", className)}
		{...props}
	>
		{children}
	</div>
)

type EmptyStateProps = {
	icon?: React.ReactNode
	title: string
	description?: string
	action?: React.ReactNode
	className?: string
}

export const EmptyState = ({ icon, title, description, action, className }: EmptyStateProps) => (
	<div
		className={cn(
			"bg-surface-container-low flex flex-col items-center justify-center rounded-[28px] px-8 py-14 text-center",
			className
		)}
	>
		{icon && (
			<div className="relative mb-5 flex size-16 items-center justify-center">
				<M3CloverShape className="text-primary-container absolute inset-0 size-full" />
				<div className="text-on-primary-container relative z-10 flex items-center justify-center [&>svg]:size-6">
					{icon}
				</div>
			</div>
		)}
		<h3 className="font-display text-on-surface text-lg font-bold tracking-tight">{title}</h3>
		{description && <p className="text-on-surface-variant mt-1.5 max-w-sm text-sm leading-relaxed">{description}</p>}
		{action && <div className="mt-5">{action}</div>}
	</div>
)

export default Container
