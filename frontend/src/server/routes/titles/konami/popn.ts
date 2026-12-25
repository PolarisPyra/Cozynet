import { Hono } from "hono"
import { z } from "zod"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { STATIC_TTL_MS, cached, cachedJsonResponse, cachedPlaylogResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import { getMaxAllowedPopnVersion } from "@/server/utils/permissions"
import { requireNoRestriction } from "@/server/utils/restrictions"
import { getPopnUserOptions, updatePopnUserOptions } from "@/server/utils/user-options"
import type { Row } from "@/server/db"

const getPopnLatestMusicList = (maxVersion: number): Promise<(DB.PopnStaticMusic & Row)[]> => {
	if (maxVersion < 0) return Promise.resolve([])
	return cached(`popn_static_music_rows:${maxVersion}`, STATIC_TTL_MS, async () => {
		const [results] = await db.execute<(DB.PopnStaticMusic & Row)[]>(
			`SELECT DISTINCT ON ("songId", "chartId") *
			FROM popn_static_music
			WHERE version <= ?
			ORDER BY "songId", "chartId", version DESC`,
			[maxVersion]
		)
		return results
	})
}

const getPopnLatestMusicMap = (maxVersion: number): Promise<Map<string, DB.PopnStaticMusic & Row>> => {
	if (maxVersion < 0) return Promise.resolve(new Map())
	return cached(`popn_static_music_map:${maxVersion}`, STATIC_TTL_MS, async () => {
		const rows = await getPopnLatestMusicList(maxVersion)
		const map = new Map<string, DB.PopnStaticMusic & Row>()
		for (const row of rows) {
			map.set(`${row.songId}:${row.chartId}`, row)
		}
		return map
	})
}

const PopnStaticMusic = new Hono().get("music", async c => {
	try {
		const { userId } = c.payload
		const maxVersion = await getMaxAllowedPopnVersion(userId)
		if (maxVersion < 0) {
			return c.json([] as (DB.PopnStaticMusic & Row)[])
		}
		return await cachedJsonResponse(c, `popn_static_music:${maxVersion}`, STATIC_TTL_MS, () =>
			getPopnLatestMusicList(maxVersion)
		)
	} catch (error) {
		throw rethrowWithMessage("Failed to get Pop'n static music", error)
	}
})

const PopnProfileRoutes = new Hono().get("playlog", async c => {
	try {
		const { userId } = c.payload
		const maxVersion = await getMaxAllowedPopnVersion(userId)
		if (maxVersion < 0) {
			return c.json([])
		}
		return await cachedPlaylogResponse(c, "popn_playlog", userId, `v${maxVersion}`, async () => {
			const [[rows], musicMap] = await Promise.all([
				db.execute<(DB.PopnPlaylog & Row)[]>(
					`SELECT p.*, 1 AS cnt
					FROM popn_playlog p
					WHERE p.user_id = ?
					ORDER BY p.playdate DESC, p.id DESC`,
					[userId]
				),
				getPopnLatestMusicMap(maxVersion)
			])

			return rows.map(row => {
				const m = musicMap.get(`${row.music_num}:${row.sheet_num}`)
				return {
					...row,
					title: m?.title ?? null,
					artist: m?.artist ?? null,
					genre: m?.genre ?? null,
					category: m?.category ?? null,
					difficulty: m?.difficulty ?? null,
					chartId: m?.chartId ?? null
				}
			})
		})
	} catch (error) {
		throw rethrowWithMessage("Failed to get Pop'n playlog", error)
	}
})

const popnSettingsSchema = z
	.object({
		musicPhase: z.number().int().min(0).max(8).optional(),
		extraStagePhase: z.number().int().min(0).max(4).optional(),
		tataitePonponPhase: z.number().int().min(0).max(12).optional(),
		forceUnlockSongs: z.boolean().optional(),
		forceUnlockDeco: z.boolean().optional(),
		enableTimePlayMode: z.boolean().optional(),
		enableLicenses: z.boolean().optional()
	})
	.strict()

const PopnSettingsRoutes = new Hono()
	.get("/", async c => {
		try {
			const { userId } = c.payload
			const options = await getPopnUserOptions(userId)
			return c.json(options)
		} catch (error) {
			throw rethrowWithMessage("Failed to get Pop'n settings", error)
		}
	})
	.post("/", validateJson(popnSettingsSchema), async c => {
		try {
			const { userId } = c.payload
			const settings = c.req.valid("json")
			await updatePopnUserOptions(userId, settings)
			return c.json(settings)
		} catch (error) {
			throw rethrowWithMessage("Failed to update Pop'n settings", error)
		}
	})
	.get("/forceUnlock", async c => {
		try {
			const { userId } = c.payload
			const options = await getPopnUserOptions(userId)
			return c.json({ forceUnlockSongs: options.forceUnlockSongs })
		} catch (error) {
			throw rethrowWithMessage("Failed to get Pop'n song force-unlock setting", error)
		}
	})
	.post("/forceUnlock", validateJson(z.object({ enabled: z.boolean() }).strict()), async c => {
		try {
			const { userId } = c.payload
			const { enabled } = c.req.valid("json")
			await updatePopnUserOptions(userId, { forceUnlockSongs: enabled })
			return c.json({ forceUnlockSongs: enabled })
		} catch (error) {
			throw rethrowWithMessage("Failed to update Pop'n song force-unlock setting", error)
		}
	})

export const PopnRoutes = new Hono()
	.use("*", requireNoRestriction("game", "popn"))
	.route("static", PopnStaticMusic)
	.route("profile", PopnProfileRoutes)
	.route("settings", PopnSettingsRoutes)
