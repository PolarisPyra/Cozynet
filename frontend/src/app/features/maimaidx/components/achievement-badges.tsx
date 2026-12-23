import { getMaimaiDxComboStatus, getMaimaiDxSyncStatus } from "@/app/shared/utils/maimai"

interface MaimaiAchievementBadgesProps {
	comboStatus?: number
	syncStatus?: number
}

export const MaimaiAchievementBadges = function ({ comboStatus, syncStatus }: MaimaiAchievementBadgesProps) {
	const comboStatusText = getMaimaiDxComboStatus(comboStatus)
	const syncStatusText = getMaimaiDxSyncStatus(syncStatus)

	if (!comboStatusText && !syncStatusText) return null

	return (
		<div className="flex items-center gap-1.5">
			{comboStatusText && (
				<span className="inline-flex h-5 items-center rounded-md bg-amber-500/18 px-1.5 text-[11px] leading-none font-bold text-amber-700 dark:bg-amber-400/20 dark:text-amber-300">
					{comboStatusText}
				</span>
			)}

			{syncStatusText && (
				<span className="inline-flex h-5 items-center rounded-md bg-violet-500/18 px-1.5 text-[11px] leading-none font-bold text-violet-700 dark:bg-violet-400/20 dark:text-violet-300">
					{syncStatusText}
				</span>
			)}
		</div>
	)
}

export default MaimaiAchievementBadges
