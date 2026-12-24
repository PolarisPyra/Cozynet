import { StarIcon } from "@phosphor-icons/react"

import { ChunithmAchievementBadges } from "@/app/features/chunithm/components/achievement-badges"
import { ChunithmRatingColors } from "@/app/features/chunithm/components/rating-colors"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import type { ChunithmPlaylog } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import {
	calculateChunithmRating,
	chunithmBadgeColors,
	formatSqlDateToLocalParts,
	getChunithmGrade,
	levelToStars
} from "@/app/shared/utils/chunithm"
import { ASSETS } from "@/app/shared/utils/constants"
import { formatLevel } from "@/app/shared/utils/format-level"
import { convertChunithmScoreRating } from "@/app/shared/utils/profile-rating-utils"

const CHUNITHM_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	4: "ULT",
	5: "WE"
}

interface ChunithmScoreTableProps {
	scores: ChunithmPlaylog[]
	version: number | undefined
}

export function ChunithmScoreTable({ scores, version }: ChunithmScoreTableProps) {
	return (
		<Table className="min-w-[920px]">
			<TableHeader>
				<TableRow>
					<TableHead>Song</TableHead>
					<TableHead className="w-28">Chart</TableHead>
					<TableHead className="w-56">Status</TableHead>
					<TableHead className="w-36 text-right">Score</TableHead>
					<TableHead className="w-24 text-right">Play</TableHead>
					<TableHead className="w-24 text-right">Player</TableHead>
					<TableHead className="w-40 text-right">Date</TableHead>
				</TableRow>
			</TableHeader>

			<TableBody>
				{scores.map(score => {
					const dateParts = formatSqlDateToLocalParts(score.userPlayDate)
					const playerRating = convertChunithmScoreRating(score.playerRating)
					const isWorldsEnd = score.chartId === 5
					const diffCode = score.chartId != null ? CHUNITHM_SHORT_DIFF[score.chartId] : undefined
					const starCount = levelToStars(score.level)

					return (
						<TableRow key={score.id}>
							<TableCell className="max-w-80">
								<div className="flex items-center gap-3">
									<img
										src={`${ASSETS.chunithm}/jacket/${score.jacketPath}`}
										alt={score.title || "Song jacket"}
										width={56}
										height={56}
										className="block size-14 shrink-0 rounded-[12px] object-cover"
									/>
									<div className="min-w-0">
										<div
											title={score.title || undefined}
											className="font-display text-on-surface truncate text-sm leading-tight font-semibold"
										>
											{score.title || "Unknown"}
										</div>
										{score.artist ? (
											<div
												title={score.artist}
												className="text-on-surface-variant mt-0.5 truncate text-xs leading-tight"
											>
												{score.artist}
											</div>
										) : null}
									</div>
								</div>
							</TableCell>

							<TableCell>
								<span
									className={cn(
										"inline-flex h-5.5 items-center gap-1 rounded-md px-2 text-[11px] leading-none font-bold tabular-nums",
										chunithmBadgeColors(score.chartId ?? 0)
									)}
								>
									{diffCode && !isWorldsEnd && <span className="opacity-80">{diffCode}</span>}
									{isWorldsEnd ? (
										<span className="flex items-center gap-0.5">
											{Array.from({ length: starCount }, (_, i) => (
												<StarIcon weight="fill" key={i} className="size-3" />
											))}
										</span>
									) : (
										formatLevel(score.level)
									)}
								</span>
							</TableCell>

							<TableCell>
								<ChunithmAchievementBadges
									isFullCombo={score.isFullCombo ?? 0}
									isAllJustice={score.isAllJustice ?? 0}
									isClear={score.isClear ?? 0}
									fullChainKind={score.fullChainKind ?? 0}
									score={score.score ?? 0}
									skillId={score.skillId ?? 0}
								/>
							</TableCell>

							<TableCell className="text-right">
								<div className="flex items-baseline justify-end gap-2 tabular-nums">
									<span className="font-display text-on-surface text-[15px] font-bold tracking-tight">
										{(score.score ?? 0).toLocaleString()}
									</span>
									<span className="text-on-surface-variant w-8 text-left text-xs font-bold">
										{getChunithmGrade(score.score ?? 0)}
									</span>
								</div>
							</TableCell>

							<TableCell className="font-display text-right text-sm font-bold tabular-nums">
								{score.score == null || score.level == null ? (
									<span className="text-on-surface-variant">-</span>
								) : (
									<ChunithmRatingColors
										rating={calculateChunithmRating(score.level, score.score) / 100}
										version={version || 20}
									/>
								)}
							</TableCell>

							<TableCell className="font-display text-right text-sm font-bold tabular-nums">
								{playerRating > 0 ? (
									<ChunithmRatingColors rating={playerRating} version={version || 20} />
								) : (
									<span className="text-on-surface-variant">-</span>
								)}
							</TableCell>

							<TableCell className="text-on-surface-variant text-right text-xs tabular-nums">
								{dateParts.date === "—" ? "-" : `${dateParts.date} · ${dateParts.time}`}
							</TableCell>
						</TableRow>
					)
				})}
			</TableBody>
		</Table>
	)
}
