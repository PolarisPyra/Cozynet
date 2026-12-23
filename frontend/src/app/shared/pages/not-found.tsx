import { ArrowLeftIcon } from "@phosphor-icons/react"
import { Link } from "react-router-dom"

import { Button } from "@/app/shared/components/ui/button"
import { M3SoftBurstShape } from "@/app/shared/components/ui/m3-shapes"

export const NotFound = () => {
	return (
		<div className="bg-surface text-on-surface flex h-dvh flex-col items-center justify-center overflow-hidden p-6">
			<div className="bg-surface-container-low w-full max-w-md rounded-[32px] p-9 text-center">
				<div className="relative mx-auto mb-6 flex size-24 items-center justify-center">
					<M3SoftBurstShape className="text-tertiary-container absolute inset-0 size-full" />
					<span className="font-display text-on-tertiary-container relative z-10 text-2xl font-bold tabular-nums">
						404
					</span>
				</div>
				<h1 className="m3-headline-small text-on-surface">Page not found</h1>
				<p className="text-on-surface-variant mt-2 text-sm leading-relaxed">
					The route you requested does not exist or may have been moved.
				</p>
				<div className="mt-7">
					<Button asChild size="lg">
						<Link to="/">
							<ArrowLeftIcon className="size-[18px]" />
							Return to home
						</Link>
					</Button>
				</div>
			</div>
		</div>
	)
}
