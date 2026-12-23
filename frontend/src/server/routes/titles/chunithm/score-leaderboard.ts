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
	isAllJustice: number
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

const getValidChunithmCharts = (): Promise<Set<string>> =>
	cached("chuni_static_chart_keys", STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<({ songId: number; chartId: number } & Row)[]>(
			`SELECT DISTINCT "songId", "chartId" FROM chuni_static_music`
		)
		return new Set(rows.map(r => `${r.songId}:${r.chartId}`))
	})

const ChunithmScoreLeaderboardRoutes = new Hono().get(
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
			const { musicId, chartId } = c.req.valid("param")
			const queryParams = c.req.valid("query")
			const limit = queryParams.limit ?? 100

			const validCharts = await getValidChunithmCharts()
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
				`chuni_score_lb:${musicId}:${chartId}:${limit}`,
				SCORE_LEADERBOARD_TTL_MS,
				async () => {
					const [[results], [songInfo], [chartInfo]] = await Promise.all([
						db.execute<(LeaderboardEntry & Row)[]>(
							`SELECT
								csb."user" as "userId",
								COALESCE(
									(
										SELECT cpd."userName"
										FROM chuni_profile_data cpd
										WHERE cpd."user" = csb."user"
										ORDER BY cpd.version DESC
										LIMIT 1
									),
									'Player'
								) as username,
								csb."scoreMax" as score,
								csb."scoreRank" as rank,
								csb."isFullCombo",
								csb."isAllJustice",
								COALESCE(
									(
										SELECT MAX(csp."userPlayDate")
										FROM chuni_score_playlog csp
										WHERE csp."user" = csb."user"
											AND csp."musicId" = csb."musicId"
											AND csp.level = csb.level
											AND csp.score = csb."scoreMax"
									),
									(
										SELECT MAX(cpd."lastPlayDate")
										FROM chuni_profile_data cpd
										WHERE cpd."user" = csb."user"
									)
								) as "playDate"
							FROM chuni_score_best csb
							WHERE csb."musicId" = ?
								AND csb.level = ?
								AND csb."scoreMax" > 0
							ORDER BY csb."scoreMax" DESC
							LIMIT ?`,
							[musicId, chartId, limit]
						),
						db.execute<(DB.ChuniStaticMusic & Row)[]>(
							`SELECT
								title,
								artist,
								"jacketPath"
							FROM chuni_static_music
							WHERE "songId" = ?
							LIMIT 1`,
							[musicId]
						),
						db.execute<(DB.ChuniStaticMusic & Row)[]>(
							`SELECT
								level
							FROM chuni_static_music
							WHERE "songId" = ? AND "chartId" = ?
							LIMIT 1`,
							[musicId, chartId]
						)
					])

					return {
						song: songInfo[0] || null,
						chart: chartInfo[0] || null,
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

export { ChunithmScoreLeaderboardRoutes }
