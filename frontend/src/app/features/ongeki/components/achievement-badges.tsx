import { CDN } from "@/app/shared/utils/constants"
import { getOngekiGrade } from "@/app/shared/utils/ongeki"

interface OngekiAchievementBadgesProps {
	isFullCombo: number
	isAllBreak: number
	isFullBell: number
	techScore: number
}

export const OngekiAchievementBadges = function ({
	isFullCombo,
	isAllBreak,
	isFullBell,
	techScore
}: OngekiAchievementBadgesProps) {
	const grade = getOngekiGrade(techScore)

	return (
		<div className="flex flex-nowrap items-center gap-1.5">
			{isAllBreak === 1 ? (
				<img
					src={`${CDN}/ongeki/badges/filled/${techScore >= 1010000 ? "allbreakplus" : "allbreak"}.webp`}
					alt={techScore >= 1010000 ? "AB+ Badge" : "AB Badge"}
					className="size-5.5 object-contain"
				/>
			) : isFullCombo === 1 ? (
				<img
					src={`${CDN}/ongeki/badges/filled/fullcombo.webp`}
					alt="FC Badge"
					className="size-5.5 object-contain"
				/>
			) : null}

			{isFullBell === 1 && (
				<img
					src={`${CDN}/ongeki/badges/filled/fullbell.webp`}
					alt="FB Badge"
					className="size-5.5 object-contain"
				/>
			)}

			<img
				src={`${CDN}/ongeki/badges/filled/${grade}.webp`}
				alt={`${grade} Badge`}
				className="size-5.5 object-contain"
			/>
		</div>
	)
}

export default OngekiAchievementBadges
