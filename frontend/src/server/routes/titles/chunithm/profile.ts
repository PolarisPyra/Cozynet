import { Hono } from "hono"

import { DB } from "@/app/shared/types"
import { convertRomVersionToVersion } from "@/app/shared/utils/chunithm"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cachedPlaylogResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import { hasGameVersionWebAccess } from "@/server/utils/permissions"
import { getChuniLatestMusicMap, getChuniLatestSkillMap } from "./staticmusic"

const ChunithmProfileRoutes = new Hono()
	.get("", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version

			const [profileResults] = await db.execute<(DB.ChuniProfileData & Row)[]>(
				`
					SELECT
						cpd.*
					FROM chuni_profile_data cpd
					WHERE cpd."user" = ? AND cpd.version = ?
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
			const version = versions.chunithm_version
			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)

			return await cachedPlaylogResponse(
				c,
				"chuni_score_playlog",
				userId,
				`${version}:${allowed ? 1 : 0}`,
				async () => {
					const [[rows], musicMap, skillMap] = await Promise.all([
						db.execute<
							(Omit<
								DB.ChuniScorePlaylog,
								"chartId" | "title" | "level" | "genre" | "jacketPath" | "artist" | "songVersion" | "skillName" | "categoryName"
							> & { playLevel: number | null } & Row)[]
						>(
							`SELECT
							ul.id,
							ul."maxCombo",
							ul."isFullCombo",
							ul."userPlayDate",
							ul."playerRating",
							ul."musicId",
							ul.level AS "playLevel",
							ul."isAllJustice",
							ul.score,
							ul."judgeHeaven",
							ul."judgeGuilty",
							ul."judgeJustice",
							ul."judgeAttack",
							ul."judgeCritical",
							ul."isClear",
							ul."romVersion",
							ul."skillId",
							ul."isNewRecord",
							ul."fullChainKind",
							best."scoreMax" as "bestScoreMax",
							best."missCount" as "bestMissCount",
							best."maxComboCount" as "bestMaxComboCount",
							best."isFullCombo" as "bestIsFullCombo",
							best."isAllJustice" as "bestIsAllJustice",
							best."isSuccess" as "bestIsSuccess",
							CASE
								WHEN ul."placeId" IS NULL
									AND ul."placeName" IS NULL
									AND ul."characterId" IS NULL
								THEN 1
								ELSE 0
							END AS "isImported"
						FROM chuni_score_playlog ul
						LEFT JOIN chuni_score_best best
							ON best."user" = ul."user"
							AND best."musicId" = ul."musicId"
							AND best.level = ul.level
						WHERE ul."user" = ?
						ORDER BY ul."userPlayDate" DESC`,
							[userId]
						),
						getChuniLatestMusicMap(version, allowed),
						getChuniLatestSkillMap()
					])

					const enriched = []
					for (const row of rows) {
						if (convertRomVersionToVersion(row.romVersion) > version) continue
						const { playLevel, ...rest } = row
						const music = musicMap.get(`${row.musicId}:${playLevel}`)
						if (!music) continue
						const skill = row.skillId != null ? skillMap.get(row.skillId) : undefined
						enriched.push({
							...rest,
							chartId: music.chartId,
							title: music.title,
							level: music.level,
							genre: music.genre,
							jacketPath: music.jacketPath,
							artist: music.artist,
							songVersion: music.songVersion,
							skillName: skill?.name ?? null,
							categoryName: skill?.categoryName ?? null
						})
					}
					return enriched
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get playlog", error)
		}
	})

export { ChunithmProfileRoutes }
