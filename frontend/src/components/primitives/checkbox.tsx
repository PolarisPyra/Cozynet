import * as React from "react"

import { CheckIcon, MinusIcon } from "@phosphor-icons/react"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { cn } from "@/app/shared/utils"

export type CheckedState = boolean | "indeterminate"

export interface CheckboxProps extends Omit<React.ComponentProps<"button">, "onChange" | "value" | "defaultChecked"> {
	checked?: CheckedState
	defaultChecked?: CheckedState
	onCheckedChange?: (checked: CheckedState) => void
}

export function Checkbox({
	checked,
	defaultChecked = false,
	onCheckedChange,
	className,
	disabled,
	onClick,
	...props
}: CheckboxProps) {
	const [currentChecked, setCurrentChecked] = useControllableState<CheckedState>({
		value: checked,
		defaultValue: defaultChecked,
		onChange: onCheckedChange
	})

	const isChecked = currentChecked === true
	const isIndeterminate = currentChecked === "indeterminate"
	const state = isIndeterminate ? "indeterminate" : isChecked ? "checked" : "unchecked"

	return (
		<button
			type="button"
			role="checkbox"
			aria-checked={isIndeterminate ? "mixed" : isChecked}
			data-slot="checkbox"
			data-state={state}
			disabled={disabled}
			onClick={event => {
				onClick?.(event)
				if (!event.defaultPrevented && !disabled) {
					setCurrentChecked(isIndeterminate ? true : !isChecked)
				}
			}}
			className={cn(
				"peer border-outline/70 bg-surface-container-low hover:border-on-surface/80 focus-visible:ring-primary/60 focus-visible:ring-offset-surface data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-on-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-on-primary inline-flex size-4.5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border-[1.5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-45",
				className
			)}
			{...props}
		>
			<span data-slot="checkbox-indicator" className="flex items-center justify-center text-current">
				{isIndeterminate ? (
					<MinusIcon weight="bold" className="size-3.5" />
				) : isChecked ? (
					<CheckIcon weight="bold" className="size-3.5" />
				) : null}
			</span>
		</button>
	)
}
