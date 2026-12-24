import { useOngekiInterfacePictures } from "@/app/features/ongeki/hooks/use-interface-pictures"
import { getOngekiGrade } from "@/app/shared/utils/ongeki"

interface OngekiAchievementBadgesProps {
	isFullCombo: number
	isAllBreak: number
	isFullBell: number
	techScore: number
}

const Badge = ({ name, alt }: { name: string; alt: string }) => {
	const src = useOngekiInterfacePictures()("badges", name)
	if (!src) return null

	return <img src={src} alt={alt} className="size-6.5 object-contain" />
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
				techScore >= 1010000 ? (
					<Badge name="allbreakplus" alt="AB+ Badge" />
				) : (
					<Badge name="allbreak" alt="AB Badge" />
				)
			) : isFullCombo === 1 ? (
				<Badge name="fullcombo" alt="FC Badge" />
			) : null}

			{isFullBell === 1 && <Badge name="fullbell" alt="FB Badge" />}

			<Badge name={grade} alt={`${grade} Badge`} />
		</div>
	)
}

export default OngekiAchievementBadges
