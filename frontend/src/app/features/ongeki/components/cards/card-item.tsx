import { memo, useMemo, useRef } from "react"

import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/shared/components/ui/tooltip"
import { useIsMobile } from "@/app/shared/hooks/use-mobile"
import type { DB } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"

import { getSkillInfo } from "../../utils/skill-utils"
import { getCanvasStyles, getCardStyles, useCardEffects } from "./card-effects"

const SSR_RARITY = 3

export interface CardItemProps {
	item: DB.OngekiUserCard & DB.OngekiStaticCards
	onClick?: (item: DB.OngekiUserCard & DB.OngekiStaticCards) => void
	fitted?: boolean
}

interface CardImageProps {
	imageUrl: string | null
	alt: string
}

const CardImage = ({ imageUrl, alt }: CardImageProps) => {
	const imageStyles = useMemo(
		() => ({
			imageRendering: "auto" as const,
			WebkitBackfaceVisibility: "hidden" as const,
			backfaceVisibility: "hidden" as const,
			transform: "translateZ(0)",
			willChange: "transform" as const
		}),
		[]
	)

	if (!imageUrl) {
		return <Skeleton className="h-full w-full rounded-[18px]" />
	}

	return (
		<img
			src={imageUrl}
			alt={alt}
			loading="lazy"
			decoding="async"
			className="h-full w-full object-cover"
			style={imageStyles}
		/>
	)
}

interface CardOverlayProps {
	name: string | null
	level: number | null
	skillId: number | null
}

const CardOverlay = ({ name, level, skillId }: CardOverlayProps) => {
	const skill = getSkillInfo(skillId)

	return (
		<>
			{level && (
				<div className="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums backdrop-blur-xs">
					Lv. {level}
				</div>
			)}
			{skill && (
				<div className="absolute top-2 left-2">
					<Tooltip>
						<TooltipTrigger asChild>
							<div
								className={cn(
									"rounded-full px-2 py-0.5 text-[9px] font-bold tracking-wide text-white uppercase shadow-xs",
									skill.category === "Attack"
										? "bg-red-500"
										: skill.category === "Boost"
											? "bg-blue-500"
											: skill.category === "Guard"
												? "bg-emerald-600"
												: skill.category === "Support"
													? "bg-purple-600"
													: "bg-slate-600"
								)}
							>
								{skill.category}
							</div>
						</TooltipTrigger>
						<TooltipContent side="right" className="max-w-[220px] p-2.5">
							<div className="font-semibold">{skill.name}</div>
							<div className="mt-1 text-[11px] whitespace-pre-wrap opacity-90">{skill.info}</div>
						</TooltipContent>
					</Tooltip>
				</div>
			)}
			<div className="absolute right-0 bottom-0 left-0 bg-gradient-to-t from-black/85 via-black/65 to-transparent px-2.5 pt-4 pb-2">
				<div className="truncate text-center text-xs leading-tight font-semibold text-white">{name || "Unknown"}</div>
			</div>
		</>
	)
}

interface HolographicCanvasProps {
	enabled: boolean
	canvasRef: React.RefObject<HTMLCanvasElement | null>
}

const HolographicCanvas = ({ enabled, canvasRef }: HolographicCanvasProps) => {
	const canvasStyles = useMemo(() => getCanvasStyles(), [])

	if (!enabled) return null

	return (
		<canvas
			ref={canvasRef}
			className="pointer-events-none absolute inset-0 h-full w-full rounded-[18px] transition-opacity duration-300"
			style={canvasStyles}
		/>
	)
}

const CardItemBase = ({ item, onClick, fitted = false }: CardItemProps) => {
	const cardRef = useRef<HTMLDivElement>(null)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const isMobile = useIsMobile()

	const isSSR = item.rarity === SSR_RARITY

	const imageUrl = useMemo(() => (item.imagePath ? `${ASSETS.ongeki}/card/${item.imagePath}` : null), [item.imagePath])

	const { handleMouseEnter, handleMouseMove, handleMouseLeave } = useCardEffects({
		enabled: isSSR,
		cardRef,
		canvasRef
	})

	const cardStyles = useMemo(() => getCardStyles(), [])

	const resolvedStyle = useMemo(
		() =>
			fitted
				? {
						...cardStyles,
						width: "min(100cqw, calc(100cqh * 0.75))",
						height: "min(100cqh, calc(100cqw * 1.333333))"
					}
				: cardStyles,
		[cardStyles, fitted]
	)

	return (
		<div
			className={cn(
				fitted ? "flex h-full min-h-0 w-full items-center justify-center [container-type:size]" : "w-full"
			)}
		>
			<div
				ref={cardRef}
				onMouseEnter={isMobile ? undefined : handleMouseEnter}
				onMouseMove={isMobile ? undefined : handleMouseMove}
				onMouseLeave={isMobile ? undefined : handleMouseLeave}
				onClick={() => onClick?.(item)}
				draggable
				onDragStart={e => {
					e.dataTransfer.setData("application/json", JSON.stringify(item))
					e.dataTransfer.effectAllowed = "move"

					if (imageUrl) {
						const ghost = document.createElement("img")
						ghost.src = imageUrl
						ghost.style.width = "64px"
						ghost.style.height = "auto"
						ghost.style.position = "absolute"
						ghost.style.top = "-1000px"
						document.body.appendChild(ghost)
						e.dataTransfer.setDragImage(ghost, 32, 42)
						setTimeout(() => document.body.removeChild(ghost), 0)
					}
				}}
				className={cn(
					"bg-surface-container-high relative origin-center overflow-hidden rounded-[16px] transition-all duration-150 ease-out will-change-transform",
					!fitted && "aspect-[3/4] w-full",
					onClick && "cursor-pointer"
				)}
				style={resolvedStyle}
			>
				<CardImage imageUrl={imageUrl} alt={item.name || "Card"} />
				<HolographicCanvas enabled={isSSR && !isMobile} canvasRef={canvasRef} />
				<CardOverlay name={item.name} level={item.level} skillId={item.skillId} />
			</div>
		</div>
	)
}

const areItemsEqual = (prev: CardItemProps, next: CardItemProps) => {
	const prevItem = prev.item
	const nextItem = next.item

	return (
		prev.onClick === next.onClick &&
		prev.fitted === next.fitted &&
		prevItem.id === nextItem.id &&
		prevItem.imagePath === nextItem.imagePath &&
		prevItem.name === nextItem.name &&
		prevItem.level === nextItem.level &&
		prevItem.rarity === nextItem.rarity
	)
}

export const CardItem = memo(CardItemBase, areItemsEqual)
CardItem.displayName = "CardItem"
