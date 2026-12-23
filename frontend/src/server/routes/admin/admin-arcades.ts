import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { UserRole } from "@/app/shared/types"
import { keychipSerialSchema, pcbidSchema } from "@/app/shared/types/validation/auth"
import { db } from "@/server/db"
import { validateJson, validateParams } from "@/server/middleware/validator"
import { invalidateCacheKey } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import type { Connection, ResultHeader, Row } from "@/server/db"

const positiveIntParam = z
	.string()
	.regex(/^[1-9]\d*$/, "Invalid ID")
	.transform(Number)
const arcadeIdParamSchema = z.object({ id: positiveIntParam })
const arcadeMachineParamSchema = z.object({ id: positiveIntParam, machineId: positiveIntParam })

const isUniqueViolation = (error: unknown): boolean =>
	typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505"

type ArcadeLookupRow = {
	id: number
	name: string | null
	nickname: string | null
	serial: string
	ownerUser: number | null
	ownerUsername: string | null
} & Row

const assertAdmin = (userId: number | undefined, permissions: number | undefined) => {
	if (!userId || permissions !== UserRole.Admin) throw new HTTPException(403)
}

const getArcadeById = async (arcadeId: number, connection: Connection) => {
	const [arcades] = await connection.execute<ArcadeLookupRow[]>(
		`SELECT a.id, a.name, a.nickname, m.serial,
			ao."user" AS "ownerUser", owner.username AS "ownerUsername"
		FROM arcade a
		INNER JOIN machine m ON m.arcade = a.id
		LEFT JOIN arcade_owner ao ON ao.arcade = a.id AND ao.permissions = 1
		LEFT JOIN aime_user owner ON owner.id = ao."user"
		WHERE a.id = ?
		LIMIT 1
		FOR UPDATE`,
		[arcadeId]
	)
	return arcades[0]
}

