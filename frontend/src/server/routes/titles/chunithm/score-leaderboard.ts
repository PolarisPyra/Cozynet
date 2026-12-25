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

const getValidChunithmCharts = (version: number, optAllowed: boolean): Promise<Set<string>> =>
	cached(`chuni_static_chart_keys:${version}:${optAllowed ? 1 : 0}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<({ songId: number; chartId: number } & Row)[]>(
			`SELECT DISTINCT m."songId", m."chartId"
			FROM chuni_static_music m
			LEFT JOIN chuni_static_opts o ON m.opt = o.id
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
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const { musicId, chartId } = c.req.valid("param")
			const queryParams = c.req.valid("query")
			const limit = queryParams.limit ?? 100

			if (!Number.isInteger(version) || version < 0 || version > 99) {
				c.header("Cache-Control", "private, no-cache")
				return c.json(emptyResponse)
			}

			const [versionAllowed, optAllowed] = await Promise.all([
				isVersionAllowedForWeb(userId, "chunithm", version),
				hasGameVersionWebAccess(userId, "chunithm", version)
			])
			if (!versionAllowed) {
				c.header("Cache-Control", "private, no-cache")
				return c.json(emptyResponse)
			}

			const validCharts = await getValidChunithmCharts(version, optAllowed)
			if (!validCharts.has(`${musicId}:${chartId}`)) {
				c.header("Cache-Control", "private, no-cache")
				return c.json(emptyResponse)
			}

			const fullData = await cached(
				`chuni_score_lb:${version}:${optAllowed ? 1 : 0}:${musicId}:${chartId}`,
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
											AND cpd.version <= ?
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
											AND cpd.version <= ?
									)
								) as "playDate"
							FROM chuni_score_best csb
							WHERE csb."musicId" = ?
								AND csb.level = ?
								AND csb."scoreMax" > 0
								AND NOT EXISTS (
									SELECT 1 FROM diana_user_restrictions r
									WHERE r."user" = csb."user"
										AND r.revoked_at IS NULL
										AND (r.expires_at IS NULL OR r.expires_at > NOW())
										AND (r.scope = 'global' OR (r.scope = 'leaderboard' AND (r.game IS NULL OR r.game = 'chunithm')))
								)
							ORDER BY csb."scoreMax" DESC
							LIMIT 100`,
							[version, version, musicId, chartId]
						),
						db.execute<(DB.ChuniStaticMusic & Row)[]>(
							`SELECT
								m.title,
								m.artist,
								m."jacketPath"
							FROM chuni_static_music m
							LEFT JOIN chuni_static_opts o ON m.opt = o.id
							WHERE m."songId" = ?
								AND m.version <= ?
								AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
							ORDER BY m.version DESC
							LIMIT 1`,
							[musicId, version, optAllowed]
						),
						db.execute<(DB.ChuniStaticMusic & Row)[]>(
							`SELECT
								m.level
							FROM chuni_static_music m
							LEFT JOIN chuni_static_opts o ON m.opt = o.id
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
						song: songInfo[0] || null,
						chart: chartInfo[0] || null,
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

export { ChunithmScoreLeaderboardRoutes }
