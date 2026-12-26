import { CheckIcon, CircleNotchIcon, InfoIcon, WarningIcon, XIcon } from "@phosphor-icons/react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

import { useTheme } from "@/app/shared/components/theme-provider"

const ToastBadge = ({ className, children }: { className: string; children: React.ReactNode }) => (
	<span className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full ${className}`}>
		{children}
	</span>
)

export function Toaster({ ...props }: ToasterProps) {
	const { resolvedTheme } = useTheme()

	return (
		<Sonner
			theme={resolvedTheme as ToasterProps["theme"]}
			position="bottom-right"
			gap={10}
			offset="20px"
			className="toaster m3-toaster group"
			icons={{
				success: (
					<ToastBadge className="bg-tone-success text-on-tone-success">
						<CheckIcon weight="bold" className="size-[18px]" />
					</ToastBadge>
				),
				info: (
					<ToastBadge className="bg-primary-container text-on-primary-container">
						<InfoIcon weight="bold" className="size-[18px]" />
					</ToastBadge>
				),
				warning: (
					<ToastBadge className="bg-tone-warning text-on-tone-warning">
						<WarningIcon weight="bold" className="size-[18px]" />
					</ToastBadge>
				),
				error: (
					<ToastBadge className="bg-error-container text-on-error-container">
						<XIcon weight="bold" className="size-[18px]" />
					</ToastBadge>
				),
				loading: (
					<ToastBadge className="bg-secondary-container text-on-secondary-container">
						<CircleNotchIcon weight="bold" className="size-[18px] animate-spin" />
					</ToastBadge>
				)
			}}
			{...props}
		/>
	)
}