const AdminArcadeRoutes = new Hono()
	.get("/", async c => {
		try {
			assertAdmin(c.payload.userId, c.payload.permissions)
			const serial = c.req.query("serial")?.trim().toUpperCase()
			if (!serial) {
				const [arcades] = await db.execute<ArcadeLookupRow[]>(
					`SELECT a.id, a.name, a.nickname, m.serial,
						ao."user" AS "ownerUser", owner.username AS "ownerUsername"
					FROM machine m
					INNER JOIN arcade a ON a.id = m.arcade
					LEFT JOIN arcade_owner ao ON ao.arcade = a.id AND ao.permissions = 1
					LEFT JOIN aime_user owner ON owner.id = ao."user"
					ORDER BY m.serial ASC`
				)
				return c.json({ arcades })
			}

			const [arcades] = await db.execute<ArcadeLookupRow[]>(
				`SELECT a.id, a.name, a.nickname, m.serial,
					ao."user" AS "ownerUser", owner.username AS "ownerUsername"
				FROM machine m
				INNER JOIN arcade a ON a.id = m.arcade
				LEFT JOIN arcade_owner ao ON ao.arcade = a.id AND ao.permissions = 1
				LEFT JOIN aime_user owner ON owner.id = ao."user"
				WHERE m.serial = ?
				LIMIT 1`,
				[serial]
			)

			return c.json({ arcade: arcades[0] ?? null })
		} catch (error) {
			throw rethrowWithMessage("Failed to find arcade by serial", error)
		}
	})
	.post(
		"/:id/owner",
		validateParams(arcadeIdParamSchema),
		validateJson(z.object({ userId: z.number().int().positive() })),
		async c => {
			try {
				assertAdmin(c.payload.userId, c.payload.permissions)
				const { id: arcadeId } = c.req.valid("param")
				const { userId: targetUserId } = c.req.valid("json")

				const [targetUsers] = await db.execute<Row[]>("SELECT id, username FROM aime_user WHERE id = ?", [
					targetUserId
				])
				const targetUser = targetUsers[0] as { id: number; username: string | null } | undefined
				if (!targetUser) throw new HTTPException(404, { message: "Target user not found" })

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const arcade = await getArcadeById(arcadeId, connection)
					if (!arcade) throw new HTTPException(404, { message: "Arcade not found" })
					if (!arcade.ownerUser) {
						throw new HTTPException(409, { message: "The selected arcade has no current owner" })
					}
					if (arcade.ownerUser === targetUserId) {
						throw new HTTPException(409, { message: "This user already owns the selected arcade" })
					}
					const [existingOwnership] = await connection.execute<Row[]>(
						`SELECT 1 FROM arcade_owner WHERE arcade = ? AND "user" = ? LIMIT 1`,
						[arcadeId, targetUserId]
					)
					if (existingOwnership.length > 0) {
						throw new HTTPException(409, {
							message: "The selected user already has an arcade_owner record for this arcade"
						})
					}

					const [result] = await connection.execute<ResultHeader>(
						`UPDATE arcade_owner SET "user" = ? WHERE arcade = ? AND permissions = 1`,
						[targetUserId, arcadeId]
					)
					if (result.affectedRows !== 1) {
						throw new HTTPException(409, { message: "The arcade owner changed before reassignment" })
					}

					await connection.commit()
					invalidateCacheKey("resp:admin:users")
					return c.json({
						success: true,
						arcadeId,
						arcadeName: arcade.name,
						keychipId: arcade.serial,
						userId: targetUser.id,
						username: targetUser.username
					})
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}
			} catch (error) {
				throw rethrowWithMessage("Failed to reassign arcade owner", error)
			}
		}
	)
	.put(
		"/:id/machine/:machineId",
		validateParams(arcadeMachineParamSchema),
		validateJson(z.object({ serial: keychipSerialSchema })),
		async c => {
			try {
				assertAdmin(c.payload.userId, c.payload.permissions)
				const { id: arcadeId, machineId } = c.req.valid("param")
				const { serial } = c.req.valid("json")

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()

					const [machines] = await connection.execute<Row[]>(
						"SELECT id FROM machine WHERE id = ? AND arcade = ? FOR UPDATE",
						[machineId, arcadeId]
					)
					if (!machines[0]) throw new HTTPException(404, { message: "Machine not found for this arcade" })

					const [duplicates] = await connection.execute<Row[]>(
						"SELECT id FROM machine WHERE serial = ? AND id <> ? LIMIT 1 FOR UPDATE",
						[serial, machineId]
					)
					if (duplicates[0]) {
						throw new HTTPException(409, { message: "That PCBID/keychip serial is already in use" })
					}

					await connection.execute<ResultHeader>("UPDATE machine SET serial = ? WHERE id = ? AND arcade = ?", [
						serial,
						machineId,
						arcadeId
					])

					await connection.commit()
					invalidateCacheKey("resp:admin:users")
					return c.json({ success: true, machineId, serial })
				} catch (error) {
					await connection.rollback()
					if (isUniqueViolation(error)) {
						throw new HTTPException(409, { message: "That PCBID/keychip serial is already in use" })
					}
					throw error
				} finally {
					connection.release()
				}
			} catch (error) {
				throw rethrowWithMessage("Failed to update machine serial", error)
			}
		}
	)
	.put(
		"/:id/machine/:machineId/pcbid",
		validateParams(arcadeMachineParamSchema),
		validateJson(z.object({ pcbid: pcbidSchema })),
		async c => {
			try {
				assertAdmin(c.payload.userId, c.payload.permissions)
				const { id: arcadeId, machineId } = c.req.valid("param")
				const { pcbid } = c.req.valid("json")

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()

					const [machines] = await connection.execute<Row[]>(
						"SELECT id FROM machine WHERE id = ? AND arcade = ? FOR UPDATE",
						[machineId, arcadeId]
					)
					if (!machines[0]) throw new HTTPException(404, { message: "Machine not found for this arcade" })

					const [duplicates] = await connection.execute<Row[]>(
						"SELECT id FROM machine WHERE pcbid = ? AND id <> ? LIMIT 1 FOR UPDATE",
						[pcbid, machineId]
					)
					if (duplicates[0]) {
						throw new HTTPException(409, { message: "That PCBID is already in use" })
					}

					await connection.execute<ResultHeader>("UPDATE machine SET pcbid = ? WHERE id = ? AND arcade = ?", [
						pcbid,
						machineId,
						arcadeId
					])

					await connection.commit()
					invalidateCacheKey("resp:admin:users")
					return c.json({ success: true, machineId, pcbid })
				} catch (error) {
					await connection.rollback()
					if (isUniqueViolation(error)) {
						throw new HTTPException(409, { message: "That PCBID is already in use" })
					}
					throw error
				} finally {
					connection.release()
				}
			} catch (error) {
				throw rethrowWithMessage("Failed to update machine PCBID", error)
			}
		}
	)

export { AdminArcadeRoutes }
