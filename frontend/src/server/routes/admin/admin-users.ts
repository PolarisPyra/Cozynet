import { randomInt } from "node:crypto"
import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { UserRole } from "@/app/shared/types"
import { pcbidSchema, usernameSchema } from "@/app/shared/types/validation/auth"
import { type ExecutableConnection, type ExecutablePool, db } from "@/server/db"
import { invalidateUserAuthCache } from "@/server/middleware/jwtPayload"
import { validateJson, validateParams } from "@/server/middleware/validator"
import { cachedJsonResponse, invalidateCacheKey } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import type { Connection, ResultHeader, Row } from "@/server/db"

const ADMIN_USERS_CACHE_KEY = "admin:users"
const ADMIN_USERS_TTL_MS = 15 * 1000
const invalidateAdminUsersCache = () => invalidateCacheKey(`resp:${ADMIN_USERS_CACHE_KEY}`)

const positiveIntParam = z
	.string()
	.regex(/^[1-9]\d*$/, "Invalid ID")
	.transform(Number)
const nonNegativeIntParam = z
	.string()
	.regex(/^\d+$/, "Invalid version")
	.transform(Number)
const idParamSchema = z.object({ id: positiveIntParam })
const profileParamSchema = z.object({
	id: positiveIntParam,
	game: z.string().min(1),
	version: nonNegativeIntParam
})

const isUniqueViolation = (error: unknown): boolean =>
	typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505"

type ProfileTable = "chuni_profile_data" | "ongeki_profile_data" | "mai2_profile_detail"
const RESTRICTED_PROFILE_COLUMNS = new Set(["id", "user", "version"])
const profileColumnCache = new Map<ProfileTable, Promise<Set<string>>>()

const getAllowedProfileColumns = (tableName: ProfileTable): Promise<Set<string>> => {
	const hit = profileColumnCache.get(tableName)
	if (hit) return hit

	const value = db
		.execute<({ column_name: string } & Row)[]>(
			`SELECT column_name
			FROM information_schema.columns
			WHERE table_schema = current_schema()
			  AND table_name = ?`,
			[tableName]
		)
		.then(([rows]) => {
			const allowed = new Set<string>()
			for (const row of rows) {
				const col = String(row.column_name)
				if (!RESTRICTED_PROFILE_COLUMNS.has(col)) {
					allowed.add(col)
				}
			}
			return allowed
		})

	profileColumnCache.set(tableName, value)
	value.catch(() => {
		if (profileColumnCache.get(tableName) === value) profileColumnCache.delete(tableName)
	})
	return value
}

type UserRow = { id: number; username: string | null } & Row
type GameUsernameRow = { user: number; userName: string | null } & Row
type PruneArcadeRow = { id: number; name: string | null; serial: string | null } & Row
const assertAdmin = (userId: number | undefined, permissions: number | undefined) => {
	if (!userId || permissions !== UserRole.Admin) {
		throw new HTTPException(403)
	}
}

const getTargetUser = async (targetId: number) => {
	const [users] = await db.execute<UserRow[]>("SELECT id, username FROM aime_user WHERE id = ?", [targetId])
	const targetUser = users[0]
	if (!targetUser) {
		throw new HTTPException(404, { message: "User not found" })
	}
	return targetUser
}

const getUserColumnTables = async (executor: ExecutablePool | ExecutableConnection | Connection = db) => {
	const [tables] = await executor.execute<Row[]>(
		`SELECT c.table_name AS "TABLE_NAME"
		 FROM information_schema.columns c
		 JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
		 WHERE c.table_schema = current_schema()
		 AND t.table_type = 'BASE TABLE'
		 AND c.column_name = 'user'
		 AND c.table_name <> 'aime_user'`
	)
	return tables.map(table => String(table.TABLE_NAME))
}

