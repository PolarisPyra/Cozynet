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

export interface ChuniPlaylogMusicMeta {
	songId: number
	chartId: number
	title: string | null
	level: number | null
	genre: string | null
	jacketPath: string | null
	artist: string | null
	songVersion: number
}

export interface ChuniPlaylogSkillMeta {
	skillId: number
	name: string | null
	categoryName: string | null
}

export const getChuniLatestMusicMap = (version: number, allowed: boolean): Promise<Map<string, ChuniPlaylogMusicMeta>> =>
	cached(`chuni_playlog_music_map:${version}:${allowed ? 1 : 0}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(ChuniPlaylogMusicMeta & Row)[]>(
			`WITH sv AS (
				SELECT "songId", "chartId", MAX(version) AS latest_version, MIN(version) AS earliest_version
				FROM chuni_static_music
				WHERE version <= ?
				GROUP BY "songId", "chartId"
			)
			SELECT
				m."songId",
				m."chartId",
				m.title,
				m.level,
				m.genre,
				m."jacketPath",
				m.artist,
				sv.earliest_version AS "songVersion"
			FROM sv
			INNER JOIN chuni_static_music m
				ON m."songId" = sv."songId"
				AND m."chartId" = sv."chartId"
				AND m.version = sv.latest_version
			LEFT JOIN chuni_static_opts o ON m.opt = o.id
			WHERE (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)`,
			[version, allowed]
		)
		const map = new Map<string, ChuniPlaylogMusicMeta>()
		for (const row of rows) {
			map.set(`${row.songId}:${row.chartId}`, row)
		}
		return map
	})

export const getChuniLatestSkillMap = (): Promise<Map<number, ChuniPlaylogSkillMeta>> =>
	cached("chuni_playlog_skill_map", STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(ChuniPlaylogSkillMeta & Row)[]>(
			`SELECT DISTINCT ON ("skillId")
				"skillId",
				name,
				"categoryName"
			FROM cozynet_static_chuni_skill
			ORDER BY "skillId", version DESC`
		)
		const map = new Map<number, ChuniPlaylogSkillMeta>()
		for (const row of rows) {
			map.set(row.skillId, row)
		}
		return map
	})

interface ChuniInterfacePicture {
	kind: "logos" | "honorBackgrounds" | "badges" | "avatarStatic"
	key: string
	imagePath: string
}

const ChunithmStaticMusic = new Hono()
	// Pictures of the game's interface: version logos, trophy plates, badges and the bare avatar
	.get("interface", async c => {
		try {
			const payload = await cached<EncodedPayload>("resp:chuni_static_interface", STATIC_TTL_MS, async () => {
				const [rows] = await db.execute<(ChuniInterfacePicture & Row)[]>(
					`SELECT DISTINCT ON (kind, key)
						kind,
						key,
						"imagePath"
					FROM cozynet_static_chuni_interface
					ORDER BY kind, key, version DESC`
				)
				if (rows.length === 0) invalidateCacheKey("resp:chuni_static_interface")
				return encodeJsonPayload(rows)
			})
			return sendEncodedJson<ChuniInterfacePicture[]>(
				c,
				payload,
				payload.json.byteLength <= 2 ? "no-store" : "private, max-age=60, stale-while-revalidate=300"
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get interface pictures", error)
		}
	})
	.get("chuni_static_music", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const ULTIMA_CHART_ID = 4
			const ULTIMA_MINIMUM_VERSION = 11
			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)

			const query = `
			WITH song_chart_versions AS (
				-- Get latest and earliest versions for each song/chart combination
				SELECT
					"songId",
					"chartId",
					MAX(version) AS latest_version,
					MIN(version) AS earliest_version
				FROM chuni_static_music
				WHERE version <= ?
				GROUP BY "songId", "chartId"
			),
			ultima_versions AS (
				-- Get latest ULTIMA versions for charts introduced >= version 11
				SELECT
					"songId",
					"chartId",
					MAX(version) AS latest_ultima_version
				FROM chuni_static_music
				WHERE version <= ?
					AND "chartId" = ?
					AND version >= ?
				GROUP BY "songId", "chartId"
			),
			excluded_songs AS (
			  -- exlcude level 1 master songs (dummy charts)
				SELECT DISTINCT "songId"
				FROM chuni_static_music
				WHERE "chartId" = 3 AND level = 1
			)
			SELECT
				m."songId",
				m.title,
				m.artist,
				m."jacketPath",
				m.genre,
				m.level,
				m."chartId",
				m.opt,
				scv.earliest_version AS version
			FROM song_chart_versions scv
			LEFT JOIN ultima_versions uv
				ON uv."songId" = scv."songId" AND uv."chartId" = scv."chartId"
			INNER JOIN chuni_static_music m
				ON m."songId" = scv."songId"
				AND m."chartId" = scv."chartId"
				AND m.version = COALESCE(uv.latest_ultima_version, scv.latest_version)
			LEFT JOIN chuni_static_opts o ON m.opt = o.id
			WHERE
				-- Permission checks
				(?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
				-- Exclude specific songs
				AND scv."songId" NOT IN (SELECT "songId" FROM excluded_songs)
				-- ULTIMA chart version filter
				AND (scv."chartId" != ? OR scv.latest_version >= ?)
			ORDER BY scv.earliest_version DESC, m.id DESC
		`

			const params = [
				version,
				version,
				ULTIMA_CHART_ID,
				ULTIMA_MINIMUM_VERSION,
				allowed,
				ULTIMA_CHART_ID,
				ULTIMA_MINIMUM_VERSION
			]

			return await cachedJsonResponse(c, `chuni_static_music:${version}:${allowed}`, STATIC_TTL_MS, async () => {
				const [results] = await db.execute<(DB.ChuniStaticMusic & Row)[]>(query, params)
				return results
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to get static music", error)
		}
	})

export { ChunithmStaticMusic }
