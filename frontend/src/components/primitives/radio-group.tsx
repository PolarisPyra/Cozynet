import * as React from "react"

import { useControllableState } from "@/components/hooks/use-controllable-state"
import { RadioIndicator } from "@/components/primitives/radio-indicator"
import { cn } from "@/app/shared/utils"

interface RadioGroupContextValue {
	value: string
	onValueChange: (value: string) => void
	name?: string
	disabled?: boolean
}

const RadioGroupContext = React.createContext<RadioGroupContextValue | null>(null)

export interface RadioGroupProps extends React.ComponentProps<"div"> {
	value?: string
	defaultValue?: string
	onValueChange?: (value: string) => void
	name?: string
	disabled?: boolean
}

export function RadioGroup({
	value,
	defaultValue = "",
	onValueChange,
	name,
	disabled,
	className,
	...props
}: RadioGroupProps) {
	const [currentValue, setCurrentValue] = useControllableState({
		value,
		defaultValue,
		onChange: onValueChange
	})

	return (
		<RadioGroupContext.Provider value={{ value: currentValue, onValueChange: setCurrentValue, name, disabled }}>
			<div data-slot="radio-group" role="radiogroup" className={cn("grid gap-2.5", className)} {...props} />
		</RadioGroupContext.Provider>
	)
}

export interface RadioGroupItemProps extends Omit<React.ComponentProps<"button">, "value"> {
	value: string
}

export function RadioGroupItem({ value, disabled, className, onClick, ...props }: RadioGroupItemProps) {
	const ctx = React.useContext(RadioGroupContext)
	const checked = ctx?.value === value
	const isDisabled = disabled || ctx?.disabled

	return (
		<button
			type="button"
			role="radio"
			aria-checked={checked}
			data-slot="radio-group-item"
			data-state={checked ? "checked" : "unchecked"}
			disabled={isDisabled}
			onClick={event => {
				onClick?.(event)
				if (!event.defaultPrevented && !isDisabled) {
					ctx?.onValueChange(value)
				}
			}}
			className={cn(
				"m3-effects-fast focus-visible:ring-primary/60 focus-visible:ring-offset-surface inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none hover:bg-on-surface/8 focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45",
				className
			)}
			{...props}
		>
			<RadioIndicator selected={checked} size="md" />
		</button>
	)
}
