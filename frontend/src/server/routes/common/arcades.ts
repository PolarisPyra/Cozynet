import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { DB } from "@/app/shared/types"
import { arcadeNameSchema, arcadeNicknameSchema } from "@/app/shared/types/validation/auth"
import { db } from "@/server/db"
import type { ResultHeader, Row } from "@/server/db"
import { requireCapability } from "@/server/middleware/requireCapability"
import { validateJson } from "@/server/middleware/validator"
import { getRequestIp, recordAudit } from "@/server/utils/audit"
import { rethrowWithMessage } from "@/server/utils/error"

const ArcadeRoutes = new Hono()
	.get("list", requireCapability("arcades.read"), async c => {
		try {
			const [results] = await db.execute<(DB.Machine & Row)[]>(
				`SELECT
					m.id AS machine_id,
					a.id AS id,
					a.id AS arcade,
					m.serial,
					m.board,
					m.game,
					m.country AS machine_country,
					m.timezone AS machine_timezone,
					NULL::boolean AS ota_enable,
					m.memo,
					m.is_cab,
					m.data,
					a.name,
					a.nickname,
					a.country,
					a.country_id,
					a.state,
					a.city,
					a.region_id,
					a.timezone,
					a.ip,
					ao."user",
					ao.permissions
				FROM arcade a
				LEFT JOIN machine m ON a.id = m.arcade
				LEFT JOIN arcade_owner ao ON a.id = ao.arcade`
			)
			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch arcades", error)
		}
	})
	.get("current", async c => {
		try {
			const { userId } = c.payload
			if (!userId) {
				throw new HTTPException(403)
			}

			const [results] = await db.execute<(DB.Machine & Row)[]>(
				`SELECT
					m.id,
					m.arcade,
					m.serial,
					m.board,
					m.game,
					m.country,
					m.timezone,
					m.memo,
					m.is_cab,
					a.name,
					a.nickname,
					a.country AS arcade_country,
					a.country_id,
					a.state,
					a.city,
					a.region_id,
					a.timezone AS arcade_timezone,
					a.ip,
					ao."user",
					ao.permissions
				FROM machine m
				LEFT JOIN arcade a ON m.arcade = a.id
				LEFT JOIN arcade_owner ao ON a.id = ao.arcade
				WHERE ao."user" = ? AND ao.permissions = 1`,
				[userId]
			)
			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch owned arcades", error)
		}
	})
	.get("users", requireCapability("users.read"), async c => {
		try {
			const [results] = await db.execute<(DB.AimeUser & Row)[]>(
				`SELECT au.id, au.username, au.email, au.permissions, au.created_date, au.last_login_date, au.suspend_expire_time, ac.access_code
				FROM aime_user au
				LEFT JOIN aime_card ac ON au.id = ac."user"`
			)
			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch arcade users", error)
		}
	})
	.post(
		"update/location",
		validateJson(
			z
				.object({
					arcade: z.number().int().positive(),
					country: z.string().trim().min(1).max(128),
					state: z.string().trim().min(1).max(128),
					regionId: z.number().int().nonnegative()
				})
				.strict()
		),
		async c => {
			try {
				const { userId } = c.payload
				const { arcade, country, state, regionId } = c.req.valid("json")

				if (!userId) {
					throw new HTTPException(403)
				}

				if (!c.auth.hasCapability("arcades.manage")) {
					const [ownership] = await db.execute<({ count: number } & Row)[]>(
						`SELECT COUNT(*) as count FROM arcade_owner WHERE arcade = ? AND "user" = ? AND permissions = 1`,
						[arcade, userId]
					)

					if (!ownership?.[0]?.count) {
						throw new HTTPException(403, {
							message: "You do not have permission to update this arcade"
						})
					}
				}

				const [update] = await db.execute<ResultHeader>(
					`UPDATE arcade
					SET country = ?, state = ?, region_id = ?
					WHERE id = ?`,
					[country, state, regionId, arcade]
				)

				if (update.affectedRows === 0) {
					throw new HTTPException(404, { message: "Arcade not found" })
				}

				return c.json({
					success: true,
					message: "Arcade location updated successfully"
				})
			} catch (error) {
				throw rethrowWithMessage("Failed to update arcade location", error)
			}
		}
	)
	.post(
		"update/name",
		validateJson(
			z
				.object({
					arcade: z.number().int().positive(),
					name: arcadeNameSchema.optional(),
					nickname: arcadeNicknameSchema.optional()
				})
				.strict()
				.refine(data => data.name !== undefined || data.nickname !== undefined, {
					message: "At least one field must be provided"
				})
		),
		async c => {
			try {
				const { userId } = c.payload
				const { arcade, name, nickname } = c.req.valid("json")

				if (!c.auth.hasCapability("arcades.manage")) {
					const [ownership] = await db.execute<({ count: number } & Row)[]>(
						`SELECT COUNT(*) as count FROM arcade_owner WHERE arcade = ? AND "user" = ? AND permissions = 1`,
						[arcade, userId]
					)

					if (!ownership?.[0]?.count) {
						throw new HTTPException(403, {
							message: "You do not have permission to rename this arcade"
						})
					}
				}

				if (name !== undefined) {
					await db.execute<ResultHeader>("UPDATE arcade SET name = ? WHERE id = ?", [name, arcade])
				}

				if (nickname !== undefined) {
					await db.execute<ResultHeader>("UPDATE arcade SET nickname = ? WHERE id = ?", [nickname, arcade])
				}

				return c.json({
					success: true,
					message: "Arcade name updated successfully"
				})
			} catch (error) {
				throw rethrowWithMessage("Failed to update arcade name", error)
			}
		}
	)
	.post(
		"update",
		requireCapability("arcades.manage"),
		validateJson(
			z
				.object({
					arcade: z.number().int().positive(),
					user: z.number().int().positive()
				})
				.strict()
		),
		async c => {
			try {
				const { arcade, user } = c.req.valid("json")

				const [update] = await db.execute<ResultHeader>(
					`UPDATE arcade_owner
					SET "user" = ?
					WHERE arcade = ? AND permissions = 1`,
					[user, arcade]
				)

				if (update.affectedRows === 0) {
					throw new HTTPException(404, {
						message: "Arcade owner record not found"
					})
				}

				await recordAudit(db, {
					actorUserId: c.payload.userId,
					targetUserId: user,
					action: "arcade.owner.update",
					resourceType: "arcade",
					resourceId: arcade,
					detail: `Transferred arcade #${arcade} ownership to user #${user}`,
					ipAddress: getRequestIp(c)
				})

				return c.json({
					success: true,
					message: "Arcade owner updated successfully"
				})
			} catch (error) {
				throw rethrowWithMessage("Failed to update arcade owner", error)
			}
		}
	)

export { ArcadeRoutes }
