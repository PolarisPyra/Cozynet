import argon2 from "argon2"
import { Hono } from "hono"
import { getCookie } from "hono/cookie"
import { HTTPException } from "hono/http-exception"
import { verify } from "hono/jwt"

import { DB } from "@/app/shared/types/db"
import { loginSchema, signupSchema } from "@/app/shared/types/validation/auth"

import { db } from "../db"
import { invalidateUserAuthCache } from "../middleware/jwtPayload"
import { validateJson } from "../middleware/validator"
import { UserMeta } from "../types/jwt"
import { invalidateCacheKey } from "../utils/cache"
import { clearCookie, signAndSetCookie } from "../utils/cookie"
import { rethrowWithMessage } from "../utils/error"
import { loadUserRbacState } from "../utils/rbac"
import { verifyTurnstileToken } from "../utils/turnstile"
import { revokeUserSessionsBefore } from "../utils/user-options"
import { getUserGameVersions } from "../utils/versions"
import type { ResultHeader, Row } from "@/server/db"

// Precomputed Argon2id hash matching default argon2 parameters, used to equalize login timing
// when a username does not exist or has no password set.
const DUMMY_PASSWORD_HASH =
	"$argon2id$v=19$m=65536,p=4,t=3$9Er8BnPTBzFmHNBPQaqBsQ$btvfLmwVWb6441k9BYzJsayB8xPV2/TVu78WJ0p2NQY"

const isUniqueViolation = (error: unknown): boolean =>
	typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505"

/**
 * Unprotected routes which should not require authentication.
 * Note: Rate limiting is now applied globally at the server level for all /api/* routes
 */

