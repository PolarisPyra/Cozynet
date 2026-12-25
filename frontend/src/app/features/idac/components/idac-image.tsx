import { type ReactNode, useState } from "react"

import { cn, idacAssetUrl } from "@/app/shared/utils"

interface IdacImageProps {
	folder: string
	imagePath: string | null | undefined
	alt: string
	className?: string
	imgClassName?: string
	fallback?: ReactNode
}

export function IdacImage({ folder, imagePath, alt, className, imgClassName, fallback }: IdacImageProps) {
	const src = idacAssetUrl(folder, imagePath)
	const [failedSrc, setFailedSrc] = useState<string | null>(null)

	if (!src || failedSrc === src) {
		return (
			<div
				className={cn(
					"bg-surface-container-high text-on-surface-variant/60 flex items-center justify-center",
					className
				)}
			>
				{fallback}
			</div>
		)
	}

	return (
		<div className={cn("overflow-hidden", className)}>
			<img
				src={src}
				alt={alt}
				loading="lazy"
				decoding="async"
				onError={() => setFailedSrc(src)}
				className={cn("h-full w-full object-contain", imgClassName)}
			/>
		</div>
	)
}
