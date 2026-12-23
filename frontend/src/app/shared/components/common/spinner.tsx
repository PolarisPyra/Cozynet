import { M3LoadingIndicator } from "@/app/shared/components/ui/m3-shapes"
import { cn } from "@/app/shared/utils"

interface SpinnerProps {
	size?: number
	color?: string
	className?: string
}

const Spinner = ({ size = 44, color, className }: SpinnerProps) => {
	const isInline = color === "currentColor" || size < 24
	const normalizedSize = isInline ? size : Math.max(size, 44)
	return (
		<M3LoadingIndicator
			size={normalizedSize}
			contained={!isInline}
			className={cn(isInline && "text-current", className)}
		/>
	)
}

export default Spinner
