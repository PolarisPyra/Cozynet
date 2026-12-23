import React from "react"

const StatCard = ({
	name,
	icon: Icon,
	value,
	color
}: {
	name: string
	icon: React.ElementType
	value: string | number
	color?: string
}) => {
	return (
		<div className="bg-surface-container-low rounded-[24px] p-5">
			<div className="flex items-center justify-between gap-2">
				<span className="text-on-surface-variant text-xs font-semibold tracking-wide">{name}</span>
				<span
					className="bg-primary-container/75 text-on-primary-container flex size-9 shrink-0 items-center justify-center rounded-[14px]"
					style={color ? { backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`, color } : undefined}
				>
					<Icon size={20} />
				</span>
			</div>
			<p className="font-display text-on-surface mt-3 text-3xl font-bold tracking-tight tabular-nums">{value}</p>
		</div>
	)
}

export default StatCard