const getPrunableUsers = async (currentUserId: number) => {
	const [users] = await db.execute<Row[]>(
		`SELECT id, username, email
		FROM aime_user
		WHERE id <> ?
		AND permissions <> ?
		AND NOT EXISTS (
			SELECT 1 FROM chuni_profile_data WHERE "user" = aime_user.id AND "userName" IS NOT NULL AND TRIM("userName") <> ''
		)
		AND NOT EXISTS (
			SELECT 1 FROM ongeki_profile_data WHERE "user" = aime_user.id AND "userName" IS NOT NULL AND TRIM("userName") <> ''
		)
		AND NOT EXISTS (
			SELECT 1 FROM mai2_profile_detail WHERE "user" = aime_user.id AND "userName" IS NOT NULL AND TRIM("userName") <> ''
		)
		ORDER BY id ASC`,
		[currentUserId, UserRole.Admin]
	)
	const tables = await getUserColumnTables()
	const plans = []

	for (const user of users) {
		const linkedData = []
		for (const table of tables) {
			const [rows] = await db.execute<Row[]>(`SELECT COUNT(*) AS count FROM "${table}" WHERE "user" = ?`, [
				user.id
			])
			const count = Number(rows[0]?.count ?? 0)
			if (count > 0) linkedData.push({ table, count })
		}
		const [arcades] = await db.execute<PruneArcadeRow[]>(
			`SELECT DISTINCT a.id, a.name, m.serial
			FROM arcade_owner ao
			INNER JOIN arcade a ON a.id = ao.arcade
			LEFT JOIN machine m ON m.arcade = a.id
			WHERE ao."user" = ?
			ORDER BY a.id ASC`,
			[user.id]
		)
		plans.push({
			id: user.id,
			username: user.username,
			email: user.email,
			linkedData,
			keychips: arcades
				.filter(arcade => arcade.serial)
				.map(arcade => ({ serial: arcade.serial, arcadeName: arcade.name }))
		})
	}

	return plans
}

const generateSegaKeychipSerial = async () => {
	for (let attempt = 0; attempt < 20; attempt++) {
		let uniqueNumbers = ""
		while (uniqueNumbers.length < 4) {
			const digit = randomInt(0, 10).toString()
			if (!uniqueNumbers.includes(digit)) uniqueNumbers += digit
		}
		const randomNumbers = randomInt(1000, 10000).toString()
		const keychipId = `A69E01A${uniqueNumbers}${randomNumbers}`

		const [existingMachine] = await db.execute<Row[]>("SELECT id FROM machine WHERE serial = ? LIMIT 1", [
			keychipId
		])
		if (existingMachine.length === 0) return keychipId
	}

	throw new HTTPException(409, { message: "Failed to generate a unique keychip serial" })
}

