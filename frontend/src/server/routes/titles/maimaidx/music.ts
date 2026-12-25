import { Hono } from "hono"

import { Mai2StaticMusic } from "@/app/shared/types"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { STATIC_TTL_MS, cached, cachedJsonResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import { getPermittedWebVersions } from "@/server/utils/permissions"

export interface Mai2PlaylogMusicMeta {
	songId: number
	chartId: number
	title: string | null
	difficulty: number | null
	genre: string | null
	artist: string | null
	jacketPath: string | null
	songVersion: number
}

export const getMai2EarliestMusicMap = (): Promise<Map<string, Mai2PlaylogMusicMeta>> =>
	cached("mai2_playlog_music_map", STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(Mai2PlaylogMusicMeta & Row)[]>(
			`SELECT DISTINCT ON ("songId", "chartId")
				"songId",
				"chartId",
				title,
				difficulty,
				genre,
				artist,
				"jacketPath",
				version AS "songVersion"
			FROM mai2_static_music
			ORDER BY "songId", "chartId", version ASC`
		)
		const map = new Map<string, Mai2PlaylogMusicMeta>()
		for (const row of rows) {
			map.set(`${row.songId}:${row.chartId}`, row)
		}
		return map
	})

const MaimaiDXStaticMusic = new Hono().get("music", async c => {
	try {
		const { userId } = c.payload
		const perm = await getPermittedWebVersions(userId, "maimaidx")
		if (perm.denyAll) {
			return c.json([] as (Mai2StaticMusic & Row)[])
		}

		const maxVer =
			!perm.enforceWebGate || perm.allVersions
				? null
				: Math.max(perm.publicMaxVersion, ...perm.versions)

		return await cachedJsonResponse(c, `mai2_static_music:${maxVer ?? "all"}`, STATIC_TTL_MS, async () => {
			const [results] = await db.execute<(Mai2StaticMusic & Row)[]>(
				`WITH song_versions AS (
					SELECT
						"songId",
						"chartId",
						MIN(version) AS earliest_version
					FROM mai2_static_music
					WHERE (?::int IS NULL OR version <= ?::int)
					GROUP BY "songId", "chartId"
				)
				SELECT
					m."songId",
					m.title,
					m.artist,
					m.genre,
					m.difficulty,
					m."chartId",
					m."jacketPath",
					sv.earliest_version AS version
				FROM song_versions sv
				INNER JOIN mai2_static_music m
					ON m."songId" = sv."songId"
					AND m."chartId" = sv."chartId"
					AND m.version = sv.earliest_version
				ORDER BY sv.earliest_version DESC, m.id DESC`,
				[maxVer, maxVer]
			)
			return results
		})
	} catch (error) {
		throw rethrowWithMessage("Failed to get static music", error)
	}
})

export { MaimaiDXStaticMusic }
