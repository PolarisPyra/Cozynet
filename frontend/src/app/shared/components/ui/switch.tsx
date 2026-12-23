"use client"

import * as React from "react"

import { CheckIcon } from "@phosphor-icons/react"
import * as SwitchPrimitive from "@radix-ui/react-switch"

import { cn } from "@/app/shared/utils"

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
	return (
		<SwitchPrimitive.Root
			data-slot="switch"
			className={cn(
				"group/switch peer relative inline-flex h-8 w-[3.25rem] shrink-0 cursor-pointer items-center rounded-full p-0 transition-colors duration-250 ease-out outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 data-[state=checked]:bg-primary data-[state=unchecked]:bg-outline-variant/75 dark:data-[state=unchecked]:bg-outline-variant/90 motion-reduce:transition-none",
				className
			)}
			{...props}
		>
			<SwitchPrimitive.Thumb
				data-slot="switch-thumb"
				className="pointer-events-none relative left-[0.125rem] flex size-7 items-center justify-center transition-transform duration-350 ease-[cubic-bezier(0.34,1.45,0.64,1)] data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0 motion-reduce:transition-none"
			>
				<span
					aria-hidden="true"
					className="flex items-center justify-center rounded-full transition-[width,height,background-color,box-shadow] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-data-[state=checked]/switch:size-6 group-data-[state=checked]/switch:bg-on-primary group-data-[state=checked]/switch:shadow-sm group-data-[state=unchecked]/switch:size-4 group-data-[state=unchecked]/switch:bg-on-surface-variant group-data-[state=checked]/switch:group-active/switch:size-7 group-data-[state=unchecked]/switch:group-active/switch:size-7 motion-reduce:transition-none"
				>
					<CheckIcon
						weight="bold"
						className="text-primary size-3.5 transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-data-[state=checked]/switch:scale-100 group-data-[state=checked]/switch:rotate-0 group-data-[state=checked]/switch:opacity-100 group-data-[state=unchecked]/switch:scale-0 group-data-[state=unchecked]/switch:-rotate-45 group-data-[state=unchecked]/switch:opacity-0 motion-reduce:transition-none"
					/>
				</span>
			</SwitchPrimitive.Thumb>
		</SwitchPrimitive.Root>
	)
}

export { Switch }