const AdminUserRoutes = new Hono()
	.get("/", async c => {
		try {
			const { userId, permissions } = c.payload

			assertAdmin(userId, permissions)

			return await cachedJsonResponse(
				c,
				ADMIN_USERS_CACHE_KEY,
				ADMIN_USERS_TTL_MS,
				async () => {
					const [[users], [chunithmNames], [ongekiNames], [maimaiNames], [cards], [arcades]] = await Promise.all([
						db.execute<Row[]>(
							`SELECT u.id, u.username, u.email, u.permissions, u.created_date, u.last_login_date, u.suspend_expire_time,
								(
									(u.suspend_expire_time IS NOT NULL AND u.suspend_expire_time > NOW())
									OR EXISTS (SELECT 1 FROM aime_card ac WHERE ac."user" = u.id AND ac.is_banned = true)
									OR EXISTS (SELECT 1 FROM eamuse_card ec WHERE ec."user" = u.id AND ec.is_banned = true)
								) AS is_banned
							FROM aime_user u
							ORDER BY u.id ASC`
						),
						db.execute<GameUsernameRow[]>(
							`SELECT DISTINCT ON ("user") "user", "userName"
							FROM chuni_profile_data
							WHERE "userName" IS NOT NULL AND TRIM("userName") <> ''
							ORDER BY "user", version DESC`
						),
						db.execute<GameUsernameRow[]>(
							`SELECT DISTINCT ON ("user") "user", "userName"
							FROM ongeki_profile_data
							WHERE "userName" IS NOT NULL AND TRIM("userName") <> ''
							ORDER BY "user", version DESC`
						),
						db.execute<GameUsernameRow[]>(
							`SELECT DISTINCT ON ("user") "user", "userName"
							FROM mai2_profile_detail
							WHERE "userName" IS NOT NULL AND TRIM("userName") <> ''
							ORDER BY "user", version DESC`
						),
						db.execute<Row[]>(
							`SELECT id, "user", access_code, created_date, is_locked, is_banned FROM aime_card`
						),
						db.execute<Row[]>(
							`SELECT ao."user", a.id, a.name, a.nickname, m.id AS "machineId", m.serial, m.pcbid
							FROM arcade_owner ao
							JOIN arcade a ON ao.arcade = a.id
							LEFT JOIN machine m ON m.arcade = a.id
							ORDER BY a.id ASC, m.id ASC`
						)
					])

					const gameUsernames = new Map<
						number,
						{ chunithm: string | null; ongeki: string | null; maimaidx: string | null }
					>()
					for (const row of chunithmNames) {
						gameUsernames.set(row.user, { chunithm: row.userName, ongeki: null, maimaidx: null })
					}
					for (const row of ongekiNames) {
						const names = gameUsernames.get(row.user) ?? { chunithm: null, ongeki: null, maimaidx: null }
						names.ongeki = row.userName
						gameUsernames.set(row.user, names)
					}
					for (const row of maimaiNames) {
						const names = gameUsernames.get(row.user) ?? { chunithm: null, ongeki: null, maimaidx: null }
						names.maimaidx = row.userName
						gameUsernames.set(row.user, names)
					}

					const cardsByUser = new Map<number, Row[]>()
					for (const card of cards) {
						const uid = card.user as number
						const list = cardsByUser.get(uid)
						if (list) list.push(card)
						else cardsByUser.set(uid, [card])
					}

					const arcadesByUser = new Map<number, Row[]>()
					for (const arcade of arcades) {
						const uid = arcade.user as number
						const list = arcadesByUser.get(uid)
						if (list) list.push(arcade)
						else arcadesByUser.set(uid, [arcade])
					}

					const usersWithDetails = users.map(user => {
						const uid = user.id as number
						const { is_banned, ...userFields } = user
						return {
							...userFields,
							isBanned: Boolean(is_banned),
							cards: cardsByUser.get(uid) ?? [],
							arcades: arcadesByUser.get(uid) ?? [],
							gameUsernames: gameUsernames.get(uid) ?? { chunithm: null, ongeki: null, maimaidx: null }
						}
					})

					return { users: usersWithDetails }
				},
				"private, no-cache"
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch users", error)
		}
	})
	.get("/prune-inactive/preview", async c => {
		try {
			const { userId, permissions } = c.payload
			assertAdmin(userId, permissions)
			const users = await getPrunableUsers(userId as number)
			return c.json({ users, total: users.length })
		} catch (error) {
			throw rethrowWithMessage("Failed to preview inactive user pruning", error)
		}
	})
	.post(
		"/prune-inactive",
		validateJson(z.object({ userIds: z.array(z.number().int().positive()).min(1) })),
		async c => {
			try {
				const { userId: currentUserId, permissions } = c.payload
				assertAdmin(currentUserId, permissions)
				const { userIds } = c.req.valid("json")
				const uniqueUserIds = [...new Set(userIds)]
				const plans = await getPrunableUsers(currentUserId as number)
				const eligibleIds = new Set(plans.map(user => user.id))
				if (uniqueUserIds.some(id => !eligibleIds.has(id))) {
					throw new HTTPException(409, {
						message: "The inactive-user list changed. Refresh the preview and try again."
					})
				}

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const tables = await getUserColumnTables(connection)
					const deletedKeychips: { serial: string; arcadeName: string | null }[] = []

					for (const targetId of uniqueUserIds) {
						const [ownedArcades] = await connection.execute<PruneArcadeRow[]>(
							`SELECT DISTINCT a.id, a.name, m.serial
							FROM arcade_owner ao
							INNER JOIN arcade a ON a.id = ao.arcade
							LEFT JOIN machine m ON m.arcade = a.id
							WHERE ao."user" = ?`,
							[targetId]
						)
						for (const arcade of ownedArcades) {
							if (arcade.serial) deletedKeychips.push({ serial: arcade.serial, arcadeName: arcade.name })
						}

						for (const table of tables) {
							await connection.execute(`DELETE FROM "${table}" WHERE "user" = ?`, [targetId])
						}

						for (const arcade of ownedArcades) {
							const [remainingOwners] = await connection.execute<Row[]>(
								"SELECT COUNT(*) AS count FROM arcade_owner WHERE arcade = ?",
								[arcade.id]
							)
							if (Number(remainingOwners[0]?.count ?? 0) === 0) {
								await connection.execute("DELETE FROM machine WHERE arcade = ?", [arcade.id])
								await connection.execute("DELETE FROM arcade WHERE id = ?", [arcade.id])
							}
						}
						await connection.execute("DELETE FROM aime_user WHERE id = ?", [targetId])
					}

					await connection.commit()
					for (const targetId of uniqueUserIds) invalidateUserAuthCache(targetId)
					invalidateAdminUsersCache()
					return c.json({ success: true, deletedUserIds: uniqueUserIds, deletedKeychips })
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}
			} catch (error) {
				throw rethrowWithMessage("Failed to prune inactive users", error)
			}
		}
	)
	.post("/:id/keychip/generate", validateParams(idParamSchema), async c => {
		try {
			const { userId: currentUserId, permissions: currentUserPermissions } = c.payload
			const { id: targetId } = c.req.valid("param")

			assertAdmin(currentUserId, currentUserPermissions)

			const targetUser = await getTargetUser(targetId)
			const keychipId = await generateSegaKeychipSerial()
			const displayName = targetUser.username || `User ${targetId}`
			const arcadeName = `${displayName}'s SEGA arcade`
			const arcadeNickname = `${displayName}'s SEGA arcade`

			const connection = await db.getConnection()
			try {
				await connection.beginTransaction()

				const [arcadeResult] = await connection.execute<ResultHeader>(
					"INSERT INTO arcade (name, nickname) VALUES (?, ?) RETURNING id",
					[arcadeName, arcadeNickname]
				)
				const arcadeId = arcadeResult.insertId

				await connection.execute<ResultHeader>(
					`INSERT INTO arcade_owner ("user", arcade, permissions) VALUES (?, ?, ?)`,
					[targetId, arcadeId, 1]
				)

				await connection.execute<ResultHeader>("INSERT INTO machine (arcade, serial, game) VALUES (?, ?, ?)", [
					arcadeId,
					keychipId,
					null
				])

				await connection.commit()
				invalidateAdminUsersCache()

				return c.json({
					success: true,
					keychipId,
					arcadeId,
					arcadeName,
					arcadeNickname,
					userId: targetId,
					username: targetUser.username
				})
			} catch (error) {
				await connection.rollback()
				throw error
			} finally {
				connection.release()
			}
		} catch (error) {
			throw rethrowWithMessage("Failed to generate keychip for user", error)
		}
	})
	.post(
		"/pcbid/generate",
		validateJson(
			z.object({
				userId: z.number().int().positive(),
				pcbid: pcbidSchema
			})
		),
		async c => {
			try {
				const { userId: currentUserId, permissions: currentUserPermissions } = c.payload
				assertAdmin(currentUserId, currentUserPermissions)
				const { userId: targetId, pcbid } = c.req.valid("json")

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const [userMachines] = await connection.execute<Row[]>(
						`SELECT m.id
						FROM machine m
						INNER JOIN arcade_owner ao ON ao.arcade = m.arcade
						WHERE ao."user" = ?
						ORDER BY m.id ASC
						LIMIT 1
						FOR UPDATE`,
						[targetId]
					)
					const machineId = userMachines[0]?.id
					if (!machineId) {
						throw new HTTPException(404, { message: "Selected user has no machine to update" })
					}

					const [existingMachines] = await connection.execute<Row[]>(
						"SELECT id FROM machine WHERE pcbid = ? AND id <> ? LIMIT 1 FOR UPDATE",
						[pcbid, machineId]
					)
					if (existingMachines.length > 0) {
						throw new HTTPException(409, { message: "That PCBID is already in use" })
					}

					await connection.execute<ResultHeader>("UPDATE machine SET pcbid = ? WHERE id = ?", [pcbid, machineId])

					await connection.commit()
					invalidateAdminUsersCache()
					return c.json({ success: true, machineId, pcbid, userId: targetId })
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}
			} catch (error) {
				throw rethrowWithMessage("Failed to generate PCBID", error)
			}
		}
	)
	.put(
		"/:id",
		validateParams(idParamSchema),
		validateJson(
			z.object({
				username: usernameSchema,
				email: z.string().email().max(255).optional().or(z.literal("")),
				permissions: z.number().int().pipe(z.nativeEnum(UserRole))
			})
		),
		async c => {
			try {
				const { userId: currentUserId, permissions: currentUserPermissions } = c.payload
				const { id: targetId } = c.req.valid("param")

				assertAdmin(currentUserId, currentUserPermissions)

				const body = c.req.valid("json")
				const { username, email, permissions } = body

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()

					const [existingTarget] = await connection.execute<Row[]>(
						"SELECT id FROM aime_user WHERE id = ? FOR UPDATE",
						[targetId]
					)
					if (!existingTarget[0]) {
						throw new HTTPException(404, { message: "User not found" })
					}

					const [duplicateUsers] = await connection.execute<Row[]>(
						"SELECT id FROM aime_user WHERE LOWER(username) = LOWER(?) AND id <> ? LIMIT 1",
						[username, targetId]
					)
					if (duplicateUsers.length > 0) {
						throw new HTTPException(409, { message: "Username already exists" })
					}

					if (email) {
						await connection.execute<ResultHeader>(
							"UPDATE aime_user SET username = ?, email = ?, permissions = ? WHERE id = ?",
							[username, email, permissions, targetId]
						)
					} else {
						await connection.execute<ResultHeader>(
							"UPDATE aime_user SET username = ?, permissions = ? WHERE id = ?",
							[username, permissions, targetId]
						)
					}

					await connection.commit()
				} catch (error) {
					await connection.rollback()
					if (isUniqueViolation(error)) {
						throw new HTTPException(409, { message: "Username or email already exists" })
					}
					throw error
				} finally {
					connection.release()
				}

				invalidateUserAuthCache(targetId)
				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to update user", error)
			}
		}
	)
	.delete("/:id", validateParams(idParamSchema), async c => {
		try {
			const { userId: currentUserId, permissions: currentUserPermissions } = c.payload
			const { id: targetId } = c.req.valid("param")

			assertAdmin(currentUserId, currentUserPermissions)

			// Cannot delete oneself
			if (currentUserId === targetId) {
				throw new HTTPException(400, { message: "Cannot delete your own account" })
			}

			// Get all tables dynamically
			const [tables] = await db.execute<Row[]>(
				`SELECT c.table_name AS "TABLE_NAME"
				 FROM information_schema.columns c
				 JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
				 WHERE c.table_schema = current_schema()
				 AND t.table_type = 'BASE TABLE'
				 AND c.column_name = 'user'`
			)

			// Execute deletes
			const connection = await db.getConnection()
			try {
				await connection.beginTransaction()

				// Delete from all linked tables
				for (const table of tables) {
					const tableName = table.TABLE_NAME
					await connection.execute(`DELETE FROM "${tableName}" WHERE "user" = ?`, [targetId])
				}

				// Finally delete the user
				await connection.execute("DELETE FROM aime_user WHERE id = ?", [targetId])

				await connection.commit()
				invalidateUserAuthCache(targetId)
				invalidateAdminUsersCache()
			} catch (error) {
				await connection.rollback()
				throw error
			} finally {
				connection.release()
			}

			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to delete user", error)
		}
	})
	.get("/:id/profiles", validateParams(idParamSchema), async c => {
		try {
			const { userId: currentUserId, permissions: currentUserPermissions } = c.payload
			const { id: targetId } = c.req.valid("param")

			assertAdmin(currentUserId, currentUserPermissions)

			const [[chunithmProfiles], [ongekiProfiles], [maimaiProfiles]] = await Promise.all([
				db.execute<Row[]>(`SELECT * FROM chuni_profile_data WHERE "user" = ?`, [targetId]),
				db.execute<Row[]>(`SELECT * FROM ongeki_profile_data WHERE "user" = ?`, [targetId]),
				db.execute<Row[]>(`SELECT * FROM mai2_profile_detail WHERE "user" = ?`, [targetId])
			])

			return c.json({
				chunithm: chunithmProfiles,
				ongeki: ongekiProfiles,
				maimaidx: maimaiProfiles
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch user profiles", error)
		}
	})
	.put(
		"/:id/profiles/:game/:version",
		validateParams(profileParamSchema),
		validateJson(
			z.record(
				z.string().regex(/^[A-Za-z0-9_]+$/),
				z.union([z.string(), z.number().finite(), z.boolean(), z.null()])
			)
		),
		async c => {
			try {
				const { userId: currentUserId, permissions: currentUserPermissions } = c.payload
				const { id: targetId, game, version } = c.req.valid("param")

				assertAdmin(currentUserId, currentUserPermissions)

				const body = c.req.valid("json")

				let tableName: ProfileTable
				if (game === "chunithm" || game === "chunithmnew") tableName = "chuni_profile_data"
				else if (game === "ongeki") tableName = "ongeki_profile_data"
				else if (game === "maimai" || game === "maimaidx") tableName = "mai2_profile_detail"
				else throw new HTTPException(400, { message: "Invalid game" })

				const allowedColumns = await getAllowedProfileColumns(tableName)
				const entries: [string, string | number | boolean | null][] = []
				for (const [key, val] of Object.entries(body)) {
					if (RESTRICTED_PROFILE_COLUMNS.has(key)) continue
					if (!allowedColumns.has(key)) {
						throw new HTTPException(400, { message: `Invalid profile field: ${key}` })
					}
					entries.push([key, val])
				}

				if (entries.length === 0) return c.json({ success: true })

				const setFields = entries.map(([key]) => `"${key}" = ?`).join(", ")
				const values = entries.map(([, val]) => val)

				await db.execute<ResultHeader>(`UPDATE "${tableName}" SET ${setFields} WHERE "user" = ? AND version = ?`, [
					...values,
					targetId,
					version
				])

				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to update user profile", error)
			}
		}
	)
	.post("/:id/ban", validateParams(idParamSchema), validateJson(z.object({ banned: z.boolean() })), async c => {
		try {
			const { userId: currentUserId, permissions: currentUserPermissions } = c.payload
			const { id: targetId } = c.req.valid("param")
			const { banned } = c.req.valid("json")

			assertAdmin(currentUserId, currentUserPermissions)

			const connection = await db.getConnection()
			try {
				await connection.beginTransaction()

				const [users] = await connection.execute<Row[]>("SELECT id FROM aime_user WHERE id = ? FOR UPDATE", [
					targetId
				])
				if (!users[0]) {
					throw new HTTPException(404, { message: "User not found" })
				}

				await connection.execute<ResultHeader>("UPDATE aime_user SET suspend_expire_time = ? WHERE id = ?", [
					banned ? "9999-12-31 23:59:59" : null,
					targetId
				])
				await connection.execute<ResultHeader>(`UPDATE aime_card SET is_banned = ? WHERE "user" = ?`, [
					banned,
					targetId
				])
				await connection.execute<ResultHeader>(`UPDATE eamuse_card SET is_banned = ? WHERE "user" = ?`, [
					banned,
					targetId
				])

				await connection.commit()
			} catch (error) {
				await connection.rollback()
				throw error
			} finally {
				connection.release()
			}

			invalidateUserAuthCache(targetId)
			invalidateAdminUsersCache()
			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update ban status", error)
		}
	})
	.post("/:id/lock", validateParams(idParamSchema), validateJson(z.object({ locked: z.boolean() })), async c => {
		try {
			const { userId: currentUserId, permissions: currentUserPermissions } = c.payload
			const { id: targetId } = c.req.valid("param")
			const { locked } = c.req.valid("json")

			assertAdmin(currentUserId, currentUserPermissions)

			await getTargetUser(targetId)
			await db.execute(`UPDATE aime_card SET is_locked = ? WHERE "user" = ?`, [locked, targetId])
			invalidateAdminUsersCache()
			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update lock status", error)
		}
	})

export { AdminUserRoutes }
