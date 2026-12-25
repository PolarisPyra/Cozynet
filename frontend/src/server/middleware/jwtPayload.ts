import { MiddlewareHandler } from "hono"
import { HTTPException } from "hono/http-exception"

import { db } from "../db"
import { UserMeta } from "../types/jwt"
import { passwordFingerprint } from "../utils/cookie"
import type { Row } from "@/server/db"

declare module "hono" {
	interface Context {
		payload: UserMeta
	}
}

interface CachedUserAuth {
	exists: boolean
	permissions: number
	pwf: string
	banned: boolean
	revokedBefore: number
}

const AUTH_CACHE_TTL_MS = 5 * 1000
const AUTH_CACHE_MAX = 1000
const authCache = new Map<number, { expires: number; value: Promise<CachedUserAuth> }>()

const getUserAuthState = (userId: number): Promise<CachedUserAuth> => {
	const now = Date.now()
	const hit = authCache.get(userId)
	if (hit && hit.expires > now) {
		authCache.delete(userId)
		authCache.set(userId, hit)
		return hit.value
	}

	const value = db
		.execute<
			({ permissions: number | null; password: string | null; banned: number; revoked_before: string | null } & Row)[]
		>(
			`SELECT u.permissions, u.password,
				(
					(u.suspend_expire_time IS NOT NULL AND u.suspend_expire_time > NOW())
					OR EXISTS (SELECT 1 FROM aime_card WHERE "user" = u.id AND is_banned = true)
					OR EXISTS (SELECT 1 FROM eamuse_card WHERE "user" = u.id AND is_banned = true)
				) AS banned,
				(
					SELECT value FROM cozynet_user_option
					WHERE "user" = u.id AND "key" = 'session_revoked_before'
					LIMIT 1
				) AS revoked_before
			FROM aime_user u WHERE u.id = ?`,
			[userId]
		)
		.then(([users]): CachedUserAuth => {
			const u = users[0]
			if (!u) {
				return { exists: false, permissions: 0, pwf: "", banned: false, revokedBefore: 0 }
			}
			const parsedRevokedBefore = u.revoked_before ? Number(u.revoked_before) : 0
			return {
				exists: true,
				permissions: u.permissions || 0,
				pwf: passwordFingerprint(u.password),
				banned: Boolean(u.banned),
				revokedBefore: Number.isFinite(parsedRevokedBefore) ? parsedRevokedBefore : 0
			}
		})

	authCache.delete(userId)
	authCache.set(userId, { expires: now + AUTH_CACHE_TTL_MS, value })
	value.catch(() => {
		if (authCache.get(userId)?.value === value) authCache.delete(userId)
	})
	while (authCache.size > AUTH_CACHE_MAX) {
		authCache.delete(authCache.keys().next().value!)
	}
	return value
}

export const invalidateUserAuthCache = (userId: number) => {
	authCache.delete(userId)
}

/**
 *  Just reassigns the JWT payload directly to the context,
 *  instead of having to access it through a string key everywhere.
 *  Permissions, revocation, and ban state are verified against a short-lived cache (invalidated immediately on writes).
 */
export const jwtPayloadMiddleware = (): MiddlewareHandler => {
	return async (c, next) => {
		let payload = {} as UserMeta
		const jwtPayload = c.get("jwtPayload") as { user?: string; pwf?: string; issuedAt?: number } | undefined
		try {
			if (jwtPayload && jwtPayload.user) {
				payload = JSON.parse(jwtPayload.user) as UserMeta
				if (payload.versions && typeof payload.versions === "object") {
					for (const [key, value] of Object.entries(payload.versions)) {
						if (typeof value === "string" && value !== "") {
							const parsed = Number(value)
							if (Number.isFinite(parsed)) {
								;(payload.versions as Record<string, number>)[key] = parsed
							}
						}
					}
				}
			}
		} catch {
			throw new HTTPException(401, { message: "Unauthorized" })
		}

		if (!payload.userId) {
			throw new HTTPException(401, { message: "Unauthorized" })
		}

		const auth = await getUserAuthState(payload.userId)
		if (!auth.exists) {
			throw new HTTPException(401, { message: "User no longer exists" })
		}
		if (jwtPayload?.pwf !== auth.pwf) {
			throw new HTTPException(401, { message: "Session expired" })
		}
		if (auth.revokedBefore > 0) {
			const issuedAt = typeof jwtPayload?.issuedAt === "number" ? jwtPayload.issuedAt : 0
			if (!issuedAt || issuedAt <= auth.revokedBefore) {
				throw new HTTPException(401, { message: "Session expired" })
			}
		}
		if (auth.banned) {
			throw new HTTPException(401, { message: "Account banned" })
		}
		payload.permissions = auth.permissions

		c.payload = payload
		await next()
	}
}
