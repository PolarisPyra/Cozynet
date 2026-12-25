import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { arcadeNameSchema, arcadeNicknameSchema, keychipSerialSchema } from "@/app/shared/types/validation/auth"
import { hasAnyAdminCapability } from "@/app/shared/utils/rbac"
import { db } from "@/server/db"
import type { ResultHeader, Row } from "@/server/db"
import { requireCapability } from "@/server/middleware/requireCapability"
import { validateJson } from "@/server/middleware/validator"
import { getRequestIp, recordAudit } from "@/server/utils/audit"
import { invalidateCacheKey } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"

import { AdminArcadeRoutes } from "./admin-arcades"
import { AdminAuditRoutes } from "./admin-audit"
import { AdminPolicyRoutes } from "./admin-policy"
import { AdminPresetRoutes } from "./admin-presets"
import { AdminUserRoutes } from "./admin-users"
import { AdminVersionRoutes } from "./admin-versions"

const AdminRoutes = new Hono()
	.get("/roles", async c => {
		try {
			const auth = c.auth
			if (!auth?.userId) {
				throw new HTTPException(403)
			}

			const capabilities = [...auth.capabilities]
			return c.json({
				hasAdminAccess: hasAnyAdminCapability(capabilities),
				roles: auth.roles,
				capabilities,
				maxRank: auth.maxRank
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to check user roles", error)
		}
	})

	.post(
		"/keychip/generate",
		requireCapability("arcades.manage"),
		validateJson(
			z
				.object({
					arcade_nickname: arcadeNicknameSchema,
					name: arcadeNameSchema,
					game: z.enum(["aime", "SDEW"]),
					namcopcbid: keychipSerialSchema.optional().or(z.literal("")),
					aimecard: keychipSerialSchema.optional().or(z.literal(""))
				})
				.strict()
				.refine(data => (data.game === "SDEW" ? Boolean(data.namcopcbid) : Boolean(data.aimecard)), {
					message: "Serial is required for selected game"
				})
		),
		async c => {
			try {
				const userId = c.auth.userId
				const body = c.req.valid("json")
				const { arcade_nickname, name, game, namcopcbid, aimecard } = body

				const [existingArcade] = await db.execute<Row[]>(
					`SELECT id
					FROM arcade
					WHERE name = ?
					AND nickname = ?`,
					[name, arcade_nickname]
				)

				if (existingArcade[0]) {
					throw new HTTPException(400, { message: "Arcade already exists" })
				}

				const serialId = game === "SDEW" ? namcopcbid : aimecard
				if (!serialId) {
					throw new HTTPException(400, { message: "Serial is required" })
				}

				const [existingMachine] = await db.execute<Row[]>(
					`SELECT id
					FROM machine
					WHERE serial = ?`,
					[serialId]
				)

				if (existingMachine[0]) {
					throw new HTTPException(400, { message: "Serial is already registered" })
				}

				const connection = await db.getConnection()
				let arcadeId = 0
				try {
					await connection.beginTransaction()

					const [result] = await connection.execute<ResultHeader>(
						`INSERT INTO arcade (name, nickname)
						VALUES (?, ?) RETURNING id`,
						[name, arcade_nickname]
					)
					arcadeId = result.insertId

					await connection.execute<ResultHeader>(
						`INSERT INTO arcade_owner ("user", arcade, permissions)
						VALUES (?, ?, ?)`,
						[userId, arcadeId, 1]
					)

					await connection.execute<ResultHeader>(
						`INSERT INTO machine (arcade, serial, game)
						VALUES (?, ?, ?)`,
						[arcadeId, serialId, game === "SDEW" ? game : null]
					)

					await recordAudit(connection, {
						actorUserId: userId,
						targetUserId: userId,
						action: "arcade.keychip_generate",
						resourceType: "arcade",
						resourceId: arcadeId,
						detail: `serial=${serialId}, game=${game}`,
						ipAddress: getRequestIp(c)
					})

					await connection.commit()
					invalidateCacheKey("resp:admin:users")
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				return c.json({ success: true, arcadeId })
			} catch (error) {
				throw rethrowWithMessage("Failed to generate keychip", error)
			}
		}
	)
	.route("/arcades", AdminArcadeRoutes)
	.route("/users", AdminUserRoutes)
	.route("/policy", AdminPolicyRoutes)
	.route("/versions", AdminVersionRoutes)
	.route("/presets", AdminPresetRoutes)
	.route("/audit", AdminAuditRoutes)

export { AdminRoutes }
