import * as React from "react"

interface UseControllableStateOptions<T> {
	value?: T
	defaultValue: T
	onChange?: (value: T) => void
}

export function useControllableState<T>({
	value,
	defaultValue,
	onChange
}: UseControllableStateOptions<T>): [T, (next: T | ((prev: T) => T)) => void] {
	const [uncontrolled, setUncontrolled] = React.useState<T>(defaultValue)
	const isControlled = value !== undefined
	const currentValue = isControlled ? value : uncontrolled

	const onChangeRef = React.useRef(onChange)
	React.useLayoutEffect(() => {
		onChangeRef.current = onChange
	})

	const currentRef = React.useRef(currentValue)
	React.useLayoutEffect(() => {
		currentRef.current = currentValue
	})

	const setValue = React.useCallback(
		(next: T | ((prev: T) => T)) => {
			const resolved = typeof next === "function" ? (next as (prev: T) => T)(currentRef.current) : next
			if (Object.is(resolved, currentRef.current)) return
			if (!isControlled) {
				currentRef.current = resolved
				setUncontrolled(resolved)
			}
			onChangeRef.current?.(resolved)
		},
		[isControlled]
	)

	return [currentValue, setValue]
}
