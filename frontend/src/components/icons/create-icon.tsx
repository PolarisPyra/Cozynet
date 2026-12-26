import * as React from "react"

export type IconWeight = "thin" | "light" | "regular" | "bold" | "fill" | "duotone"

export interface IconProps extends React.SVGProps<SVGSVGElement> {
	size?: number | string
	weight?: IconWeight
	filled?: boolean
}

export type Icon = React.ComponentType<IconProps>

export function createMaterialIcon(displayName: string, outlinePath: string, filledPath?: string): Icon {
	const resolvedFilledPath = filledPath ?? outlinePath

	const MaterialIcon: Icon = ({
		size,
		weight,
		filled,
		className,
		width,
		height,
		"aria-label": ariaLabel,
		"aria-labelledby": ariaLabelledBy,
		...props
	}) => {
		const useFill = filled === true || weight === "fill" || weight === "duotone"
		const d = useFill ? resolvedFilledPath : outlinePath
		const resolvedWidth = width ?? size ?? "1em"
		const resolvedHeight = height ?? size ?? "1em"

		return (
			<svg
				xmlns="http://www.w3.org/2000/svg"
				viewBox="0 0 24 24"
				width={resolvedWidth}
				height={resolvedHeight}
				fill="currentColor"
				aria-hidden={ariaLabel || ariaLabelledBy ? undefined : true}
				aria-label={ariaLabel}
				aria-labelledby={ariaLabelledBy}
				focusable="false"
				className={className}
				{...props}
			>
				<path d={d} />
			</svg>
		)
	}

	MaterialIcon.displayName = displayName
	return MaterialIcon
}
