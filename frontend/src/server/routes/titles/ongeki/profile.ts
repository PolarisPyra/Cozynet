import { Hono } from "hono"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cachedPlaylogResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import { getOngekiLatestMusicMap } from "./music"

const OngekiProfileRoutes = new Hono()
	.get("", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.ongeki_version

			const [profileResults] = await db.execute<(DB.OngekiProfileData & Row)[]>(
				`
					SELECT
						opd.*
					FROM ongeki_profile_data opd
					WHERE opd."user" = ? AND opd.version = ?
				`,
				[userId, version]
			)

			return c.json(profileResults[0] || null)
		} catch (error) {
			throw rethrowWithMessage("Failed to get profile data", error)
		}
	})
	.get("playlog", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.ongeki_version

			return await cachedPlaylogResponse(c, "ongeki_score_playlog", userId, String(version), async () => {
				const [[rows], musicMap] = await Promise.all([
					db.execute<Row[]>(
						`
	                SELECT
	                    csp.id,
	                    csp."userPlayDate",
	                    csp.version AS "scoreVersion",
	                    csp."maxCombo",
	                    csp."isFullCombo",
	                    csp."platinumScore",
	                    csp."platinumScoreMax",
	                    csp."platinumScoreStar",
	                    csp."playerRating",
	                    csp."isAllBreak",
	                    csp."musicId",
	                    csp.level AS "playLevel",
	                    csp."isFullBell",
	                    csp."techScore",
	                    csp."battleScore",
	                    csp."judgeMiss",
	                    csp."judgeHit",
	                    csp."judgeBreak",
	                    csp."judgeCriticalBreak",
	                    csp."clearStatus",
	                    csp."cardId1",
	                    csp."isTechNewRecord",
	                    csp."isBattleNewRecord",
	                    best."techScoreMax" as "bestTechScoreMax",
	                    best."maxComboCount" as "bestMaxComboCount",
	                    best."isFullBell" as "bestIsFullBell",
	                    best."isFullCombo" as "bestIsFullCombo",
	                    best."isAllBreake" as "bestIsAllBreake",
	                    best."clearStatus" as "bestClearStatus",
	                    best."platinumScoreMax" as "bestPlatinumScoreMax",
	                    best."platinumScoreStar" as "bestPlatinumScoreStar",
	                    CASE
	                        WHEN csp."placeId" IS NULL
	                            AND csp."placeName" IS NULL
	                            AND csp."cardId1" IS NULL
	                            AND csp."cardId2" IS NULL
	                            AND csp."cardId3" IS NULL
	                        THEN 1
	                        ELSE 0
	                    END AS "isImported"
	                FROM
	                    ongeki_score_playlog csp
	                LEFT JOIN ongeki_score_best best
	                    ON best."user" = csp."user"
	                    AND best."musicId" = csp."musicId"
	                    AND best.level = csp.level
	                WHERE
	                    csp."user" = ?
	                ORDER BY
	                    csp."userPlayDate" DESC;
	                    `,
						[userId]
					),
					getOngekiLatestMusicMap(version)
				])

				const enriched = []
				for (const row of rows) {
					const music = musicMap.get(`${row.musicId}:${row.playLevel}`)
					if (!music) continue
					const { playLevel: _playLevel, ...rest } = row
					enriched.push({
						...rest,
						chartId: music.chartId,
						title: music.title,
						level: music.level,
						genre: music.genre,
						jacketPath: music.jacketPath,
						noteCount: music.noteCount,
						artist: music.artist,
						earliest_version: music.earliest_version
					})
				}
				return enriched
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch ongeki playlog", error)
		}
	})

export { OngekiProfileRoutes }
