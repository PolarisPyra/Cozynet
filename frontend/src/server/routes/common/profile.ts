import argon2 from "argon2"
import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { DB } from "@/app/shared/types"
import { passwordSchema, usernameSchema } from "@/app/shared/types/validation/auth"
import { db, type ExecutableConnection } from "@/server/db"
import { invalidateUserAuthCache } from "@/server/middleware/jwtPayload"
import { validateJson } from "@/server/middleware/validator"
import { invalidateCacheKey } from "@/server/utils/cache"
import { getPermittedWebVersions, type PermittedWebVersions } from "@/server/utils/permissions"
import { signAndSetCookie } from "@/server/utils/cookie"
import { rethrowWithMessage } from "@/server/utils/error"
import { setUserHideAimeCard } from "@/server/utils/user-options"
import { getUserGameVersions } from "@/server/utils/versions"
import type { ResultHeader, Row } from "@/server/db"

const filterPermittedProfiles = <T extends { version: number }>(rows: T[], perm: PermittedWebVersions): T[] => {
	if (perm.allVersions) return rows
	return rows.filter(r => Number(r.version) <= perm.publicMaxVersion || perm.versions.includes(Number(r.version)))
}

const isUniqueViolation = (error: unknown): boolean =>
	typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505"

const getUserAimeCard = async (
	conn: ExecutableConnection,
	userId: number,
	aimeCardId?: string
): Promise<DB.AimeCard | undefined> => {
	if (aimeCardId) {
		const [cards] = await conn.execute<(DB.AimeCard & Row)[]>(
			`SELECT * FROM aime_card WHERE access_code = ? AND "user" = ? LIMIT 1`,
			[aimeCardId, userId]
		)
		if (cards[0]) return cards[0]
	}

	const [fallbackCards] = await conn.execute<(DB.AimeCard & Row)[]>(
		`SELECT * FROM aime_card WHERE "user" = ? ORDER BY id ASC LIMIT 1`,
		[userId]
	)
	return fallbackCards[0]
}

