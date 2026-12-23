import { Hono } from "hono"
import { z } from "zod"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import { validateParams, validateQuery } from "@/server/middleware/validator"
import { STATIC_TTL_MS, cached, cachedJsonResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import type { Row } from "@/server/db"

interface LeaderboardEntry {
	userId: number
	username: string
	score: number
	rank: number
	isFullCombo: number
	isAllBreak: number
	isFullBell: number
	playDate: string
}

const SCORE_LEADERBOARD_TTL_MS = 15 * 1000
const INT32_MAX = 2_147_483_647

const boundedIntParam = (min: number, max: number) =>
	z
		.string()
		.regex(/^\d{1,10}$/)
		.transform(Number)
		.refine(n => Number.isSafeInteger(n) && n >= min && n <= max)

const getValidOngekiCharts = (version: number): Promise<Set<string>> =>
	cached(`ongeki_static_chart_keys:${version}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<({ songId: number; chartId: number } & Row)[]>(
			`SELECT DISTINCT "songId", "chartId" FROM ongeki_static_music WHERE version <= ?`,
			[version]
		)
		return new Set(rows.map(r => `${r.songId}:${r.chartId}`))
	})

const OngekiScoreLeaderboardRoutes = new Hono().get(
	":musicId/:chartId",
	validateParams(
		z.object({
			musicId: boundedIntParam(1, INT32_MAX),
			chartId: boundedIntParam(0, 10)
		})
	),
	validateQuery(
		z.object({
			limit: boundedIntParam(1, 100).optional()
		})
	),
	async c => {
		try {
			const { versions } = c.payload
			const version = versions.ongeki_version
			const { musicId, chartId } = c.req.valid("param")
			const queryParams = c.req.valid("query")
			const limit = queryParams.limit ?? 100

			if (!Number.isInteger(version) || version < 1 || version > 99) {
				c.header("Cache-Control", "private, no-cache")
				return c.json({
					song: null,
					chart: null,
					leaderboard: [] as LeaderboardEntry[],
					total: 0
				})
			}

			const validCharts = await getValidOngekiCharts(version)
			if (!validCharts.has(`${musicId}:${chartId}`)) {
				c.header("Cache-Control", "private, no-cache")
				return c.json({
					song: null,
					chart: null,
					leaderboard: [] as LeaderboardEntry[],
					total: 0
				})
			}

			return await cachedJsonResponse(
				c,
				`ongeki_score_lb:${version}:${musicId}:${chartId}:${limit}`,
				SCORE_LEADERBOARD_TTL_MS,
				async () => {
					const [[results], [chartInfo]] = await Promise.all([
						db.execute<(LeaderboardEntry & Row)[]>(
							`SELECT
								osb."user" as "userId",
								COALESCE(
									(
										SELECT opd."userName"
										FROM ongeki_profile_data opd
										WHERE opd."user" = osb."user"
										ORDER BY opd.version DESC
										LIMIT 1
									),
									'Player'
								) as username,
								osb."techScoreMax" as score,
								osb."techScoreRank" as rank,
								osb."isFullCombo",
								osb."isAllBreake" as "isAllBreak",
								osb."isFullBell",
								COALESCE(
									(
										SELECT to_char(MAX(osp."playDate"), 'YYYY-MM-DD HH24:MI:SS')
										FROM ongeki_score_playlog osp
										WHERE osp."user" = osb."user"
											AND osp."musicId" = osb."musicId"
											AND osp.level = osb.level
											AND osp."techScore" = osb."techScoreMax"
									),
									(
										SELECT MAX(opd."lastPlayDate")
										FROM ongeki_profile_data opd
										WHERE opd."user" = osb."user"
									)
								) as "playDate"
							FROM ongeki_score_best osb
							WHERE osb."musicId" = ?
								AND osb.level = ?
								AND osb."techScoreMax" > 0
							ORDER BY osb."techScoreMax" DESC
							LIMIT ?`,
							[musicId, chartId, limit]
						),
						db.execute<(DB.OngekiStaticMusic & Row)[]>(
							`SELECT
								m.level,
								title,
								artist,
								"jacketPath"
							FROM ongeki_static_music m
							WHERE m."songId" = ? AND m."chartId" = ? AND m.version <= ?
							ORDER BY m.version DESC
							LIMIT 1`,
							[musicId, chartId, version]
						)
					])

					return {
						song: chartInfo[0] || null,
						chart: chartInfo[0] ? { level: chartInfo[0].level } : null,
						leaderboard: results,
						total: results.length
					}
				},
				"private, no-cache"
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch score leaderboard", error)
		}
	}
)

export { OngekiScoreLeaderboardRoutes }