const UnprotectedRoutes = new Hono()
	.get("/health", c => {
		return c.json({ status: "ok" })
	})
	.post("/login", validateJson(loginSchema), async c => {
		const { username, password, turnstileToken } = c.req.valid("json")

		await verifyTurnstileToken(turnstileToken, c.req.raw.headers)

		const conn = await db.getConnection()
		try {
			await conn.beginTransaction()

			// Find user by username along with user-level and card-level ban status
			const [users] = await conn.execute<(DB.AimeUser & { is_banned: number } & Row)[]>(
				`SELECT u.*,
					(
						(u.suspend_expire_time IS NOT NULL AND u.suspend_expire_time > NOW())
						OR EXISTS (SELECT 1 FROM aime_card WHERE "user" = u.id AND is_banned = true)
						OR EXISTS (SELECT 1 FROM eamuse_card WHERE "user" = u.id AND is_banned = true)
					) AS is_banned
				FROM aime_user u
				WHERE LOWER(u.username) = LOWER(?)`,
				[username]
			)
			const foundUser = users[0]

			// Always run argon2.verify to avoid timing side-channel for user existence
			const passwordMatch = await argon2.verify(foundUser?.password || DUMMY_PASSWORD_HASH, password)
			if (!foundUser || !foundUser.password || !passwordMatch) {
				throw new HTTPException(401, {
					message: "Invalid username or password"
				})
			}

			if (foundUser.is_banned) {
				throw new HTTPException(403, { message: "Account banned" })
			}

			const [aimeCards] = await conn.execute<(DB.AimeCard & Row)[]>(
				`SELECT * FROM aime_card WHERE "user" = ? ORDER BY id ASC LIMIT 1`,
				[foundUser.id]
			)
			const aimeCard = aimeCards[0]

			// Update last login date
			await conn.execute(
				`
					UPDATE aime_user
					SET last_login_date = NOW()
					WHERE id = ?
				`,
				[foundUser.id]
			)

			// Grab latest versions & RBAC state
			const [versions, rbac] = await Promise.all([
				getUserGameVersions(foundUser.id, conn),
				loadUserRbacState(foundUser.id, conn)
			])

			// Successful login
			const user = await signAndSetCookie(c, foundUser, aimeCard, versions, undefined, rbac)

			await conn.commit()
			return c.json(user)
		} catch (error) {
			await conn.rollback()
			throw rethrowWithMessage("Failed to login", error)
		} finally {
			conn.release()
		}
	})
	.post("/logout", async c => {
		const token = getCookie(c, "auth_token")
		const secret = process.env.JWT_SECRET
		if (token && secret) {
			try {
				const verified = (await verify(token, secret, "HS256")) as { user?: string }
				if (verified?.user) {
					const parsed = JSON.parse(verified.user) as Partial<UserMeta>
					if (typeof parsed.userId === "number" && Number.isInteger(parsed.userId) && parsed.userId > 0) {
						await revokeUserSessionsBefore(parsed.userId, Date.now())
						invalidateUserAuthCache(parsed.userId)
					}
				}
			} catch {
				// Ignore invalid or expired tokens during logout
			}
		}

		// Clear the auth_token cookie
		clearCookie(c)
		return c.json({ message: "Logged out" })
	})
	.post("/signup", validateJson(signupSchema), async c => {
		const body = c.req.valid("json")
		const { username, password, accessCode, turnstileToken } = body

		await verifyTurnstileToken(turnstileToken, c.req.raw.headers)

		const conn = await db.getConnection()
		try {
			await conn.beginTransaction()

			// Lock card row to serialize concurrent signups for the same access code
			const [aimeCards] = await conn.execute<(DB.AimeCard & Row)[]>(
				"SELECT * FROM aime_card WHERE access_code = ? FOR UPDATE",
				[accessCode]
			)
			const aimeCard = aimeCards[0]
			if (!aimeCard) {
				throw new HTTPException(400, { message: "Invalid or unavailable Aime access code" })
			}

			// Lock the user row and inspect account/ban state
			const userId = aimeCard.user
			const [users] = await conn.execute<(DB.AimeUser & { is_banned: number } & Row)[]>(
				`SELECT u.*,
					(
						(u.suspend_expire_time IS NOT NULL AND u.suspend_expire_time > NOW())
						OR EXISTS (SELECT 1 FROM aime_card WHERE "user" = u.id AND is_banned = true)
						OR EXISTS (SELECT 1 FROM eamuse_card WHERE "user" = u.id AND is_banned = true)
					) AS is_banned
				FROM aime_user u
				WHERE u.id = ?
				FOR UPDATE`,
				[userId]
			)
			const existingUser = users[0]

			// Avoid enumerating whether an access code belongs to an existing account vs not found
			if (!existingUser || existingUser.username || existingUser.password) {
				throw new HTTPException(400, {
					message: "Invalid or unavailable Aime access code"
				})
			}

			// Reject signup if card is banned/locked or user is banned/suspended
			if (aimeCard.is_banned || aimeCard.is_locked || existingUser.is_banned) {
				throw new HTTPException(403, {
					message: "Account banned or locked"
				})
			}

			// Check case-insensitive username uniqueness
			const [usernameCheckUsers] = await conn.execute<({ id: number } & Row)[]>(
				"SELECT id FROM aime_user WHERE LOWER(username) = LOWER(?) LIMIT 1",
				[username]
			)
			if (usernameCheckUsers[0]) {
				throw new HTTPException(409, {
					message: "Username already exists"
				})
			}

			// Hash password
			const hashedPassword = await argon2.hash(password)

			// Guarded update to prevent TOCTOU race if username/password was already set
			const [result] = await conn.execute<ResultHeader>(
				`UPDATE aime_user
				SET username = ?, password = ?, last_login_date = NOW()
				WHERE id = ? AND username IS NULL AND password IS NULL
				RETURNING *`,
				[username, hashedPassword, userId]
			)
			if (result.affectedRows !== 1 || !result.rows[0]) {
				throw new HTTPException(409, {
					message: "Invalid or unavailable Aime access code"
				})
			}
			const updatedUser = result.rows[0] as DB.AimeUser & Row

			// Ensure default member role & settings row exist for the new account
			await conn.execute<ResultHeader>(
				`INSERT INTO diana_user_roles ("user", role_id)
				SELECT ?, id FROM diana_roles WHERE slug = 'member'
				ON CONFLICT ("user", role_id) DO NOTHING`,
				[userId]
			)
			await conn.execute<ResultHeader>(
				`INSERT INTO diana_user_settings ("user", hide_aime_card)
				VALUES (?, true)
				ON CONFLICT ("user") DO NOTHING`,
				[userId]
			)

			// Grab user game versions & RBAC state
			const [versions, rbac] = await Promise.all([
				getUserGameVersions(userId, conn),
				loadUserRbacState(userId, conn)
			])
			const user = await signAndSetCookie(c, updatedUser, aimeCard, versions, true, rbac)

			await conn.commit()
			invalidateCacheKey("resp:admin:users")
			return c.json(user)
		} catch (error) {
			await conn.rollback()
			if (isUniqueViolation(error)) {
				throw new HTTPException(409, { message: "Username already exists" })
			}
			throw rethrowWithMessage("Failed to create account", error)
		} finally {
			conn.release()
		}
	})

export { UnprotectedRoutes }
