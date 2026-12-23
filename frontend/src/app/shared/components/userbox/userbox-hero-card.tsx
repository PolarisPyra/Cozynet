import type { ReactNode } from "react"

import { ArrowCounterClockwiseIcon, CheckIcon, SparkleIcon } from "@phosphor-icons/react"

import type { UserboxMediaVariant } from "@/app/shared/components/userbox/userbox-catalog"
import { cn } from "@/app/shared/utils"

interface UserboxHeroCardProps {
	eyebrow: string
	title: string
	imageUrl?: string | null
	fallbackIcon?: ReactNode
	isModified?: boolean
	onRevert?: () => void
	mediaVariant?: UserboxMediaVariant
	extra?: ReactNode
}

const FRAME_CLASS_BY_VARIANT: Record<UserboxMediaVariant, string> = {
	wide: "h-20 w-full sm:w-88 px-3.5 py-2",
	video: "aspect-video w-full sm:w-48 p-1.5",
	square: "size-20 sm:size-24 shrink-0 p-2.5"
}

export function UserboxHeroCard({
	eyebrow,
	title,
	imageUrl,
	fallbackIcon,
	isModified = false,
	onRevert,
	mediaVariant = "wide",
	extra
}: UserboxHeroCardProps) {
	return (
		<div
			className={cn(
				"m3-spring-fast relative flex shrink-0 flex-col gap-4 overflow-hidden rounded-[24px] p-4 sm:flex-row sm:items-center sm:justify-between",
				isModified ? "bg-surface-container-high" : "bg-surface-container-low"
			)}
		>
			<div className="relative z-10 flex min-w-0 flex-1 flex-col gap-4 sm:flex-row sm:items-center">
				<div
					className={cn(
						"relative flex items-center justify-center overflow-hidden rounded-[18px]",
						isModified
							? "bg-surface-container-highest"
							: "bg-surface-container-lowest dark:bg-surface-container-high",
						FRAME_CLASS_BY_VARIANT[mediaVariant]
					)}
				>
					{imageUrl ? (
						<img
							src={imageUrl}
							alt={title}
							className={cn(
								"relative z-10 max-h-full max-w-full object-contain",
								mediaVariant === "video" && "rounded-[10px]"
							)}
						/>
					) : (
						<div className="text-on-surface-variant flex items-center justify-center opacity-40">
							{fallbackIcon ?? <span className="text-xs font-medium">Empty</span>}
						</div>
					)}
				</div>

				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-on-surface-variant text-[11px] font-bold tracking-wider uppercase">{eyebrow}</span>
						{isModified ? (
							<span className="bg-primary text-on-primary inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold">
								<SparkleIcon className="size-3.5" />
								Previewing
							</span>
						) : (
							<span className="bg-surface-container-highest text-on-surface inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
								<CheckIcon weight="bold" className="text-primary size-3.5" />
								Equipped
							</span>
						)}
					</div>

					<h3 className="m3-title-large text-on-surface truncate" title={title}>
						{title}
					</h3>

					{extra}
				</div>
			</div>

			{isModified && onRevert && (
				<button
					type="button"
					onClick={onRevert}
					className="m3-spring-fast bg-surface-container-highest text-on-surface hover:bg-primary hover:text-on-primary relative z-10 inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 self-start rounded-full px-4 text-xs font-semibold sm:self-center"
				>
					<ArrowCounterClockwiseIcon className="size-4" />
					Revert
				</button>
			)}
		</div>
	)
}
