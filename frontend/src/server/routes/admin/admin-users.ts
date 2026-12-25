import { randomInt } from "node:crypto"
import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { pcbidSchema, usernameSchema } from "@/app/shared/types/validation/auth"
import { PERMISSION_GAME_KEYS } from "@/app/shared/utils/permissions"
import { DIANA_CAPABILITIES, type DianaCapability } from "@/app/shared/utils/rbac"
import { db } from "@/server/db"
import type { ResultHeader, Row } from "@/server/db"
import { invalidateUserAuthCache } from "@/server/middleware/jwtPayload"
import { requireCapability } from "@/server/middleware/requireCapability"
import { validateJson, validateParams } from "@/server/middleware/validator"
import { getRequestIp, recordAudit } from "@/server/utils/audit"
import { cachedJsonResponse, invalidateCacheKey } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import { invalidateVersionPermissions } from "@/server/utils/permissions"
import {
	canActorManageTarget,
	countActiveOwners,
	invalidateUserRbacCache,
	loadUserRbacState,
	syncLegacyUserPermissions
} from "@/server/utils/rbac"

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
const roleIdParamSchema = z.object({
	id: positiveIntParam,
	roleId: positiveIntParam
})
const capabilityParamSchema = z.object({
	id: positiveIntParam,
	capability: z.enum(DIANA_CAPABILITIES)
})
const versionPermParamSchema = z.object({
	id: positiveIntParam,
	permId: positiveIntParam
})
const profileParamSchema = z.object({
	id: positiveIntParam,
	game: z.enum(["chunithm", "chunithmnew", "ongeki", "maimai", "maimaidx"]),
	version: nonNegativeIntParam
})

const upsertVersionPermSchema = z
	.object({
		game: z.enum(PERMISSION_GAME_KEYS),
		version: z.number().int().min(-1).max(999),
		maxRomVersion: z.number().int().min(1).max(99999).nullable().optional(),
		webAccess: z.boolean().default(true),
		gameAccess: z.boolean().default(true),
		expiresAt: z.string().trim().nullable().optional(),
		note: z.string().trim().max(255).nullable().optional()
	})
	.strict()
	.refine(v => v.webAccess || v.gameAccess, {
		message: "Enable at least one of Web Access or Cabinet Access"
	})

const updateVersionPermSchema = z
	.object({
		maxRomVersion: z.number().int().min(1).max(99999).nullable().optional(),
		webAccess: z.boolean().optional(),
		gameAccess: z.boolean().optional(),
		expiresAt: z.string().trim().nullable().optional(),
		note: z.string().trim().max(255).nullable().optional()
	})
	.strict()

const assignRoleSchema = z
	.object({
		roleSlug: z.string().trim().min(1).max(32),
		expiresAt: z.string().trim().nullable().optional(),
		note: z.string().trim().max(255).nullable().optional()
	})
	.strict()

const upsertCapabilityOverrideSchema = z
	.object({
		capability: z.enum(DIANA_CAPABILITIES),
		effect: z.enum(["allow", "deny"]),
		expiresAt: z.string().trim().nullable().optional(),
		note: z.string().trim().max(255).nullable().optional()
	})
	.strict()

const nullableInt = z.number().int().nullable().optional()
const nullableString = (max: number) => z.string().max(max).nullable().optional()

const chuniProfileUpdateSchema = z
	.object({
		userName: nullableString(25),
		level: nullableInt,
		reincarnationNum: nullableInt,
		exp: nullableInt,
		point: nullableInt,
		totalPoint: nullableInt,
		playCount: nullableInt,
		playerRating: nullableInt,
		highestRating: nullableInt,
		characterId: nullableInt,
		nameplateId: nullableInt,
		frameId: nullableInt,
		trophyId: nullableInt,
		trophyIdSub1: nullableInt,
		trophyIdSub2: nullableInt,
		stageId: z.number().int().optional(),
		mapIconId: nullableInt,
		voiceId: nullableInt,
		medal: nullableInt,
		friendCount: nullableInt,
		teamId: nullableInt,
		eliteRankPoint: nullableInt,
		overPowerRate: nullableInt
	})
	.strip()

const ongekiProfileUpdateSchema = z
	.object({
		userName: nullableString(8),
		level: nullableInt,
		reincarnationNum: nullableInt,
		exp: nullableInt,
		point: nullableInt,
		totalPoint: nullableInt,
		playCount: nullableInt,
		jewelCount: nullableInt,
		totalJewelCount: nullableInt,
		medalCount: nullableInt,
		playerRating: nullableInt,
		highestRating: nullableInt,
		newPlayerRating: nullableInt,
		newHighestRating: nullableInt,
		battlePoint: nullableInt,
		bestBattlePoint: nullableInt,
		overDamageBattlePoint: nullableInt,
		nameplateId: nullableInt,
		trophyId: nullableInt,
		cardId: nullableInt,
		characterId: nullableInt,
		characterVoiceNo: nullableInt,
		banStatus: nullableInt,
		shizukuCount: nullableInt
	})
	.strip()

const mai2ProfileUpdateSchema = z
	.object({
		userName: nullableString(25),
		iconId: nullableInt,
		plateId: nullableInt,
		titleId: nullableInt,
		partnerId: nullableInt,
		frameId: nullableInt,
		selectMapId: nullableInt,
		totalAwake: nullableInt,
		gradeRating: nullableInt,
		musicRating: nullableInt,
		playerRating: nullableInt,
		highestRating: nullableInt,
		gradeRank: nullableInt,
		classRank: nullableInt,
		courseRank: nullableInt,
		playCount: nullableInt,
		currentPlayCount: nullableInt,
		renameCredit: nullableInt,
		mapStock: nullableInt,
		point: nullableInt,
		totalPoint: nullableInt
	})
	.strip()

const parseOptionalTimestamp = (raw: string | null | undefined): string | null => {
	if (raw === undefined || raw === null || raw === "") return null
	const parsed = new Date(raw)
	if (Number.isNaN(parsed.getTime())) {
		throw new HTTPException(400, { message: "Invalid expiration timestamp" })
	}
	return parsed.toISOString()
}

const isUniqueViolation = (error: unknown): boolean =>
	typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505"

type UserRow = { id: number; username: string | null } & Row
type GameUsernameRow = { user: number; userName: string | null } & Row
type PruneArcadeRow = { id: number; name: string | null; serial: string | null } & Row

