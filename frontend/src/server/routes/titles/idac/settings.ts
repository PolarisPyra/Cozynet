import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { DB, DaphnisUserOptionKey } from "@/app/shared/types"
import { db } from "@/server/db"
import type { ResultHeader, Row } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { signAndSetCookie } from "@/server/utils/cookie"
import { rethrowWithMessage } from "@/server/utils/error"
import { getUserGameVersions } from "@/server/utils/versions"

import { resolveIdacStaticVersion, resolveUserIdacVersion } from "./static-version"

interface ConfigRow {
	steering_intensity: number | null
	transmission_type: number | null
	default_viewpoint: number | null
	favorite_bgm: number | null
	bgm_volume: number | null
	se_volume: number | null
	master_volume: number | null
	store_battle_policy: number | null
	battle_onomatope_display: number | null
	cornering_guide: number | null
	minimap: number | null
	line_guide: number | null
	ghost: number | null
	race_exit: number | null
	result_skip: number | null
	stamp_select_skip: number | null
	visible_my_stats: number | null
	visible_rival_stats: number | null
}

interface PolicyOptionRow {
	itemId: number
	name: string | null
}

const configSchema = z.object({
	steering_intensity: z.number().int().min(0).max(10),
	transmission_type: z.number().int().min(0).max(1),
	default_viewpoint: z.number().int().min(0).max(2),
	bgm_volume: z.number().int().min(0).max(10),
	se_volume: z.number().int().min(0).max(10),
	master_volume: z.number().int().min(0).max(10),
	store_battle_policy: z.number().int().min(0).max(20),
	battle_onomatope_display: z.number().int().min(0).max(1),
	cornering_guide: z.number().int().min(0).max(1),
	minimap: z.number().int().min(0).max(1),
	line_guide: z.number().int().min(0).max(1),
	ghost: z.number().int().min(0).max(1),
	race_exit: z.number().int().min(0).max(1),
	result_skip: z.number().int().min(0).max(1),
	stamp_select_skip: z.number().int().min(0).max(1),
	visible_my_stats: z.number().int().min(0).max(1),
	visible_rival_stats: z.number().int().min(0).max(1)
})