const ProfileRoutes = new Hono()
	.get("/versions", async c => {
		try {
			const { userId } = c.payload
			if (!userId) throw new HTTPException(403)
			const [chuniPerm, ongekiPerm, maimaiPerm, idacPerm] = await Promise.all([
				getPermittedWebVersions(userId, "chunithm"),
				getPermittedWebVersions(userId, "ongeki"),
				getPermittedWebVersions(userId, "maimaidx"),
				getPermittedWebVersions(userId, "idac")
			])

			const [[chunithmProfiles], [ongekiProfiles], [maimaiProfiles], [idacProfiles]] = await Promise.all([
				db.execute<(DB.ChuniProfileData & Row)[]>(
					`SELECT
						version,
						"userName",
						level,
						"reincarnationNum",
						"playerRating",
						"playCount",
						"lastPlayDate"
					FROM chuni_profile_data
					WHERE "user" = ?
					ORDER BY version DESC`,
					[userId]
				),
				db.execute<(DB.OngekiProfileData & Row)[]>(
					`SELECT
						version,
						"userName",
						level,
						"reincarnationNum",
						"playerRating",
						"newPlayerRating",
						"playCount",
						"lastPlayDate"
					FROM ongeki_profile_data
					WHERE "user" = ?
					ORDER BY version DESC`,
					[userId]
				),
				db.execute<(DB.Mai2ProfileDetail & Row)[]>(
					`SELECT
						version,
						"userName",
						"playerRating",
						"playCount",
						"lastPlayDate"
					FROM mai2_profile_detail
					WHERE "user" = ?
					ORDER BY version DESC`,
					[userId]
				),
				db.execute<
					({
						version: number
						userName: string | null
						playCount: number | null
						mileage: number | null
						grade: number | null
						lastPlayDate: string | null
					} & Row)[]
				>(
					`SELECT
						p.version,
						p.username AS "userName",
						p.total_play AS "playCount",
						p.mileage,
						r.grade,
						p.last_play_date AS "lastPlayDate"
					FROM idac_profile p
					LEFT JOIN idac_profile_rank r ON r."user" = p."user" AND r.version = p.version
					WHERE p."user" = ?
					ORDER BY p.version DESC`,
					[userId]
				)
			])

			return c.json({
				chunithm: filterPermittedProfiles(chunithmProfiles, chuniPerm),
				ongeki: filterPermittedProfiles(ongekiProfiles, ongekiPerm),
				maimaidx: filterPermittedProfiles(maimaiProfiles, maimaiPerm),
				idac: filterPermittedProfiles(idacProfiles, idacPerm)
			})
		} catch (error) {
			if (error instanceof HTTPException) throw error
			throw rethrowWithMessage("Failed to fetch profile versions", error)
		}
	})
	.post(
		"/username",
		validateJson(
			z.object({
				username: usernameSchema
			})
		),
		async c => {
			const conn = (await db.getConnection()) as ExecutableConnection
			try {
				await conn.beginTransaction()

				const { userId, aimeCardId } = c.payload
				const { username } = c.req.valid("json")

				if (!userId) throw new HTTPException(403)

				// Check if username is already taken by another user (case-insensitive)
				const [existingUsers] = await conn.execute<({ id: number } & Row)[]>(
					"SELECT id FROM aime_user WHERE LOWER(username) = LOWER(?) AND id != ? LIMIT 1",
					[username, userId]
				)

				if (existingUsers.length > 0) {
					throw new HTTPException(409, { message: "Username already exists" })
				}

				// Update username
				const [result] = await conn.execute<ResultHeader>("UPDATE aime_user SET username = ? WHERE id = ?", [
					username,
					userId
				])

				if (result.affectedRows === 0) {
					throw new HTTPException(404, { message: "User not found" })
				}

				// Refresh the JWT token with updated user data
				const [users] = await conn.execute<(DB.AimeUser & Row)[]>("SELECT * FROM aime_user WHERE id = ?", [
					userId
				])
				const user = users[0]
				if (!user) {
					throw new HTTPException(404, { message: "User not found" })
				}

				const card = await getUserAimeCard(conn, userId, aimeCardId)
				const versions = await getUserGameVersions(userId, conn)
				const cookieResult = await signAndSetCookie(c, user, card, versions)

				await conn.commit()
				invalidateCacheKey("resp:admin:users")
				return c.json(cookieResult)
			} catch (error) {
				await conn.rollback()
				if (isUniqueViolation(error)) {
					throw new HTTPException(409, { message: "Username already exists" })
				}
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to update username", error)
			} finally {
				conn.release()
			}
		}
	)
	.post(
		"/password",
		validateJson(
			z.object({
				currentPassword: z.string().min(1, "Current password is required"),
				newPassword: passwordSchema
			})
		),
		async c => {
			const conn = (await db.getConnection()) as ExecutableConnection
			try {
				await conn.beginTransaction()

				const { userId, aimeCardId } = c.payload
				const { currentPassword, newPassword } = c.req.valid("json")

				if (!userId) throw new HTTPException(403)

				// Get user and verify current password
				const [users] = await conn.execute<(DB.AimeUser & Row)[]>("SELECT * FROM aime_user WHERE id = ?", [
					userId
				])
				const user = users[0]

				if (!user || !user.password) {
					throw new HTTPException(404, { message: "User not found" })
				}

				// Verify current password
				const passwordMatch = await argon2.verify(user.password, currentPassword)
				if (!passwordMatch) {
					throw new HTTPException(401, { message: "Current password is incorrect" })
				}

				// Hash new password
				const hashedPassword = await argon2.hash(newPassword)

				// Update password
				const [result] = await conn.execute<ResultHeader>("UPDATE aime_user SET password = ? WHERE id = ?", [
					hashedPassword,
					userId
				])

				if (result.affectedRows === 0) {
					throw new HTTPException(404, { message: "User not found" })
				}

				// Get updated user and optional card
				const [updatedUsers] = await conn.execute<(DB.AimeUser & Row)[]>(
					"SELECT * FROM aime_user WHERE id = ?",
					[userId]
				)
				const updatedUser = updatedUsers[0]
				if (!updatedUser) {
					throw new HTTPException(404, { message: "User not found" })
				}

				const card = await getUserAimeCard(conn, userId, aimeCardId)
				const versions = await getUserGameVersions(userId, conn)
				const cookieResult = await signAndSetCookie(c, updatedUser, card, versions)

				await conn.commit()
				invalidateUserAuthCache(userId)
				return c.json(cookieResult)
			} catch (error) {
				await conn.rollback()
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to update password", error)
			} finally {
				conn.release()
			}
		}
	)
	.post(
		"/aime-card-visibility",
		validateJson(
			z.object({
				hideAimeCard: z.boolean()
			})
		),
		async c => {
			const conn = (await db.getConnection()) as ExecutableConnection
			try {
				await conn.beginTransaction()

				const { userId, aimeCardId } = c.payload
				const { hideAimeCard } = c.req.valid("json")

				if (!userId) throw new HTTPException(403)

				await setUserHideAimeCard(userId, hideAimeCard, conn)

				const [users] = await conn.execute<(DB.AimeUser & Row)[]>("SELECT * FROM aime_user WHERE id = ?", [userId])
				const user = users[0]
				if (!user) {
					throw new HTTPException(404, { message: "User not found" })
				}

				const card = await getUserAimeCard(conn, userId, aimeCardId)
				const versions = await getUserGameVersions(userId, conn)
				const cookieResult = await signAndSetCookie(c, user, card, versions, hideAimeCard)

				await conn.commit()
				return c.json(cookieResult)
			} catch (error) {
				await conn.rollback()
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to update Aime card visibility", error)
			} finally {
				conn.release()
			}
		}
	)

export { ProfileRoutes }
