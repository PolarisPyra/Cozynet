import { Hono } from "hono"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import { cachedUserJsonResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import type { Row } from "@/server/db"

type ExtendedChuniProfileRating = DB.ChuniProfileRating & {
	score: number
	level: number
	title: string
	artist: string
	genre: string
	chartId: number
	jacketPath: string
	isFullCombo: number
	isAllJustice: number
	fullChain: number
	fullChainKind: number
	isClear: number
	skillId?: number
	userPlayDate?: string
	isNewRecord?: number
}

const RATING_TTL_MS = 15 * 1000

const chuniRatingQuery = `SELECT
	r."musicId",
	r."difficultId",
	r.version,
	r.type,
	r.index,
	r.score,
	b."isFullCombo",
	b."isAllJustice",
	b."fullChain",
	m.title,
	m.artist,
	m.level,
	m.genre,
	m."chartId",
	m."jacketPath",
	csp."userPlayDate",
	csp."fullChainKind",
	csp."isClear",
	csp."skillId",
	csp."isNewRecord"
FROM chuni_profile_rating r
JOIN chuni_score_best b
	ON r."musicId" = b."musicId"
	AND r."difficultId" = b.level
	AND b."user" = r."user"
JOIN chuni_static_music m
	ON r."musicId" = m."songId"
	AND r."difficultId" = m."chartId"
	AND r.version = m.version
LEFT JOIN LATERAL (
	SELECT "userPlayDate", "fullChainKind", "isClear", "skillId", "isNewRecord"
	FROM chuni_score_playlog
	WHERE "user" = r."user"
		AND "musicId" = r."musicId"
		AND level = r."difficultId"
		AND score = r.score
	ORDER BY "userPlayDate" DESC
	LIMIT 1
) csp ON true
WHERE r."user" = ?
	AND r.type = ?
	AND r.version = ?
ORDER BY r.index`

const UserRatingFramesRoutes = new Hono()
	.get("user_rating_base_hot_list", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			return await cachedUserJsonResponse(
				c,
				`chuni_rating:${userId}:${version}:userRatingBaseHotList`,
				RATING_TTL_MS,
				async () => {
					const [results] = await db.execute<(ExtendedChuniProfileRating & Row)[]>(chuniRatingQuery, [
						userId,
						"userRatingBaseHotList",
						version
					])
					return results
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get rating base", error)
		}
	})
	.get("user_rating_base_list", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			return await cachedUserJsonResponse(
				c,
				`chuni_rating:${userId}:${version}:userRatingBaseList`,
				RATING_TTL_MS,
				async () => {
					const [results] = await db.execute<(ExtendedChuniProfileRating & Row)[]>(chuniRatingQuery, [
						userId,
						"userRatingBaseList",
						version
					])
					return results
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get rating base", error)
		}
	})
	.get("/user_rating_base_new_list", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			return await cachedUserJsonResponse(
				c,
				`chuni_rating:${userId}:${version}:userRatingBaseNewList`,
				RATING_TTL_MS,
				async () => {
					const [results] = await db.execute<(ExtendedChuniProfileRating & Row)[]>(chuniRatingQuery, [
						userId,
						"userRatingBaseNewList",
						version
					])
					return results
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get rating base", error)
		}
	})
	.get("user_rating_base_next_list", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const typeFilter = Number(version) >= 17 ? "userRatingBaseNewNextList" : "userRatingBaseNextList"

			return await cachedUserJsonResponse(
				c,
				`chuni_rating:${userId}:${version}:${typeFilter}`,
				RATING_TTL_MS,
				async () => {
					const [results] = await db.execute<(ExtendedChuniProfileRating & Row)[]>(chuniRatingQuery, [
						userId,
						typeFilter,
						version
					])
					return results
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get rating base", error)
		}
	})
	.get("playerRating", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version

			const [results] = await db.execute<(DB.ChuniProfileData & Row)[]>(
				`SELECT "playerRating", "highestRating"
				FROM chuni_profile_data
				WHERE "user" = ?
				AND version = ?`,
				[userId, version]
			)

			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to get player rating", error)
		}
	})

export { UserRatingFramesRoutes }