const IdacSettingsRoutes = new Hono()
	.get("/versions", async c => {
		try {
			const { userId } = c.payload
			const [rows] = await db.execute<({ version: number } & Row)[]>(
				`SELECT DISTINCT version
				FROM idac_profile
				WHERE "user" = ?
				ORDER BY version DESC`,
				[userId]
			)
			return c.json({
				versions: rows.map(r => Number(r.version))
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch Initial D versions", error)
		}
	})
	.post(
		"/version",
		validateJson(
			z.object({
				version: z.number().int().min(0).max(99)
			})
		),
		async c => {
			const conn = await db.getConnection()
			try {
				await conn.beginTransaction()
				const { userId, aimeCardId } = c.payload
				const { version } = c.req.valid("json")

				const [profileRows] = await conn.execute<Row[]>(
					`SELECT 1 FROM idac_profile WHERE "user" = ? AND version = ? LIMIT 1`,
					[userId, version]
				)
				if (profileRows.length === 0) {
					throw new HTTPException(400, { message: "Invalid or unavailable Initial D version" })
				}

				await conn.execute<ResultHeader>(
					`INSERT INTO cozynet_user_option ("user", "key", value)
					VALUES (?, ?, ?)
					ON CONFLICT ("user", "key") DO UPDATE SET value = EXCLUDED.value`,
					[userId, DaphnisUserOptionKey.IdacVersion, String(version)]
				)

				const [users] = await conn.execute<(DB.AimeUser & Row)[]>("SELECT * FROM aime_user WHERE id = ?", [
					userId
				])
				const user = users[0]
				if (!user) {
					throw new HTTPException(404, { message: "User not found" })
				}

				let card: (DB.AimeCard & Row) | undefined
				if (aimeCardId) {
					const [cards] = await conn.execute<(DB.AimeCard & Row)[]>(
						`SELECT * FROM aime_card WHERE access_code = ? AND "user" = ? LIMIT 1`,
						[aimeCardId, userId]
					)
					card = cards[0]
				}
				if (!card) {
					const [fallbackCards] = await conn.execute<(DB.AimeCard & Row)[]>(
						`SELECT * FROM aime_card WHERE "user" = ? ORDER BY id ASC LIMIT 1`,
						[userId]
					)
					card = fallbackCards[0]
				}

				const versions = await getUserGameVersions(userId, conn)
				const cookieResult = await signAndSetCookie(c, user, card, versions)

				await conn.commit()
				return c.json(cookieResult)
			} catch (error) {
				await conn.rollback()
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to update Initial D version", error)
			} finally {
				conn.release()
			}
		}
	)
	.get("/config", async c => {
		try {
			const { userId, versions } = c.payload
			const userVersion = await resolveUserIdacVersion(userId, versions.idac_version)
			const staticVersion = await resolveIdacStaticVersion(userVersion)

			const [[profileRows], [configRows], [policies]] = await Promise.all([
				userVersion !== null
					? db.execute<({ username: string | null } & Row)[]>(
							`SELECT username FROM idac_profile WHERE "user" = ? AND version = ? LIMIT 1`,
							[userId, userVersion]
						)
					: Promise.resolve([[] as ({ username: string | null } & Row)[]]),
				db.execute<(ConfigRow & Row)[]>(
					`SELECT
						steering_intensity, transmission_type, default_viewpoint, favorite_bgm,
						bgm_volume, se_volume, master_volume, store_battle_policy,
						battle_onomatope_display, cornering_guide, minimap, line_guide,
						ghost, race_exit, result_skip, stamp_select_skip,
						visible_my_stats, visible_rival_stats
					FROM idac_profile_config
					WHERE "user" = ?
					LIMIT 1`,
					[userId]
				),
				db.execute<(PolicyOptionRow & Row)[]>(
					`SELECT "itemId", name
					FROM cozynet_static_idac_item
					WHERE version = ? AND category = 'store_battle_policy'
					ORDER BY "itemId" ASC`,
					[staticVersion]
				)
			])

			return c.json({
				hasProfile: profileRows.length > 0,
				userVersion,
				staticVersion,
				username: profileRows[0]?.username ?? null,
				config: configRows[0] ?? null,
				storeBattlePolicies: policies
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D settings", error)
		}
	})
	.post(
		"/username",
		validateJson(
			z.object({
				username: z.string().trim().min(1, "Driver name is required").max(16, "Driver name must be 16 characters or fewer")
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const userVersion = await resolveUserIdacVersion(userId, versions.idac_version)
				if (userVersion === null) {
					throw new HTTPException(404, { message: "Initial D profile not found" })
				}

				const { username } = c.req.valid("json")
				const [result] = await db.execute<ResultHeader>(
					`UPDATE idac_profile SET username = ? WHERE "user" = ? AND version = ?`,
					[username, userId, userVersion]
				)
				if (result.affectedRows === 0) {
					throw new HTTPException(404, { message: "Initial D profile not found" })
				}
				return c.json({ ok: true, username })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to update driver name", error)
			}
		}
	)
	.post("/config", validateJson(configSchema), async c => {
		try {
			const { userId, versions } = c.payload
			const userVersion = await resolveUserIdacVersion(userId, versions.idac_version)
			if (userVersion === null) {
				throw new HTTPException(404, { message: "Initial D profile not found" })
			}

			const body = c.req.valid("json")
			await db.execute<ResultHeader>(
				`INSERT INTO idac_profile_config (
					"user", config_id,
					steering_intensity, transmission_type, default_viewpoint,
					bgm_volume, se_volume, master_volume, store_battle_policy,
					battle_onomatope_display, cornering_guide, minimap, line_guide,
					ghost, race_exit, result_skip, stamp_select_skip,
					visible_my_stats, visible_rival_stats
				)
				VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT ("user") DO UPDATE SET
					steering_intensity = EXCLUDED.steering_intensity,
					transmission_type = EXCLUDED.transmission_type,
					default_viewpoint = EXCLUDED.default_viewpoint,
					bgm_volume = EXCLUDED.bgm_volume,
					se_volume = EXCLUDED.se_volume,
					master_volume = EXCLUDED.master_volume,
					store_battle_policy = EXCLUDED.store_battle_policy,
					battle_onomatope_display = EXCLUDED.battle_onomatope_display,
					cornering_guide = EXCLUDED.cornering_guide,
					minimap = EXCLUDED.minimap,
					line_guide = EXCLUDED.line_guide,
					ghost = EXCLUDED.ghost,
					race_exit = EXCLUDED.race_exit,
					result_skip = EXCLUDED.result_skip,
					stamp_select_skip = EXCLUDED.stamp_select_skip,
					visible_my_stats = EXCLUDED.visible_my_stats,
					visible_rival_stats = EXCLUDED.visible_rival_stats`,
				[
					userId,
					body.steering_intensity,
					body.transmission_type,
					body.default_viewpoint,
					body.bgm_volume,
					body.se_volume,
					body.master_volume,
					body.store_battle_policy,
					body.battle_onomatope_display,
					body.cornering_guide,
					body.minimap,
					body.line_guide,
					body.ghost,
					body.race_exit,
					body.result_skip,
					body.stamp_select_skip,
					body.visible_my_stats,
					body.visible_rival_stats
				]
			)

			return c.json({ ok: true })
		} catch (error) {
			if (error instanceof HTTPException) throw error
			throw rethrowWithMessage("Failed to update Initial D driving options", error)
		}
	})

export { IdacSettingsRoutes }