const getTargetUser = async (targetId: number) => {
	const [users] = await db.execute<UserRow[]>("SELECT id, username FROM aime_user WHERE id = ?", [targetId])
	const targetUser = users[0]
	if (!targetUser) {
		throw new HTTPException(404, { message: "User not found" })
	}
	return targetUser
}

const getPrunableUsers = async (currentUserId: number) => {
	const [users] = await db.execute<({ id: number; username: string | null; email: string | null } & Row)[]>(
		`SELECT u.id, u.username, u.email
		FROM aime_user u
		WHERE u.id <> ?
		  AND NOT EXISTS (
			SELECT 1
			FROM diana_user_roles ur
			INNER JOIN diana_roles r ON r.id = ur.role_id
			WHERE ur."user" = u.id
			  AND r.rank > 0
			  AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM chuni_profile_data WHERE "user" = u.id AND "userName" IS NOT NULL AND TRIM("userName") <> ''
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM ongeki_profile_data WHERE "user" = u.id AND "userName" IS NOT NULL AND TRIM("userName") <> ''
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM mai2_profile_detail WHERE "user" = u.id AND "userName" IS NOT NULL AND TRIM("userName") <> ''
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM idac_profile WHERE "user" = u.id
		  )
		  AND NOT EXISTS (
			SELECT 1 FROM popn_profile WHERE "user" = u.id
		  )
		ORDER BY u.id ASC`,
		[currentUserId]
	)

	const plans = []
	for (const user of users) {
		const [counts] = await db.execute<({ table_name: string; count: number } & Row)[]>(
			`SELECT table_name, count FROM (
				SELECT 'aime_card' AS table_name, COUNT(*)::int AS count FROM aime_card WHERE "user" = ?
				UNION ALL
				SELECT 'eamuse_card' AS table_name, COUNT(*)::int AS count FROM eamuse_card WHERE "user" = ?
				UNION ALL
				SELECT 'arcade_owner' AS table_name, COUNT(*)::int AS count FROM arcade_owner WHERE "user" = ?
				UNION ALL
				SELECT 'diana_version_permissions' AS table_name, COUNT(*)::int AS count FROM diana_version_permissions WHERE "user" = ?
			) counts
			WHERE count > 0`,
			[user.id, user.id, user.id, user.id]
		)
		const linkedData = counts.map(row => ({
			table: String(row.table_name),
			count: Number(row.count)
		}))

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
	.get("/", requireCapability("users.read"), async c => {
		try {
			return await cachedJsonResponse(
				c,
				ADMIN_USERS_CACHE_KEY,
				ADMIN_USERS_TTL_MS,
				async () => {
					const [
						[users],
						[chunithmNames],
						[ongekiNames],
						[maimaiNames],
						[cards],
						[arcades],
						[permCounts],
						[userRoles]
					] = await Promise.all([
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
						),
						db.execute<({ user: number; count: number } & Row)[]>(
							`SELECT "user", COUNT(*)::int AS count
							FROM diana_version_permissions
							WHERE expires_at IS NULL OR expires_at > NOW()
							GROUP BY "user"`
						),
						db.execute<({ user: number; slug: string; rank: number } & Row)[]>(
							`SELECT ur."user", r.slug, r.rank
							FROM diana_user_roles ur
							INNER JOIN diana_roles r ON r.id = ur.role_id
							WHERE ur.expires_at IS NULL OR ur.expires_at > NOW()
							ORDER BY r.rank DESC, r.slug ASC`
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

					const permCountByUser = new Map<number, number>()
					for (const row of permCounts) {
						permCountByUser.set(Number(row.user), Number(row.count))
					}

					const rolesByUser = new Map<number, { slugs: string[]; maxRank: number }>()
					for (const row of userRoles) {
						const uid = Number(row.user)
						const existing = rolesByUser.get(uid) ?? { slugs: [], maxRank: 0 }
						existing.slugs.push(String(row.slug))
						existing.maxRank = Math.max(existing.maxRank, Number(row.rank) || 0)
						rolesByUser.set(uid, existing)
					}

					const usersWithDetails = users.map(user => {
						const uid = user.id as number
						const { is_banned, ...userFields } = user
						const roleInfo = rolesByUser.get(uid)
						return {
							...userFields,
							isBanned: Boolean(is_banned),
							roles: roleInfo && roleInfo.slugs.length > 0 ? roleInfo.slugs : ["member"],
							maxRank: roleInfo?.maxRank ?? 0,
							cards: cardsByUser.get(uid) ?? [],
							arcades: arcadesByUser.get(uid) ?? [],
							gameUsernames: gameUsernames.get(uid) ?? { chunithm: null, ongeki: null, maimaidx: null },
							versionPermissionCount: permCountByUser.get(uid) ?? 0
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
	.get("/roles", requireCapability("users.read"), async c => {
		try {
			const [[roleRows], [capRows]] = await Promise.all([
				db.execute<
					({
						id: number
						slug: string
						name: string
						description: string
						rank: number
						is_system: boolean
					} & Row)[]
				>(
					`SELECT id, slug, name, description, rank, is_system
					FROM diana_roles
					ORDER BY rank DESC, slug ASC`
				),
				db.execute<({ role_id: number; capability: string } & Row)[]>(
					`SELECT role_id, capability
					FROM diana_role_capabilities
					ORDER BY capability ASC`
				)
			])

			const capsByRole = new Map<number, string[]>()
			for (const row of capRows) {
				const roleId = Number(row.role_id)
				const list = capsByRole.get(roleId)
				if (list) list.push(String(row.capability))
				else capsByRole.set(roleId, [String(row.capability)])
			}

			return c.json({
				roles: roleRows.map(row => ({
					id: Number(row.id),
					slug: String(row.slug),
					name: String(row.name),
					description: String(row.description),
					rank: Number(row.rank),
					isSystem: Boolean(row.is_system),
					capabilities: capsByRole.get(Number(row.id)) ?? []
				}))
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch roles", error)
		}
	})
	.get("/prune-inactive/preview", requireCapability("users.delete"), async c => {
		try {
			const users = await getPrunableUsers(c.auth.userId)
			return c.json({ users, total: users.length })
		} catch (error) {
			throw rethrowWithMessage("Failed to preview inactive user pruning", error)
		}
	})
	.post(
		"/prune-inactive",
		requireCapability("users.delete"),
		validateJson(z.object({ userIds: z.array(z.number().int().positive()).min(1) }).strict()),
		async c => {
			try {
				const currentUserId = c.auth.userId
				const { userIds } = c.req.valid("json")
				const uniqueUserIds = [...new Set(userIds)]
				const plans = await getPrunableUsers(currentUserId)
				const eligibleIds = new Set(plans.map(user => user.id))
				if (uniqueUserIds.some(id => !eligibleIds.has(id))) {
					throw new HTTPException(409, {
						message: "The inactive-user list changed. Refresh the preview and try again."
					})
				}

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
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

						await connection.execute(`DELETE FROM arcade_owner WHERE "user" = ?`, [targetId])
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

					await recordAudit(connection, {
						actorUserId: currentUserId,
						action: "user.prune_inactive",
						resourceType: "user",
						resourceId: String(uniqueUserIds.length),
						detail: `deletedIds=${uniqueUserIds.slice(0, 30).join(",")}`,
						ipAddress: getRequestIp(c)
					})

					await connection.commit()
					for (const targetId of uniqueUserIds) {
						invalidateUserAuthCache(targetId)
						invalidateUserRbacCache(targetId)
					}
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
	.post("/:id/keychip/generate", requireCapability("arcades.manage"), validateParams(idParamSchema), async c => {
		try {
			const currentUserId = c.auth.userId
			const { id: targetId } = c.req.valid("param")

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

				await recordAudit(connection, {
					actorUserId: currentUserId,
					targetUserId: targetId,
					action: "arcade.keychip_generate",
					resourceType: "arcade",
					resourceId: arcadeId,
					detail: `serial=${keychipId}`,
					ipAddress: getRequestIp(c)
				})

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
		requireCapability("arcades.manage"),
		validateJson(
			z
				.object({
					userId: z.number().int().positive(),
					pcbid: pcbidSchema
				})
				.strict()
		),
		async c => {
			try {
				const currentUserId = c.auth.userId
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

					await recordAudit(connection, {
						actorUserId: currentUserId,
						targetUserId: targetId,
						action: "machine.pcbid_generate",
						resourceType: "machine",
						resourceId: Number(machineId),
						detail: `pcbid=${pcbid}`,
						ipAddress: getRequestIp(c)
					})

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
		requireCapability("users.edit"),
		validateParams(idParamSchema),
		validateJson(
			z
				.object({
					username: usernameSchema,
					email: z.string().email().max(255).optional().or(z.literal(""))
				})
				.strict()
		),
		async c => {
			try {
				const currentUserId = c.auth.userId
				const { id: targetId } = c.req.valid("param")
				const { username, email } = c.req.valid("json")

				const targetRbac = await loadUserRbacState(targetId)
				if (currentUserId !== targetId && !canActorManageTarget(c.auth, targetId, targetRbac.maxRank)) {
					throw new HTTPException(403, { message: "Cannot edit a user with equal or higher role rank" })
				}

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
						await connection.execute<ResultHeader>("UPDATE aime_user SET username = ?, email = ? WHERE id = ?", [
							username,
							email,
							targetId
						])
					} else {
						await connection.execute<ResultHeader>("UPDATE aime_user SET username = ? WHERE id = ?", [
							username,
							targetId
						])
					}

					await recordAudit(connection, {
						actorUserId: currentUserId,
						targetUserId: targetId,
						action: "user.update",
						resourceType: "user",
						resourceId: targetId,
						detail: `username=${username}${email ? ", emailUpdated=true" : ""}`,
						ipAddress: getRequestIp(c)
					})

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
	.delete("/:id", requireCapability("users.delete"), validateParams(idParamSchema), async c => {
		try {
			const currentUserId = c.auth.userId
			const { id: targetId } = c.req.valid("param")

			if (currentUserId === targetId) {
				throw new HTTPException(400, { message: "Cannot delete your own account" })
			}

			const targetRbac = await loadUserRbacState(targetId)
			if (!canActorManageTarget(c.auth, targetId, targetRbac.maxRank)) {
				throw new HTTPException(403, { message: "Cannot delete a user with equal or higher role rank" })
			}

			const connection = await db.getConnection()
			try {
				await connection.beginTransaction()

				const [existing] = await connection.execute<UserRow[]>(
					"SELECT id, username FROM aime_user WHERE id = ? FOR UPDATE",
					[targetId]
				)
				if (!existing[0]) {
					throw new HTTPException(404, { message: "User not found" })
				}

				if (targetRbac.roles.includes("owner")) {
					const owners = await countActiveOwners(connection)
					if (owners <= 1) {
						throw new HTTPException(409, { message: "Cannot delete the last active owner account" })
					}
				}

				const [ownedArcades] = await connection.execute<({ id: number } & Row)[]>(
					`SELECT DISTINCT arcade AS id FROM arcade_owner WHERE "user" = ?`,
					[targetId]
				)
				await connection.execute(`DELETE FROM arcade_owner WHERE "user" = ?`, [targetId])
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

				await recordAudit(connection, {
					actorUserId: currentUserId,
					targetUserId: null,
					action: "user.delete",
					resourceType: "user",
					resourceId: targetId,
					detail: `username=${existing[0].username ?? ""}`,
					ipAddress: getRequestIp(c)
				})

				await connection.execute("DELETE FROM aime_user WHERE id = ?", [targetId])

				await connection.commit()
				invalidateUserAuthCache(targetId)
				invalidateUserRbacCache(targetId)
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
	.get("/:id/profiles", requireCapability("users.read"), validateParams(idParamSchema), async c => {
		try {
			const { id: targetId } = c.req.valid("param")

			const [[chunithmProfiles], [ongekiProfiles], [maimaiProfiles]] = await Promise.all([
				db.execute<Row[]>(
					`SELECT version, "userName", level, "reincarnationNum", exp, point, "totalPoint", "playCount",
						"playerRating", "highestRating", "characterId", "nameplateId", "frameId",
						"trophyId", "trophyIdSub1", "trophyIdSub2", "stageId", "mapIconId", "voiceId",
						medal, "friendCount", "teamId", "eliteRankPoint", "overPowerRate"
					FROM chuni_profile_data
					WHERE "user" = ?
					ORDER BY version DESC`,
					[targetId]
				),
				db.execute<Row[]>(
					`SELECT version, "userName", level, "reincarnationNum", exp, point, "totalPoint", "playCount",
						"jewelCount", "totalJewelCount", "medalCount", "playerRating", "highestRating",
						"newPlayerRating", "newHighestRating", "battlePoint", "bestBattlePoint",
						"overDamageBattlePoint", "nameplateId", "trophyId", "cardId", "characterId",
						"characterVoiceNo", "banStatus", "shizukuCount"
					FROM ongeki_profile_data
					WHERE "user" = ?
					ORDER BY version DESC`,
					[targetId]
				),
				db.execute<Row[]>(
					`SELECT version, "userName", "iconId", "plateId", "titleId", "partnerId", "frameId",
						"selectMapId", "totalAwake", "gradeRating", "musicRating", "playerRating",
						"highestRating", "gradeRank", "classRank", "courseRank", "playCount",
						"currentPlayCount", "renameCredit", "mapStock", point, "totalPoint"
					FROM mai2_profile_detail
					WHERE "user" = ?
					ORDER BY version DESC`,
					[targetId]
				)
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
		requireCapability("profiles.edit"),
		validateParams(profileParamSchema),
		validateJson(z.record(z.string(), z.unknown())),
		async c => {
			try {
				const currentUserId = c.auth.userId
				const { id: targetId, game, version } = c.req.valid("param")
				const rawBody = c.req.valid("json")

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()

					if (game === "chunithm" || game === "chunithmnew") {
						const parsed = chuniProfileUpdateSchema.safeParse(rawBody)
						if (!parsed.success) {
							throw new HTTPException(400, { message: "Invalid Chunithm profile fields" })
						}
						const patch = parsed.data
						const [rows] = await connection.execute<Row[]>(
							`SELECT "userName", level, "reincarnationNum", exp, point, "totalPoint", "playCount",
								"playerRating", "highestRating", "characterId", "nameplateId", "frameId",
								"trophyId", "trophyIdSub1", "trophyIdSub2", "stageId", "mapIconId", "voiceId",
								medal, "friendCount", "teamId", "eliteRankPoint", "overPowerRate"
							FROM chuni_profile_data
							WHERE "user" = ? AND version = ?
							FOR UPDATE`,
							[targetId, version]
						)
						const cur = rows[0]
						if (!cur) throw new HTTPException(404, { message: "Profile not found" })

						await connection.execute<ResultHeader>(
							`UPDATE chuni_profile_data
							SET "userName" = ?, level = ?, "reincarnationNum" = ?, exp = ?, point = ?, "totalPoint" = ?,
								"playCount" = ?, "playerRating" = ?, "highestRating" = ?, "characterId" = ?,
								"nameplateId" = ?, "frameId" = ?, "trophyId" = ?, "trophyIdSub1" = ?, "trophyIdSub2" = ?,
								"stageId" = ?, "mapIconId" = ?, "voiceId" = ?, medal = ?, "friendCount" = ?,
								"teamId" = ?, "eliteRankPoint" = ?, "overPowerRate" = ?
							WHERE "user" = ? AND version = ?`,
							[
								patch.userName !== undefined ? patch.userName : cur.userName,
								patch.level !== undefined ? patch.level : cur.level,
								patch.reincarnationNum !== undefined ? patch.reincarnationNum : cur.reincarnationNum,
								patch.exp !== undefined ? patch.exp : cur.exp,
								patch.point !== undefined ? patch.point : cur.point,
								patch.totalPoint !== undefined ? patch.totalPoint : cur.totalPoint,
								patch.playCount !== undefined ? patch.playCount : cur.playCount,
								patch.playerRating !== undefined ? patch.playerRating : cur.playerRating,
								patch.highestRating !== undefined ? patch.highestRating : cur.highestRating,
								patch.characterId !== undefined ? patch.characterId : cur.characterId,
								patch.nameplateId !== undefined ? patch.nameplateId : cur.nameplateId,
								patch.frameId !== undefined ? patch.frameId : cur.frameId,
								patch.trophyId !== undefined ? patch.trophyId : cur.trophyId,
								patch.trophyIdSub1 !== undefined ? patch.trophyIdSub1 : cur.trophyIdSub1,
								patch.trophyIdSub2 !== undefined ? patch.trophyIdSub2 : cur.trophyIdSub2,
								patch.stageId !== undefined ? patch.stageId : cur.stageId,
								patch.mapIconId !== undefined ? patch.mapIconId : cur.mapIconId,
								patch.voiceId !== undefined ? patch.voiceId : cur.voiceId,
								patch.medal !== undefined ? patch.medal : cur.medal,
								patch.friendCount !== undefined ? patch.friendCount : cur.friendCount,
								patch.teamId !== undefined ? patch.teamId : cur.teamId,
								patch.eliteRankPoint !== undefined ? patch.eliteRankPoint : cur.eliteRankPoint,
								patch.overPowerRate !== undefined ? patch.overPowerRate : cur.overPowerRate,
								targetId,
								version
							]
						)
					} else if (game === "ongeki") {
						const parsed = ongekiProfileUpdateSchema.safeParse(rawBody)
						if (!parsed.success) {
							throw new HTTPException(400, { message: "Invalid Ongeki profile fields" })
						}
						const patch = parsed.data
						const [rows] = await connection.execute<Row[]>(
							`SELECT "userName", level, "reincarnationNum", exp, point, "totalPoint", "playCount",
								"jewelCount", "totalJewelCount", "medalCount", "playerRating", "highestRating",
								"newPlayerRating", "newHighestRating", "battlePoint", "bestBattlePoint",
								"overDamageBattlePoint", "nameplateId", "trophyId", "cardId", "characterId",
								"characterVoiceNo", "banStatus", "shizukuCount"
							FROM ongeki_profile_data
							WHERE "user" = ? AND version = ?
							FOR UPDATE`,
							[targetId, version]
						)
						const cur = rows[0]
						if (!cur) throw new HTTPException(404, { message: "Profile not found" })

						await connection.execute<ResultHeader>(
							`UPDATE ongeki_profile_data
							SET "userName" = ?, level = ?, "reincarnationNum" = ?, exp = ?, point = ?, "totalPoint" = ?,
								"playCount" = ?, "jewelCount" = ?, "totalJewelCount" = ?, "medalCount" = ?,
								"playerRating" = ?, "highestRating" = ?, "newPlayerRating" = ?, "newHighestRating" = ?,
								"battlePoint" = ?, "bestBattlePoint" = ?, "overDamageBattlePoint" = ?,
								"nameplateId" = ?, "trophyId" = ?, "cardId" = ?, "characterId" = ?,
								"characterVoiceNo" = ?, "banStatus" = ?, "shizukuCount" = ?
							WHERE "user" = ? AND version = ?`,
							[
								patch.userName !== undefined ? patch.userName : cur.userName,
								patch.level !== undefined ? patch.level : cur.level,
								patch.reincarnationNum !== undefined ? patch.reincarnationNum : cur.reincarnationNum,
								patch.exp !== undefined ? patch.exp : cur.exp,
								patch.point !== undefined ? patch.point : cur.point,
								patch.totalPoint !== undefined ? patch.totalPoint : cur.totalPoint,
								patch.playCount !== undefined ? patch.playCount : cur.playCount,
								patch.jewelCount !== undefined ? patch.jewelCount : cur.jewelCount,
								patch.totalJewelCount !== undefined ? patch.totalJewelCount : cur.totalJewelCount,
								patch.medalCount !== undefined ? patch.medalCount : cur.medalCount,
								patch.playerRating !== undefined ? patch.playerRating : cur.playerRating,
								patch.highestRating !== undefined ? patch.highestRating : cur.highestRating,
								patch.newPlayerRating !== undefined ? patch.newPlayerRating : cur.newPlayerRating,
								patch.newHighestRating !== undefined ? patch.newHighestRating : cur.newHighestRating,
								patch.battlePoint !== undefined ? patch.battlePoint : cur.battlePoint,
								patch.bestBattlePoint !== undefined ? patch.bestBattlePoint : cur.bestBattlePoint,
								patch.overDamageBattlePoint !== undefined
									? patch.overDamageBattlePoint
									: cur.overDamageBattlePoint,
								patch.nameplateId !== undefined ? patch.nameplateId : cur.nameplateId,
								patch.trophyId !== undefined ? patch.trophyId : cur.trophyId,
								patch.cardId !== undefined ? patch.cardId : cur.cardId,
								patch.characterId !== undefined ? patch.characterId : cur.characterId,
								patch.characterVoiceNo !== undefined ? patch.characterVoiceNo : cur.characterVoiceNo,
								patch.banStatus !== undefined ? patch.banStatus : cur.banStatus,
								patch.shizukuCount !== undefined ? patch.shizukuCount : cur.shizukuCount,
								targetId,
								version
							]
						)
					} else {
						const parsed = mai2ProfileUpdateSchema.safeParse(rawBody)
						if (!parsed.success) {
							throw new HTTPException(400, { message: "Invalid maimai DX profile fields" })
						}
						const patch = parsed.data
						const [rows] = await connection.execute<Row[]>(
							`SELECT "userName", "iconId", "plateId", "titleId", "partnerId", "frameId",
								"selectMapId", "totalAwake", "gradeRating", "musicRating", "playerRating",
								"highestRating", "gradeRank", "classRank", "courseRank", "playCount",
								"currentPlayCount", "renameCredit", "mapStock", point, "totalPoint"
							FROM mai2_profile_detail
							WHERE "user" = ? AND version = ?
							FOR UPDATE`,
							[targetId, version]
						)
						const cur = rows[0]
						if (!cur) throw new HTTPException(404, { message: "Profile not found" })

						await connection.execute<ResultHeader>(
							`UPDATE mai2_profile_detail
							SET "userName" = ?, "iconId" = ?, "plateId" = ?, "titleId" = ?, "partnerId" = ?, "frameId" = ?,
								"selectMapId" = ?, "totalAwake" = ?, "gradeRating" = ?, "musicRating" = ?,
								"playerRating" = ?, "highestRating" = ?, "gradeRank" = ?, "classRank" = ?,
								"courseRank" = ?, "playCount" = ?, "currentPlayCount" = ?, "renameCredit" = ?,
								"mapStock" = ?, point = ?, "totalPoint" = ?
							WHERE "user" = ? AND version = ?`,
							[
								patch.userName !== undefined ? patch.userName : cur.userName,
								patch.iconId !== undefined ? patch.iconId : cur.iconId,
								patch.plateId !== undefined ? patch.plateId : cur.plateId,
								patch.titleId !== undefined ? patch.titleId : cur.titleId,
								patch.partnerId !== undefined ? patch.partnerId : cur.partnerId,
								patch.frameId !== undefined ? patch.frameId : cur.frameId,
								patch.selectMapId !== undefined ? patch.selectMapId : cur.selectMapId,
								patch.totalAwake !== undefined ? patch.totalAwake : cur.totalAwake,
								patch.gradeRating !== undefined ? patch.gradeRating : cur.gradeRating,
								patch.musicRating !== undefined ? patch.musicRating : cur.musicRating,
								patch.playerRating !== undefined ? patch.playerRating : cur.playerRating,
								patch.highestRating !== undefined ? patch.highestRating : cur.highestRating,
								patch.gradeRank !== undefined ? patch.gradeRank : cur.gradeRank,
								patch.classRank !== undefined ? patch.classRank : cur.classRank,
								patch.courseRank !== undefined ? patch.courseRank : cur.courseRank,
								patch.playCount !== undefined ? patch.playCount : cur.playCount,
								patch.currentPlayCount !== undefined ? patch.currentPlayCount : cur.currentPlayCount,
								patch.renameCredit !== undefined ? patch.renameCredit : cur.renameCredit,
								patch.mapStock !== undefined ? patch.mapStock : cur.mapStock,
								patch.point !== undefined ? patch.point : cur.point,
								patch.totalPoint !== undefined ? patch.totalPoint : cur.totalPoint,
								targetId,
								version
							]
						)
					}

					await recordAudit(connection, {
						actorUserId: currentUserId,
						targetUserId: targetId,
						action: "profile.update",
						resourceType: "profile",
						resourceId: `${game}:${version}`,
						detail: `updated profile for ${game} v${version}`,
						ipAddress: getRequestIp(c)
					})

					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to update user profile", error)
			}
		}
	)
	.post(
		"/:id/ban",
		requireCapability("users.moderate"),
		validateParams(idParamSchema),
		validateJson(z.object({ banned: z.boolean() }).strict()),
		async c => {
			try {
				const currentUserId = c.auth.userId
				const { id: targetId } = c.req.valid("param")
				const { banned } = c.req.valid("json")

				const targetRbac = await loadUserRbacState(targetId)
				if (!canActorManageTarget(c.auth, targetId, targetRbac.maxRank)) {
					throw new HTTPException(403, { message: "Cannot moderate this user" })
				}

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()

					const [users] = await connection.execute<Row[]>("SELECT id FROM aime_user WHERE id = ? FOR UPDATE", [
						targetId
					])
					if (!users[0]) {
						throw new HTTPException(404, { message: "User not found" })
					}

					if (banned && targetRbac.roles.includes("owner")) {
						const owners = await countActiveOwners(connection)
						if (owners <= 1) {
							throw new HTTPException(409, { message: "Cannot ban the last active owner account" })
						}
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

					await recordAudit(connection, {
						actorUserId: currentUserId,
						targetUserId: targetId,
						action: banned ? "user.ban" : "user.unban",
						resourceType: "user",
						resourceId: targetId,
						ipAddress: getRequestIp(c)
					})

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
		}
	)
	.post(
		"/:id/lock",
		requireCapability("users.moderate"),
		validateParams(idParamSchema),
		validateJson(z.object({ locked: z.boolean() }).strict()),
		async c => {
			try {
				const currentUserId = c.auth.userId
				const { id: targetId } = c.req.valid("param")
				const { locked } = c.req.valid("json")

				const targetRbac = await loadUserRbacState(targetId)
				if (!canActorManageTarget(c.auth, targetId, targetRbac.maxRank)) {
					throw new HTTPException(403, { message: "Cannot moderate this user" })
				}

				await getTargetUser(targetId)
				await db.execute(`UPDATE aime_card SET is_locked = ? WHERE "user" = ?`, [locked, targetId])
				await recordAudit(db, {
					actorUserId: currentUserId,
					targetUserId: targetId,
					action: locked ? "user.lock" : "user.unlock",
					resourceType: "user",
					resourceId: targetId,
					ipAddress: getRequestIp(c)
				})
				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to update lock status", error)
			}
		}
	)
	.get("/:id/access", requireCapability("users.read"), validateParams(idParamSchema), async c => {
		try {
			const { id: targetId } = c.req.valid("param")
			await getTargetUser(targetId)

			const [[roleRows], [overrideRows], effective] = await Promise.all([
				db.execute<
					({
						role_id: number
						slug: string
						name: string
						description: string
						rank: number
						is_system: boolean
						expires_at: string | null
						granted_by: number | null
						grantedByUsername: string | null
						note: string | null
						created_at: string
					} & Row)[]
				>(
					`SELECT
						r.id AS role_id,
						r.slug,
						r.name,
						r.description,
						r.rank,
						r.is_system,
						ur.expires_at,
						ur.granted_by,
						g.username AS "grantedByUsername",
						ur.note,
						ur.created_at
					FROM diana_user_roles ur
					INNER JOIN diana_roles r ON r.id = ur.role_id
					LEFT JOIN aime_user g ON g.id = ur.granted_by
					WHERE ur."user" = ?
					ORDER BY r.rank DESC, r.slug ASC`,
					[targetId]
				),
				db.execute<
					({
						capability: string
						effect: "allow" | "deny"
						expires_at: string | null
						granted_by: number | null
						grantedByUsername: string | null
						note: string | null
						created_at: string
						updated_at: string
					} & Row)[]
				>(
					`SELECT
						o.capability,
						o.effect,
						o.expires_at,
						o.granted_by,
						g.username AS "grantedByUsername",
						o.note,
						o.created_at,
						o.updated_at
					FROM diana_user_capability_overrides o
					LEFT JOIN aime_user g ON g.id = o.granted_by
					WHERE o."user" = ?
					ORDER BY o.capability ASC`,
					[targetId]
				),
				loadUserRbacState(targetId)
			])

			return c.json({
				roles: roleRows.map(row => ({
					roleId: Number(row.role_id),
					slug: String(row.slug),
					name: String(row.name),
					description: String(row.description),
					rank: Number(row.rank),
					isSystem: Boolean(row.is_system),
					expiresAt: row.expires_at ?? null,
					grantedBy: row.granted_by !== null && row.granted_by !== undefined ? Number(row.granted_by) : null,
					grantedByUsername: row.grantedByUsername ?? null,
					note: row.note ?? null,
					createdAt: String(row.created_at)
				})),
				overrides: overrideRows.map(row => ({
					capability: String(row.capability) as DianaCapability,
					effect: row.effect,
					expiresAt: row.expires_at ?? null,
					grantedBy: row.granted_by !== null && row.granted_by !== undefined ? Number(row.granted_by) : null,
					grantedByUsername: row.grantedByUsername ?? null,
					note: row.note ?? null,
					createdAt: String(row.created_at),
					updatedAt: String(row.updated_at)
				})),
				effectiveCapabilities: effective.capabilities,
				maxRank: effective.maxRank
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch user access", error)
		}
	})
	.post(
		"/:id/roles",
		requireCapability("users.roles.manage"),
		validateParams(idParamSchema),
		validateJson(assignRoleSchema),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: targetId } = c.req.valid("param")
				const body = c.req.valid("json")
				await getTargetUser(targetId)

				const targetRbac = await loadUserRbacState(targetId)
				if (!canActorManageTarget(c.auth, targetId, targetRbac.maxRank)) {
					throw new HTTPException(403, { message: "Cannot modify roles for this user" })
				}

				const [roleRows] = await db.execute<({ id: number; slug: string; rank: number } & Row)[]>(
					`SELECT id, slug, rank FROM diana_roles WHERE slug = ? LIMIT 1`,
					[body.roleSlug]
				)
				const role = roleRows[0]
				if (!role) {
					throw new HTTPException(404, { message: "Role not found" })
				}

				const roleRank = Number(role.rank)
				if (!c.auth.hasCapability("roles.system.manage") && roleRank >= c.auth.maxRank) {
					throw new HTTPException(403, { message: "Cannot assign a role at or above your own rank" })
				}

				const expiresAt = parseOptionalTimestamp(body.expiresAt)
				const note = body.note && body.note.length > 0 ? body.note : null

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					await connection.execute<ResultHeader>(
						`INSERT INTO diana_user_roles ("user", role_id, granted_by, expires_at, note)
						VALUES (?, ?, ?, ?, ?)
						ON CONFLICT ("user", role_id) DO UPDATE SET
							granted_by = EXCLUDED.granted_by,
							expires_at = EXCLUDED.expires_at,
							note = EXCLUDED.note`,
						[targetId, Number(role.id), actorUserId, expiresAt, note]
					)
					await syncLegacyUserPermissions(connection, targetId)
					await recordAudit(connection, {
						actorUserId,
						targetUserId: targetId,
						action: "role.assign",
						resourceType: "role",
						resourceId: String(role.slug),
						detail: note ? `note=${note}` : expiresAt ? `expiresAt=${expiresAt}` : null,
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateUserRbacCache(targetId)
				invalidateUserAuthCache(targetId)
				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to assign role", error)
			}
		}
	)
	.delete(
		"/:id/roles/:roleId",
		requireCapability("users.roles.manage"),
		validateParams(roleIdParamSchema),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: targetId, roleId } = c.req.valid("param")
				await getTargetUser(targetId)

				const targetRbac = await loadUserRbacState(targetId)
				if (!canActorManageTarget(c.auth, targetId, targetRbac.maxRank)) {
					throw new HTTPException(403, { message: "Cannot modify roles for this user" })
				}

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()

					const [roleRows] = await connection.execute<({ id: number; slug: string; rank: number } & Row)[]>(
						`SELECT id, slug, rank FROM diana_roles WHERE id = ? LIMIT 1`,
						[roleId]
					)
					const role = roleRows[0]
					if (!role) {
						throw new HTTPException(404, { message: "Role not found" })
					}

					const roleRank = Number(role.rank)
					if (!c.auth.hasCapability("roles.system.manage") && roleRank >= c.auth.maxRank) {
						throw new HTTPException(403, { message: "Cannot revoke a role at or above your own rank" })
					}

					if (String(role.slug) === "owner") {
						const owners = await countActiveOwners(connection)
						if (owners <= 1) {
							throw new HTTPException(409, { message: "Cannot remove the last active owner role" })
						}
					}

					const [result] = await connection.execute<ResultHeader>(
						`DELETE FROM diana_user_roles WHERE "user" = ? AND role_id = ?`,
						[targetId, roleId]
					)
					if (result.affectedRows === 0) {
						throw new HTTPException(404, { message: "User does not hold this role" })
					}

					const [remaining] = await connection.execute<({ total: number } & Row)[]>(
						`SELECT COUNT(*)::int AS total FROM diana_user_roles WHERE "user" = ?`,
						[targetId]
					)
					if (Number(remaining[0]?.total ?? 0) === 0) {
						await connection.execute<ResultHeader>(
							`INSERT INTO diana_user_roles ("user", role_id)
							SELECT ?, id FROM diana_roles WHERE slug = 'member'
							ON CONFLICT ("user", role_id) DO NOTHING`,
							[targetId]
						)
					}

					await syncLegacyUserPermissions(connection, targetId)
					await recordAudit(connection, {
						actorUserId,
						targetUserId: targetId,
						action: "role.revoke",
						resourceType: "role",
						resourceId: String(role.slug),
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateUserRbacCache(targetId)
				invalidateUserAuthCache(targetId)
				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to revoke role", error)
			}
		}
	)
	.put(
		"/:id/capabilities",
		requireCapability("users.roles.manage"),
		validateParams(idParamSchema),
		validateJson(upsertCapabilityOverrideSchema),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: targetId } = c.req.valid("param")
				const body = c.req.valid("json")
				await getTargetUser(targetId)

				const targetRbac = await loadUserRbacState(targetId)
				if (!canActorManageTarget(c.auth, targetId, targetRbac.maxRank)) {
					throw new HTTPException(403, { message: "Cannot modify capabilities for this user" })
				}

				if (!c.auth.hasCapability("roles.system.manage")) {
					if (body.capability === "roles.system.manage" || !c.auth.hasCapability(body.capability)) {
						throw new HTTPException(403, {
							message: "You cannot grant or override a capability you do not hold"
						})
					}
				}

				const expiresAt = parseOptionalTimestamp(body.expiresAt)
				const note = body.note && body.note.length > 0 ? body.note : null

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					await connection.execute<ResultHeader>(
						`INSERT INTO diana_user_capability_overrides
							("user", capability, effect, granted_by, expires_at, note, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, NOW())
						ON CONFLICT ("user", capability) DO UPDATE SET
							effect = EXCLUDED.effect,
							granted_by = EXCLUDED.granted_by,
							expires_at = EXCLUDED.expires_at,
							note = EXCLUDED.note,
							updated_at = NOW()`,
						[targetId, body.capability, body.effect, actorUserId, expiresAt, note]
					)
					await syncLegacyUserPermissions(connection, targetId)
					await recordAudit(connection, {
						actorUserId,
						targetUserId: targetId,
						action: "capability.set",
						resourceType: "capability",
						resourceId: body.capability,
						detail: `effect=${body.effect}${note ? `, note=${note}` : ""}`,
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateUserRbacCache(targetId)
				invalidateUserAuthCache(targetId)
				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to save capability override", error)
			}
		}
	)
	.delete(
		"/:id/capabilities/:capability",
		requireCapability("users.roles.manage"),
		validateParams(capabilityParamSchema),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: targetId, capability } = c.req.valid("param")
				await getTargetUser(targetId)

				const targetRbac = await loadUserRbacState(targetId)
				if (!canActorManageTarget(c.auth, targetId, targetRbac.maxRank)) {
					throw new HTTPException(403, { message: "Cannot modify capabilities for this user" })
				}

				if (!c.auth.hasCapability("roles.system.manage")) {
					if (capability === "roles.system.manage" || !c.auth.hasCapability(capability)) {
						throw new HTTPException(403, {
							message: "You cannot remove an override for a capability you do not hold"
						})
					}
				}

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const [result] = await connection.execute<ResultHeader>(
						`DELETE FROM diana_user_capability_overrides WHERE "user" = ? AND capability = ?`,
						[targetId, capability]
					)
					if (result.affectedRows === 0) {
						throw new HTTPException(404, { message: "Capability override not found" })
					}
					await syncLegacyUserPermissions(connection, targetId)
					await recordAudit(connection, {
						actorUserId,
						targetUserId: targetId,
						action: "capability.delete",
						resourceType: "capability",
						resourceId: capability,
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateUserRbacCache(targetId)
				invalidateUserAuthCache(targetId)
				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to delete capability override", error)
			}
		}
	)
	.get("/:id/version-permissions", requireCapability("users.read"), validateParams(idParamSchema), async c => {
		try {
			const { id: targetId } = c.req.valid("param")
			await getTargetUser(targetId)

			const [rows] = await db.execute<
				({
					id: number
					user: number
					game: string
					version: number
					max_rom_version: number | null
					web_access: boolean
					game_access: boolean
					expires_at: string | null
					granted_by: number | null
					grantedByUsername: string | null
					note: string | null
					created_at: string
					updated_at: string
				} & Row)[]
			>(
				`SELECT
					vp.id,
					vp."user",
					vp.game,
					vp.version,
					vp.max_rom_version,
					vp.web_access,
					vp.game_access,
					vp.expires_at,
					vp.granted_by,
					g.username AS "grantedByUsername",
					vp.note,
					vp.created_at,
					vp.updated_at
				FROM diana_version_permissions vp
				LEFT JOIN aime_user g ON g.id = vp.granted_by
				WHERE vp."user" = ?
				ORDER BY vp.game ASC, vp.version DESC`,
				[targetId]
			)

			return c.json({
				permissions: rows.map(row => ({
					id: Number(row.id),
					user: Number(row.user),
					game: String(row.game),
					version: Number(row.version),
					maxRomVersion:
						row.max_rom_version !== null && row.max_rom_version !== undefined
							? Number(row.max_rom_version)
							: null,
					webAccess: Boolean(row.web_access),
					gameAccess: Boolean(row.game_access),
					expiresAt: row.expires_at ?? null,
					grantedBy: row.granted_by !== null && row.granted_by !== undefined ? Number(row.granted_by) : null,
					grantedByUsername: row.grantedByUsername ?? null,
					note: row.note ?? null,
					createdAt: String(row.created_at),
					updatedAt: String(row.updated_at)
				}))
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch version permissions", error)
		}
	})
	.post(
		"/:id/version-permissions",
		requireCapability("versions.manage"),
		validateParams(idParamSchema),
		validateJson(upsertVersionPermSchema),
		async c => {
			try {
				const currentUserId = c.auth.userId
				const { id: targetId } = c.req.valid("param")
				const body = c.req.valid("json")
				await getTargetUser(targetId)

				const expiresAt = parseOptionalTimestamp(body.expiresAt)
				const note = body.note && body.note.length > 0 ? body.note : null
				const maxRomVersion = body.maxRomVersion ?? null

				const connection = await db.getConnection()
				let permId = 0
				try {
					await connection.beginTransaction()
					const [rows] = await connection.execute<({ id: number } & Row)[]>(
						`INSERT INTO diana_version_permissions
							("user", game, version, max_rom_version, web_access, game_access, expires_at, granted_by, note, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
						ON CONFLICT ("user", game, version) DO UPDATE SET
							max_rom_version = EXCLUDED.max_rom_version,
							web_access = EXCLUDED.web_access,
							game_access = EXCLUDED.game_access,
							expires_at = EXCLUDED.expires_at,
							granted_by = EXCLUDED.granted_by,
							note = EXCLUDED.note,
							updated_at = NOW()
						RETURNING id`,
						[
							targetId,
							body.game,
							body.version,
							maxRomVersion,
							body.webAccess,
							body.gameAccess,
							expiresAt,
							currentUserId,
							note
						]
					)
					permId = Number(rows[0]?.id ?? 0)

					await recordAudit(connection, {
						actorUserId: currentUserId,
						targetUserId: targetId,
						action: "version_perm.upsert",
						resourceType: "version_permission",
						resourceId: `${body.game}:${body.version}`,
						detail: `web=${body.webAccess}, cab=${body.gameAccess}${maxRomVersion ? `, maxRom=${maxRomVersion}` : ""}`,
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateVersionPermissions(targetId)
				invalidateAdminUsersCache()
				return c.json({ success: true, id: permId })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to save version permission", error)
			}
		}
	)
	.patch(
		"/:id/version-permissions/:permId",
		requireCapability("versions.manage"),
		validateParams(versionPermParamSchema),
		validateJson(updateVersionPermSchema),
		async c => {
			try {
				const currentUserId = c.auth.userId
				const { id: targetId, permId } = c.req.valid("param")
				const body = c.req.valid("json")
				await getTargetUser(targetId)

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const [existingRows] = await connection.execute<
						({
							game: string
							version: number
							max_rom_version: number | null
							web_access: boolean
							game_access: boolean
							expires_at: string | null
							note: string | null
						} & Row)[]
					>(
						`SELECT game, version, max_rom_version, web_access, game_access, expires_at, note
						FROM diana_version_permissions
						WHERE id = ? AND "user" = ?
						FOR UPDATE`,
						[permId, targetId]
					)
					const existing = existingRows[0]
					if (!existing) {
						throw new HTTPException(404, { message: "Version permission not found" })
					}

					const nextMaxRom =
						body.maxRomVersion !== undefined ? body.maxRomVersion : (existing.max_rom_version ?? null)
					const nextWebAccess = body.webAccess !== undefined ? body.webAccess : Boolean(existing.web_access)
					const nextGameAccess = body.gameAccess !== undefined ? body.gameAccess : Boolean(existing.game_access)
					const nextExpiresAt =
						body.expiresAt !== undefined
							? parseOptionalTimestamp(body.expiresAt)
							: (existing.expires_at ?? null)
					const nextNote =
						body.note !== undefined
							? body.note && body.note.length > 0
								? body.note
								: null
							: (existing.note ?? null)

					await connection.execute<ResultHeader>(
						`UPDATE diana_version_permissions
						SET max_rom_version = ?,
							web_access = ?,
							game_access = ?,
							expires_at = ?,
							note = ?,
							granted_by = ?,
							updated_at = NOW()
						WHERE id = ? AND "user" = ?`,
						[nextMaxRom, nextWebAccess, nextGameAccess, nextExpiresAt, nextNote, currentUserId, permId, targetId]
					)

					await recordAudit(connection, {
						actorUserId: currentUserId,
						targetUserId: targetId,
						action: "version_perm.update",
						resourceType: "version_permission",
						resourceId: `${existing.game}:${existing.version}`,
						detail: `web=${nextWebAccess}, cab=${nextGameAccess}${nextMaxRom ? `, maxRom=${nextMaxRom}` : ""}`,
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateVersionPermissions(targetId)
				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to update version permission", error)
			}
		}
	)
	.delete(
		"/:id/version-permissions/:permId",
		requireCapability("versions.manage"),
		validateParams(versionPermParamSchema),
		async c => {
			try {
				const currentUserId = c.auth.userId
				const { id: targetId, permId } = c.req.valid("param")
				await getTargetUser(targetId)

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const [existingRows] = await connection.execute<({ game: string; version: number } & Row)[]>(
						`SELECT game, version FROM diana_version_permissions WHERE id = ? AND "user" = ? FOR UPDATE`,
						[permId, targetId]
					)
					if (!existingRows[0]) {
						throw new HTTPException(404, { message: "Version permission not found" })
					}

					await connection.execute<ResultHeader>(
						`DELETE FROM diana_version_permissions WHERE id = ? AND "user" = ?`,
						[permId, targetId]
					)

					await recordAudit(connection, {
						actorUserId: currentUserId,
						targetUserId: targetId,
						action: "version_perm.delete",
						resourceType: "version_permission",
						resourceId: `${existingRows[0].game}:${existingRows[0].version}`,
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateVersionPermissions(targetId)
				invalidateAdminUsersCache()
				return c.json({ success: true })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to delete version permission", error)
			}
		}
	)

export { AdminUserRoutes }
