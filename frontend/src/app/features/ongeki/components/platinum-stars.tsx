import { useOngekiInterfacePictures } from "@/app/features/ongeki/hooks/use-interface-pictures"
import { cn } from "@/app/shared/utils"

const STAR_COUNT = 5

export const PlatinumStars = ({ count, className }: { count: number; className?: string }) => {
	const src = useOngekiInterfacePictures()("badges", "platinumstar")
	if (!src) return null

	return (
		<div className={cn("flex shrink-0 items-center gap-0.5", className)}>
			{Array.from({ length: STAR_COUNT }, (_, i) => {
				const filled = i < count

				return (
					<img
						key={i}
						aria-hidden
						className={cn("inline-block size-3.5 object-contain", !filled && "opacity-30 grayscale")}
						src={src}
						alt={filled ? "Filled Star" : "Empty Star"}
					/>
				)
			})}
		</div>
	)
}
