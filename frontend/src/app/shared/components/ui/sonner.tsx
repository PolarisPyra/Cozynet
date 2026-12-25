import { CheckIcon, CircleNotchIcon, InfoIcon, WarningIcon, XIcon } from "@phosphor-icons/react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

import { useTheme } from "@/app/shared/components/theme-provider"

const ToastBadge = ({ className, children }: { className: string; children: React.ReactNode }) => (
	<span className={`inline-flex size-9 shrink-0 items-center justify-center rounded-[12px] ${className}`}>
		{children}
	</span>
)

const Toaster = ({ ...props }: ToasterProps) => {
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
					<ToastBadge className="text-success [background:color-mix(in_srgb,var(--success)_18%,var(--md-surface-container-highest))]">
						<CheckIcon weight="bold" className="size-[18px]" />
					</ToastBadge>
				),
				info: (
					<ToastBadge className="bg-primary-container text-on-primary-container">
						<InfoIcon weight="bold" className="size-[18px]" />
					</ToastBadge>
				),
				warning: (
					<ToastBadge className="text-warning [background:color-mix(in_srgb,var(--warning)_18%,var(--md-surface-container-highest))]">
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

export { Toaster }
