import type { CSSProperties } from "react"

import ChunithmScoreInfoCard from "@/app/features/chunithm/components/score-info-card"
import { CardGrid } from "@/app/shared/pages/layout/layout"
import type { ChunithmPlaylog } from "@/app/shared/types"
import { chunithmBadgeColors } from "@/app/shared/utils/chunithm"

interface ChunithmScoreGridProps {
	scores: ChunithmPlaylog[]
	version: number | undefined
	gridStyle?: CSSProperties
}

export function ChunithmScoreGrid({ scores, version, gridStyle }: ChunithmScoreGridProps) {
	if (gridStyle) {
		return (
			<div style={gridStyle} className="grid min-h-0 flex-1 gap-3.5">
				{scores.map(score => (
					<ChunithmScoreInfoCard
						key={score.id}
						score={score}
						levelColorBadge={chunithmBadgeColors}
						version={version}
					/>
				))}
			</div>
		)
	}

	return (
		<CardGrid className="lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-3">
			{scores.map(score => (
				<ChunithmScoreInfoCard
					key={score.id}
					score={score}
					levelColorBadge={chunithmBadgeColors}
					version={version}
				/>
			))}
		</CardGrid>
	)
}
