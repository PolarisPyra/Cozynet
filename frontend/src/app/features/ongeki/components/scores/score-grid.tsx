import type { CSSProperties } from "react"

import { OngekiScoreInfoCard } from "@/app/features/ongeki/components/score-info-card"
import { CardGrid } from "@/app/shared/pages/layout/layout"
import type { OngekiPlaylog } from "@/app/shared/types"
import { ongekiBadgeColors } from "@/app/shared/utils/ongeki"

interface OngekiScoreGridProps {
	scores: OngekiPlaylog[]
	version: number
	gridStyle?: CSSProperties
}

export function OngekiScoreGrid({ scores, version, gridStyle }: OngekiScoreGridProps) {
	if (gridStyle) {
		return (
			<div style={gridStyle} className="grid min-h-0 flex-1 gap-3.5">
				{scores.map(score => (
					<OngekiScoreInfoCard
						key={score.id}
						score={score}
						levelColorBadge={ongekiBadgeColors}
						ongekiVersion={version}
					/>
				))}
			</div>
		)
	}

	return (
		<CardGrid className="lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-3">
			{scores.map(score => (
				<OngekiScoreInfoCard
					key={score.id}
					score={score}
					levelColorBadge={ongekiBadgeColors}
					ongekiVersion={version}
				/>
			))}
		</CardGrid>
	)
}
