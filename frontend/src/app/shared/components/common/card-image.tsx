import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { useImageLoading } from "@/app/shared/hooks/use-image-loading"
import { cn } from "@/app/shared/utils"

interface CardImageProps {
	src: string
	alt: string
	width?: number
	height?: number
	className?: string
}

export function CardImage({ src, alt, width = 64, height = 64, className = "" }: CardImageProps) {
	const { imageLoaded, onImageLoad } = useImageLoading()

	return (
		<div className={cn("bg-surface relative h-16 w-16 shrink-0 overflow-hidden rounded-md", className)}>
			{!imageLoaded && <Skeleton className="absolute inset-0 rounded-md" />}
			<img
				width={width}
				height={height}
				src={src}
				alt={alt}
				className={cn("h-full w-full object-cover", !imageLoaded && "opacity-0")}
				onLoad={onImageLoad}
			/>
		</div>
	)
}
