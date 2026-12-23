import { Hono } from "hono"
import { z } from "zod"

import { DB, DaphnisUserOptionKey } from "@/app/shared/types"
import { db } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { STATIC_TTL_MS, cached, cachedJsonResponse, cachedPlaylogResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import type { ResultHeader, Row } from "@/server/db"

const getPopnLatestMusicList = (): Promise<(DB.PopnStaticMusic & Row)[]> =>
	cached("popn_static_music_rows", STATIC_TTL_MS, async () => {
		const [results] = await db.execute<(DB.PopnStaticMusic & Row)[]>(`
			SELECT DISTINCT ON ("songId", "chartId") *
			FROM popn_static_music
			ORDER BY "songId", "chartId", version DESC
		`)
		return results
	})

const getPopnLatestMusicMap = (): Promise<Map<string, DB.PopnStaticMusic & Row>> =>
	cached("popn_static_music_map", STATIC_TTL_MS, async () => {
		const rows = await getPopnLatestMusicList()
		const map = new Map<string, DB.PopnStaticMusic & Row>()
		for (const row of rows) {
			map.set(`${row.songId}:${row.chartId}`, row)
		}
		return map
	})

const PopnStaticMusic = new Hono().get("music", async c => {
	try {
		return await cachedJsonResponse(c, "popn_static_music", STATIC_TTL_MS, getPopnLatestMusicList)
	} catch (error) {
		throw rethrowWithMessage("Failed to get Pop'n static music", error)
	}
})

const PopnProfileRoutes = new Hono().get("playlog", async c => {
	try {
		const { userId } = c.payload
		return await cachedPlaylogResponse(c, "popn_playlog", userId, "", async () => {
			const [[rows], musicMap] = await Promise.all([
				db.execute<(DB.PopnPlaylog & Row)[]>(
					`SELECT p.*, 1 AS cnt
					FROM popn_playlog p
					WHERE p.user_id = ?
					ORDER BY p.playdate DESC, p.id DESC`,
					[userId]
				),
				getPopnLatestMusicMap()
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

const popnSettings = {
	musicPhase: {
		key: DaphnisUserOptionKey.PopnMusicPhase,
		defaultValue: 7
	},
	extraStagePhase: {
		key: DaphnisUserOptionKey.PopnExtraStagePhase,
		defaultValue: 0
	},
	tataitePonponPhase: {
		key: DaphnisUserOptionKey.PopnTataitePonponPhase,
		defaultValue: 0
	},
	forceUnlockSongs: {
		key: DaphnisUserOptionKey.PopnForceUnlockSongs,
		defaultValue: 1
	},
	forceUnlockDeco: {
		key: DaphnisUserOptionKey.PopnForceUnlockDeco,
		defaultValue: 1
	},
	enableTimePlayMode: {
		key: DaphnisUserOptionKey.PopnEnableTimePlayMode,
		defaultValue: 1
	},
	enableLicenses: {
		key: DaphnisUserOptionKey.PopnEnableLicenses,
		defaultValue: 1
	}
} as const

const popnSettingsSchema = z.object({
	musicPhase: z.number().int().min(0).max(7).optional(),
	extraStagePhase: z.number().int().min(0).max(3).optional(),
	tataitePonponPhase: z.number().int().min(0).max(11).optional(),
	forceUnlockSongs: z.boolean().optional(),
	forceUnlockDeco: z.boolean().optional(),
	enableTimePlayMode: z.boolean().optional(),
	enableLicenses: z.boolean().optional()
})

const PopnSettingsRoutes = new Hono()
	.get("/", async c => {
		try {
			const { userId } = c.payload
			const keys = Object.values(popnSettings).map(setting => setting.key)
			const [rows] = await db.execute<(Pick<DB.DaphnisUserOption, "key" | "value"> & Row)[]>(
				`SELECT "key", value FROM cozynet_user_option WHERE "user" = ? AND "key" IN (${keys.map(() => "?").join(", ")})`,
				[userId, ...keys]
			)
			const values = new Map(rows.map(row => [row.key, Number(row.value)]))

			return c.json({
				musicPhase: values.get(popnSettings.musicPhase.key) ?? popnSettings.musicPhase.defaultValue,
				extraStagePhase: values.get(popnSettings.extraStagePhase.key) ?? popnSettings.extraStagePhase.defaultValue,
				tataitePonponPhase:
					values.get(popnSettings.tataitePonponPhase.key) ?? popnSettings.tataitePonponPhase.defaultValue,
				forceUnlockSongs:
					(values.get(popnSettings.forceUnlockSongs.key) ?? popnSettings.forceUnlockSongs.defaultValue) !== 0,
				forceUnlockDeco:
					(values.get(popnSettings.forceUnlockDeco.key) ?? popnSettings.forceUnlockDeco.defaultValue) !== 0,
				enableTimePlayMode:
					(values.get(popnSettings.enableTimePlayMode.key) ?? popnSettings.enableTimePlayMode.defaultValue) !== 0,
				enableLicenses: (values.get(popnSettings.enableLicenses.key) ?? popnSettings.enableLicenses.defaultValue) !== 0
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to get Pop'n settings", error)
		}
	})
	.post("/", validateJson(popnSettingsSchema), async c => {
		try {
			const { userId } = c.payload
			const settings = c.req.valid("json")
			const settingEntries = Object.entries(settings) as [keyof typeof popnSettings, number | boolean][]

			for (const [name, value] of settingEntries) {
				const definition = popnSettings[name]
				const storedValue = typeof value === "boolean" ? (value ? 1 : 0) : value
				await db.execute<ResultHeader>(
					`INSERT INTO cozynet_user_option ("user", "key", value)
					VALUES (?, ?, ?)
					ON CONFLICT ("user", "key") DO UPDATE SET value = EXCLUDED.value`,
					[userId, definition.key, storedValue]
				)
			}

			return c.json(settings)
		} catch (error) {
			throw rethrowWithMessage("Failed to update Pop'n settings", error)
		}
	})
	.get("/forceUnlock", async c => {
		try {
			const { userId } = c.payload
			const [rows] = await db.execute<(Pick<DB.DaphnisUserOption, "value"> & Row)[]>(
				`SELECT value FROM cozynet_user_option WHERE "user" = ? AND key = ?`,
				[userId, DaphnisUserOptionKey.PopnForceUnlockSongs]
			)

			return c.json({ forceUnlockSongs: Number(rows[0]?.value ?? 0) !== 0 })
		} catch (error) {
			throw rethrowWithMessage("Failed to get Pop'n song force-unlock setting", error)
		}
	})
	.post("/forceUnlock", validateJson(z.object({ enabled: z.boolean() })), async c => {
		try {
			const { userId } = c.payload
			const { enabled } = c.req.valid("json")
			const value = enabled ? 1 : 0
			await db.execute<ResultHeader>(
				`INSERT INTO cozynet_user_option ("user", "key", value)
				VALUES (?, ?, ?)
				ON CONFLICT ("user", "key") DO UPDATE SET value = EXCLUDED.value`,
				[userId, DaphnisUserOptionKey.PopnForceUnlockSongs, value]
			)

			return c.json({ forceUnlockSongs: enabled })
		} catch (error) {
			throw rethrowWithMessage("Failed to update Pop'n song force-unlock setting", error)
		}
	})

export const PopnRoutes = new Hono()
	.route("static", PopnStaticMusic)
	.route("profile", PopnProfileRoutes)
	.route("settings", PopnSettingsRoutes)
