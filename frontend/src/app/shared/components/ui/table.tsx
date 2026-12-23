import * as React from "react"

import { cn } from "@/app/shared/utils"

interface TableProps extends React.ComponentProps<"table"> {
	containerClassName?: string
}

function Table({ className, containerClassName, ...props }: TableProps) {
	return (
		<div
			data-slot="table-container"
			className={cn(
				"bg-surface-container-low relative w-full overflow-x-auto rounded-[28px] px-3 pt-1.5 pb-2.5 [scrollbar-gutter:stable] lg:max-h-full",
				containerClassName
			)}
		>
			<table
				data-slot="table"
				className={cn(
					"w-full caption-bottom border-separate border-spacing-x-0 border-spacing-y-[5px] text-sm lg:[&_tbody_tr]:h-[var(--table-row-height,auto)]",
					className
				)}
				{...props}
			/>
		</div>
	)
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
	return <thead data-slot="table-header" className={cn(className)} {...props} />
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
	return <tbody data-slot="table-body" className={cn(className)} {...props} />
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
	return (
		<tfoot
			data-slot="table-footer"
			className={cn("text-on-surface font-medium", className)}
			{...props}
		/>
	)
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
	return <tr data-slot="table-row" className={cn("group/row", className)} {...props} />
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
	return (
		<th
			data-slot="table-head"
			className={cn(
				"font-display text-on-surface-variant h-9 px-3.5 text-left align-middle text-[11px] font-bold tracking-[0.06em] uppercase whitespace-nowrap first:pl-4 last:pr-4 [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
				className
			)}
			{...props}
		/>
	)
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
	return (
		<td
			data-slot="table-cell"
			className={cn(
				"bg-surface-container-high/60 group-hover/row:bg-surface-container-highest group-data-[state=selected]/row:bg-secondary-container/60 m3-effects-fast px-3.5 py-1.5 align-middle whitespace-nowrap first:rounded-l-[5px] first:pl-4 last:rounded-r-[5px] last:pr-4 group-first/row:first:rounded-tl-[20px] group-first/row:last:rounded-tr-[20px] group-last/row:first:rounded-bl-[20px] group-last/row:last:rounded-br-[20px] [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
				className
			)}
			{...props}
		/>
	)
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
	return (
		<caption data-slot="table-caption" className={cn("text-on-surface-variant mt-3 text-xs", className)} {...props} />
	)
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption }
