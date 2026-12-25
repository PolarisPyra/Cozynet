import { Hono } from "hono"
import { z } from "zod"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { validateParams, validateQuery } from "@/server/middleware/validator"
import { STATIC_TTL_MS, cached } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import { hasGameVersionWebAccess, isVersionAllowedForWeb } from "@/server/utils/permissions"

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

const getValidOngekiCharts = (version: number, optAllowed: boolean): Promise<Set<string>> =>
	cached(`ongeki_static_chart_keys:${version}:${optAllowed ? 1 : 0}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<({ songId: number; chartId: number } & Row)[]>(
			`SELECT DISTINCT m."songId", m."chartId"
			FROM ongeki_static_music m
			LEFT JOIN ongeki_static_opt o ON m.opt = o.id
			WHERE m.version <= ?
				AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)`,
			[version, optAllowed]
		)
		return new Set(rows.map(r => `${r.songId}:${r.chartId}`))
	})

const emptyResponse = {
	song: null,
	chart: null,
	leaderboard: [] as LeaderboardEntry[],
	total: 0
}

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
			const { userId, versions } = c.payload
			const version = versions.ongeki_version
			const { musicId, chartId } = c.req.valid("param")
			const queryParams = c.req.valid("query")
			const limit = queryParams.limit ?? 100

			if (!Number.isInteger(version) || version < 0 || version > 99) {
				c.header("Cache-Control", "private, no-cache")
				return c.json(emptyResponse)
			}

			const [versionAllowed, optAllowed] = await Promise.all([
				isVersionAllowedForWeb(userId, "ongeki", version),
				hasGameVersionWebAccess(userId, "ongeki", version)
			])
			if (!versionAllowed) {
				c.header("Cache-Control", "private, no-cache")
				return c.json(emptyResponse)
			}

			const validCharts = await getValidOngekiCharts(version, optAllowed)
			if (!validCharts.has(`${musicId}:${chartId}`)) {
				c.header("Cache-Control", "private, no-cache")
				return c.json(emptyResponse)
			}

			const fullData = await cached(
				`ongeki_score_lb:${version}:${optAllowed ? 1 : 0}:${musicId}:${chartId}`,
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
											AND opd.version <= ?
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
											AND opd.version <= ?
									)
								) as "playDate"
							FROM ongeki_score_best osb
							WHERE osb."musicId" = ?
								AND osb.level = ?
								AND osb."techScoreMax" > 0
								AND NOT EXISTS (
									SELECT 1 FROM diana_user_restrictions r
									WHERE r."user" = osb."user"
										AND r.revoked_at IS NULL
										AND (r.expires_at IS NULL OR r.expires_at > NOW())
										AND (r.scope = 'global' OR (r.scope = 'leaderboard' AND (r.game IS NULL OR r.game = 'ongeki')))
								)
							ORDER BY osb."techScoreMax" DESC
							LIMIT 100`,
							[version, version, musicId, chartId]
						),
						db.execute<(DB.OngekiStaticMusic & Row)[]>(
							`SELECT
								m.level,
								m.title,
								m.artist,
								m."jacketPath"
							FROM ongeki_static_music m
							LEFT JOIN ongeki_static_opt o ON m.opt = o.id
							WHERE m."songId" = ?
								AND m."chartId" = ?
								AND m.version <= ?
								AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
							ORDER BY m.version DESC
							LIMIT 1`,
							[musicId, chartId, version, optAllowed]
						)
					])

					return {
						song: chartInfo[0] || null,
						chart: chartInfo[0] ? { level: chartInfo[0].level } : null,
						leaderboard: results
					}
				}
			)

			const sliced = fullData.leaderboard.slice(0, limit)
			c.header("Cache-Control", "private, no-cache")
			return c.json({
				song: fullData.song,
				chart: fullData.chart,
				leaderboard: sliced,
				total: sliced.length
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch score leaderboard", error)
		}
	}
)

export { OngekiScoreLeaderboardRoutes }
