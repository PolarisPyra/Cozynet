import * as React from "react"

import { mergeRefs } from "@/components/hooks/use-merged-refs"
import { cn } from "@/app/shared/utils"

type AnyProps = Record<string, unknown>

function composeEventHandlers<E>(
	first?: (event: E) => void,
	second?: (event: E) => void
): (event: E) => void {
	return (event: E) => {
		first?.(event)
		second?.(event)
	}
}

function mergeSlotProps(slotProps: AnyProps, childProps: AnyProps): AnyProps {
	const merged: AnyProps = { ...slotProps, ...childProps }

	for (const key of Object.keys(slotProps)) {
		const slotVal = slotProps[key]
		const childVal = childProps[key]

		if (key === "className") {
			merged[key] = cn(slotVal as string | undefined, childVal as string | undefined)
		} else if (key === "style") {
			merged[key] = {
				...(slotVal as React.CSSProperties | undefined),
				...(childVal as React.CSSProperties | undefined)
			}
		} else if (/^on[A-Z]/.test(key) && typeof slotVal === "function" && typeof childVal === "function") {
			merged[key] = composeEventHandlers(
				slotVal as (event: unknown) => void,
				childVal as (event: unknown) => void
			)
		}
	}

	return merged
}

export interface SlotProps extends React.HTMLAttributes<HTMLElement> {
	children?: React.ReactNode
	ref?: React.Ref<HTMLElement>
}

export function Slot({ children, ref, ...slotProps }: SlotProps) {
	if (!React.isValidElement(children)) {
		return null
	}

	const child = children as React.ReactElement<AnyProps & { ref?: React.Ref<HTMLElement> }>
	const childProps = child.props ?? {}
	const mergedProps = mergeSlotProps(slotProps, childProps)
	const childRef = childProps.ref

	return React.cloneElement(child, {
		...mergedProps,
		ref: ref || childRef ? mergeRefs(ref, childRef) : undefined
	})
}
