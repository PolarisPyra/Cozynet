import { Hono } from "hono"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import {
	type EncodedPayload,
	STATIC_TTL_MS,
	cached,
	cachedJsonResponse,
	encodeJsonPayload,
	invalidateCacheKey,
	sendEncodedJson
} from "@/server/utils/cache"
import { hasGameVersionWebAccess } from "@/server/utils/permissions"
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

export const getOngekiLatestMusicMap = (version: number, allowed: boolean): Promise<Map<string, OngekiPlaylogMusicMeta>> =>
	cached(`ongeki_playlog_music_map:${version}:${allowed ? 1 : 0}`, STATIC_TTL_MS, async () => {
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
				AND csm.version = sv.latest_version
			LEFT JOIN ongeki_static_opt o ON csm.opt = o.id
			WHERE (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)`,
			[version, allowed]
		)
		const map = new Map<string, OngekiPlaylogMusicMeta>()
		for (const row of rows) {
			map.set(`${row.songId}:${row.chartId}`, row)
		}
		return map
	})

interface OngekiInterfacePicture {
	kind: string
	key: string
	imagePath: string
}

const OngekiStaticMusic = new Hono()
	// Logos and badges cut from the game. Older versions don't have every
	// picture, so each one comes from the newest version that has it.
	.get("interface", async c => {
		try {
			const payload = await cached<EncodedPayload>("resp:ongeki_static_interface", STATIC_TTL_MS, async () => {
				const [rows] = await db.execute<(OngekiInterfacePicture & Row)[]>(
					`SELECT DISTINCT ON (kind, key)
						kind,
						key,
						"imagePath"
					FROM cozynet_static_ongeki_interface
					ORDER BY kind, key, version DESC`
				)
				if (rows.length === 0) invalidateCacheKey("resp:ongeki_static_interface")
				return encodeJsonPayload(rows)
			})
			return sendEncodedJson<OngekiInterfacePicture[]>(
				c,
				payload,
				payload.json.byteLength <= 2 ? "no-store" : "private, max-age=60, stale-while-revalidate=300"
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get interface pictures", error)
		}
	})
	.get("music", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.ongeki_version

			const allowed = await hasGameVersionWebAccess(userId, "ongeki", version)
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
