import { useEffect, useState } from "react"

import { TrophyIcon } from "@phosphor-icons/react"

import { cn } from "@/app/shared/utils"
import { honorBackgrounds } from "@/app/shared/utils/chunithm"
import { CDN } from "@/app/shared/utils/constants"
import { TrophyRareType } from "@/app/shared/utils/enums"

interface TrophyBannerProps {
	label?: string | null
	imagePath?: string | null
	rareType?: TrophyRareType | number | null
	dimmed?: boolean
	className?: string
}

export function TrophyBanner({ label, imagePath, rareType, dimmed = false, className }: TrophyBannerProps) {
	const [customImgFailed, setCustomImgFailed] = useState(false)
	const [plateImgFailed, setPlateImgFailed] = useState(false)

	const hasCustomImage =
		Boolean(imagePath) && imagePath !== "null" && imagePath!.trim() !== "" && !customImgFailed

	const resolvedRareType = (rareType ?? TrophyRareType.Normal) as TrophyRareType
	const bgFile = honorBackgrounds[resolvedRareType] || honorBackgrounds[TrophyRareType.Normal]
	const plateUrl = bgFile ? `${CDN}/chunithm/honorBackgrounds/${bgFile}` : null

	useEffect(() => {
		setCustomImgFailed(false)
	}, [imagePath])

	useEffect(() => {
		setPlateImgFailed(false)
	}, [plateUrl])

	if (!label && !hasCustomImage) {
		return (
			<div className={cn("flex h-full w-full items-center justify-center", className)}>
				<TrophyIcon className="text-on-surface-variant size-5 opacity-30" />
			</div>
		)
	}

	if (hasCustomImage) {
		return (
			<div className={cn("relative flex h-full w-full items-center justify-center overflow-hidden", className)}>
				<img
					src={`${CDN}/chunithm/honorBackgrounds/${imagePath}`}
					alt={label || "Trophy"}
					loading="lazy"
					onError={() => setCustomImgFailed(true)}
					className={cn(
						"max-h-full max-w-full object-contain",
						dimmed && "opacity-55 grayscale-[30%]"
					)}
				/>
			</div>
		)
	}

	return (
		<div
			className={cn(
				"relative flex h-full w-full items-center justify-center overflow-hidden rounded-[8px]",
				dimmed && "opacity-60 grayscale-[25%]",
				className
			)}
		>
			{plateUrl && !plateImgFailed ? (
				<img
					src={plateUrl}
					alt=""
					aria-hidden="true"
					loading="lazy"
					onError={() => setPlateImgFailed(true)}
					className="pointer-events-none h-full w-full object-fill select-none"
				/>
			) : (
				<div className="bg-surface-container-high h-full w-full rounded-[8px]" />
			)}
			<span
				className={cn(
					"pointer-events-none absolute inset-x-3 truncate text-center text-[11px] font-bold leading-none select-none",
					plateUrl && !plateImgFailed
						? "text-[#1a1625] [text-shadow:0_0_4px_rgba(255,255,255,0.85)]"
						: "text-on-surface"
				)}
				title={label || undefined}
			>
				{label || "None"}
			</span>
		</div>
	)
}
