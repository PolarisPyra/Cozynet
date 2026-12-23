import type { ReactNode } from "react"

import { Body } from "@/app/shared/pages/layout/layout"
import { cn } from "@/app/shared/utils"

type UserboxPageShellProps = {
	children: ReactNode
	aside?: ReactNode
	asideTitle?: string
	asideDescription?: string
	asideBadge?: ReactNode
	toolbar?: ReactNode
	className?: string
	contentClassName?: string
}

export function UserboxPageShell({
	children,
	aside,
	asideTitle,
	asideDescription,
	asideBadge,
	toolbar,
	className,
	contentClassName
}: UserboxPageShellProps) {
	const hasAside = Boolean(aside)

	return (
		<Body className={cn("flex min-h-0 flex-1 flex-col py-4 lg:overflow-hidden", className)}>
			<div className="flex w-full min-h-0 flex-1 flex-col gap-4">
				{toolbar && <div className="w-full shrink-0">{toolbar}</div>}
				<div
					className={cn(
						"grid w-full min-h-0 flex-1 gap-4 xl:gap-5",
						hasAside
							? "grid-cols-1 lg:grid-cols-[clamp(18.5rem,21vw,29rem)_minmax(0,1fr)]"
							: "grid-cols-1"
					)}
				>
					{hasAside && (
						<aside className="flex min-h-0 min-w-0 flex-col">
							<div className="bg-surface-container-low flex min-h-0 flex-1 flex-col rounded-[28px] p-4 lg:overflow-hidden xl:p-5">
								{(asideTitle || asideDescription || asideBadge) && (
									<div className="mb-3 flex h-7 shrink-0 items-center justify-between gap-3">
										<div className="min-w-0">
											{asideTitle && (
												<h2 className="font-display text-on-surface text-base font-bold tracking-tight">
													{asideTitle}
												</h2>
											)}
											{asideDescription && (
												<p className="text-on-surface-variant mt-0.5 text-xs">{asideDescription}</p>
											)}
										</div>
										{asideBadge}
									</div>
								)}
								<div className="flex min-h-0 flex-1 flex-col">{aside}</div>
							</div>
						</aside>
					)}

					<section className={cn("flex min-h-0 min-w-0 flex-col", contentClassName)}>{children}</section>
				</div>
			</div>
		</Body>
	)
}

export function UserboxSetupRequired({ children }: { children: ReactNode }) {
	return (
		<Body className="flex min-h-[calc(100vh-10rem)] items-center justify-center">
			<div className="bg-surface-container-low w-full max-w-md rounded-[32px] p-8 text-center">
				<div className="font-display text-on-surface text-lg font-bold tracking-tight">Setup required</div>
				<p className="text-on-surface-variant mt-2 text-sm leading-relaxed">{children}</p>
			</div>
		</Body>
	)
}
