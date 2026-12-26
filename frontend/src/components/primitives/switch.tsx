import * as React from "react"

import { CheckIcon } from "@phosphor-icons/react"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { cn } from "@/app/shared/utils"

export interface SwitchProps extends Omit<React.ComponentProps<"button">, "onChange" | "value"> {
	checked?: boolean
	defaultChecked?: boolean
	onCheckedChange?: (checked: boolean) => void
}

export function Switch({
	checked,
	defaultChecked = false,
	onCheckedChange,
	className,
	disabled,
	onClick,
	...props
}: SwitchProps) {
	const [isChecked, setIsChecked] = useControllableState({
		value: checked,
		defaultValue: defaultChecked,
		onChange: onCheckedChange
	})

	const state = isChecked ? "checked" : "unchecked"

	return (
		<button
			type="button"
			role="switch"
			aria-checked={isChecked}
			data-slot="switch"
			data-state={state}
			disabled={disabled}
			onClick={event => {
				onClick?.(event)
				if (!event.defaultPrevented && !disabled) {
					setIsChecked(!isChecked)
				}
			}}
			className={cn(
				"group/switch peer relative inline-flex h-8 w-[3.25rem] shrink-0 cursor-pointer items-center rounded-full p-0 transition-colors duration-250 ease-out outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 data-[state=checked]:bg-primary data-[state=unchecked]:bg-outline-variant/75 dark:data-[state=unchecked]:bg-outline-variant/90 motion-reduce:transition-none",
				className
			)}
			{...props}
		>
			<span
				data-slot="switch-thumb"
				data-state={state}
				className="pointer-events-none relative left-[0.125rem] flex size-7 items-center justify-center transition-transform duration-350 ease-[cubic-bezier(0.34,1.45,0.64,1)] data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0 motion-reduce:transition-none"
			>
				<span
					aria-hidden="true"
					className="flex items-center justify-center rounded-full transition-[width,height,background-color,box-shadow] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-data-[state=checked]/switch:size-6 group-data-[state=checked]/switch:bg-on-primary group-data-[state=checked]/switch:shadow-m3-1 group-data-[state=unchecked]/switch:size-4 group-data-[state=unchecked]/switch:bg-on-surface-variant group-data-[state=checked]/switch:group-active/switch:size-7 group-data-[state=unchecked]/switch:group-active/switch:size-7 motion-reduce:transition-none"
				>
					<CheckIcon
						weight="bold"
						className="text-primary size-3.5 transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-data-[state=checked]/switch:scale-100 group-data-[state=checked]/switch:rotate-0 group-data-[state=checked]/switch:opacity-100 group-data-[state=unchecked]/switch:scale-0 group-data-[state=unchecked]/switch:-rotate-45 group-data-[state=unchecked]/switch:opacity-0 motion-reduce:transition-none"
					/>
				</span>
			</span>
		</button>
	)
}
