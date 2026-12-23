import { Hono } from "hono"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { STATIC_TTL_MS, cached, cachedJsonResponse, hasWebPermission } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"

export interface OngekiPlaylogMusicMeta {
	songId: number
	chartId: number
	title: string | null
	level: number | null
	genre: string | null
	jacketPath: string | null
	noteCount: number | null
	artist: string | null
	earliest_version: number
}

export const getOngekiLatestMusicMap = (version: number): Promise<Map<string, OngekiPlaylogMusicMeta>> =>
	cached(`ongeki_playlog_music_map:${version}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(OngekiPlaylogMusicMeta & Row)[]>(
			`WITH sv AS (
				SELECT "songId", "chartId", MAX(version) AS latest_version, MIN(version) AS earliest_version
				FROM ongeki_static_music
				WHERE version <= ?
				GROUP BY "songId", "chartId"
			)
			SELECT
				csm."songId",
				csm."chartId",
				csm.title,
				csm.level,
				csm.genre,
				csm."jacketPath",
				csm."noteCount",
				csm.artist,
				sv.earliest_version
			FROM sv
			INNER JOIN ongeki_static_music csm
				ON sv."songId" = csm."songId"
				AND sv."chartId" = csm."chartId"
				AND csm.version = sv.latest_version`,
			[version]
		)
		const map = new Map<string, OngekiPlaylogMusicMeta>()
		for (const row of rows) {
			map.set(`${row.songId}:${row.chartId}`, row)
		}
		return map
	})

const OngekiStaticMusic = new Hono().get("music", async c => {
	try {
		const { userId, versions } = c.payload
		const version = versions.ongeki_version

		const allowed = await hasWebPermission(userId)
		return await cachedJsonResponse(c, `ongeki_static_music:${version}:${allowed}`, STATIC_TTL_MS, async () => {
			const [results] = await db.execute<(DB.OngekiStaticMusic & Row)[]>(
				`SELECT
            m."songId",
            m.title,
            m.artist,
            m."jacketPath",
            m.genre,
            m.level,
            m."chartId",
            m.opt,
            earliest.version
        FROM ongeki_static_music m
        INNER JOIN (
            SELECT "songId", "chartId", MAX(version) AS "maxVersion", MIN(version) AS version
            FROM ongeki_static_music
            WHERE version <= ?
            GROUP BY "songId", "chartId"
        ) AS earliest
        ON m."songId" = earliest."songId" AND m."chartId" = earliest."chartId" AND m.version = earliest."maxVersion"
        LEFT JOIN ongeki_static_opt o ON m.opt = o.id
		WHERE (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
			AND m."noteCount" IS NOT NULL
        ORDER BY earliest.version DESC, m.id DESC`,
				[version, allowed]
			)
			return results
		})
	} catch (error) {
		throw rethrowWithMessage("Failed to get static music", error)
	}
})
export { OngekiStaticMusic }
