import { OngekiAchievementBadges } from "@/app/features/ongeki/components/achievement-badges"
import { OngekiRatingColors } from "@/app/features/ongeki/components/rating-colors"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import type { OngekiPlaylog } from "@/app/shared/types"
import { cn } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"
import { formatLevel } from "@/app/shared/utils/format-level"
import { formatOngekiScorePlaylogDate, getOngekiGrade, ongekiBadgeColors } from "@/app/shared/utils/ongeki"

const ONGEKI_SHORT_DIFF: Record<number, string> = {
	0: "BAS",
	1: "ADV",
	2: "EXP",
	3: "MAS",
	10: "LUN"
}

interface OngekiScoreTableProps {
	scores: OngekiPlaylog[]
	version: number
}

const PlatinumStars = ({ count }: { count: number }) => {
	const safeCount = Math.max(0, Math.min(5, count || 0))
	const starUrl = (filled: boolean) => `${ASSETS.ongeki}/badges/${filled ? "filled" : "base"}/pstar.webp`

	return (
		<div className="flex items-center justify-center gap-0.5">
			{Array.from({ length: 5 }, (_, i) => {
				const filled = i < safeCount

				return (
					<img
						key={i}
						aria-hidden
						className="inline-block size-3.5 object-contain"
						src={starUrl(filled)}
						alt={filled ? "Filled Star" : "Empty Star"}
					/>
				)
			})}
		</div>
	)
}

const normalizePlayerRating = (rating: number | null | undefined) => {
	if (rating == null) return null

	const numeric = Number(rating)
	if (!Number.isFinite(numeric)) return null

	return numeric > 100 ? numeric / 1000 : numeric
}

export function OngekiScoreTable({ scores, version }: OngekiScoreTableProps) {
	return (
		<Table className="min-w-[920px]">
			<TableHeader>
				<TableRow>
					<TableHead>Song</TableHead>
					<TableHead className="w-28">Chart</TableHead>
					<TableHead className="w-32">Badges</TableHead>
					<TableHead className="w-36 text-right">Score</TableHead>
					<TableHead className="w-28 text-center">Stars</TableHead>
					<TableHead className="w-24 text-right">Rating</TableHead>
					<TableHead className="w-40 text-right">Date</TableHead>
				</TableRow>
			</TableHeader>

			<TableBody>
				{scores.map(score => {
					const dateParts = formatOngekiScorePlaylogDate(score.userPlayDate)
					const playerRating = normalizePlayerRating(score.playerRating)
					const diffCode = score.chartId != null ? ONGEKI_SHORT_DIFF[score.chartId] : undefined

					return (
						<TableRow key={score.id}>
							<TableCell className="max-w-80">
								<div className="flex items-center gap-3">
									<img
										src={`${ASSETS.ongeki}/jacket/${score.jacketPath}`}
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
										ongekiBadgeColors(score.chartId ?? 0)
									)}
								>
									{diffCode && <span className="opacity-80">{diffCode}</span>}
									{formatLevel(score.level)}
								</span>
							</TableCell>

							<TableCell>
								<OngekiAchievementBadges
									isFullCombo={score.isFullCombo ?? 0}
									isAllBreak={score.isAllBreak ?? 0}
									isFullBell={score.isFullBell ?? 0}
									techScore={score.techScore ?? 0}
								/>
							</TableCell>

							<TableCell className="text-right">
								<div className="flex items-baseline justify-end gap-2 tabular-nums">
									<span className="font-display text-on-surface text-[15px] font-bold tracking-tight">
										{(score.techScore ?? 0).toLocaleString()}
									</span>
									<span className="text-on-surface-variant w-8 text-left text-xs font-bold">
										{getOngekiGrade(score.techScore ?? 0)}
									</span>
								</div>
							</TableCell>

							<TableCell className="text-center">
								<PlatinumStars count={score.platinumScoreStar ?? 0} />
							</TableCell>

							<TableCell className="font-display text-right text-sm font-bold tabular-nums">
								{playerRating == null ? (
									<span className="text-on-surface-variant">-</span>
								) : (
									<OngekiRatingColors rating={playerRating} version={version} decimals={3} />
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
