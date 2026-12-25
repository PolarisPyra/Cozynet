import { MiddlewareHandler } from "hono"
import { HTTPException } from "hono/http-exception"

import { UserRole } from "@/app/shared/types"
import { type DianaCapability, hasAnyAdminCapability } from "@/app/shared/utils/rbac"
import { db } from "../db"
import { UserMeta } from "../types/jwt"
import { passwordFingerprint } from "../utils/cookie"
import { getUserRbacState, invalidateUserRbacCache } from "../utils/rbac"
import {
	formatRestrictionMessage,
	getBlockingWebRestriction,
	invalidateUserRestrictions
} from "../utils/restrictions"
import { getEnforcedUserGameVersions, invalidateUserGameVersionsCache } from "../utils/versions"
import type { Row } from "@/server/db"

export interface RequestAuthContext {
	userId: number
	roles: string[]
	capabilities: Set<DianaCapability>
	maxRank: number
	hasCapability: (capability: DianaCapability) => boolean
}

declare module "hono" {
	interface Context {
		payload: UserMeta
		auth: RequestAuthContext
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
			({ permissions: number | null; password: string | null; banned: boolean; revoked_before: number | null } & Row)[]
		>(
			`SELECT u.permissions, u.password,
				(
					(u.suspend_expire_time IS NOT NULL AND u.suspend_expire_time > NOW())
					OR EXISTS (SELECT 1 FROM aime_card WHERE "user" = u.id AND is_banned = true)
					OR EXISTS (SELECT 1 FROM eamuse_card WHERE "user" = u.id AND is_banned = true)
				) AS banned,
				COALESCE(s.session_revoked_before, 0) AS revoked_before
			FROM aime_user u
			LEFT JOIN diana_user_settings s ON s."user" = u.id
			WHERE u.id = ?`,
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
	invalidateUserRbacCache(userId)
	invalidateUserGameVersionsCache(userId)
	invalidateUserRestrictions(userId)
}

/**
 * Populates c.payload and c.auth from the verified JWT plus live DB-backed
 * RBAC, revocation/ban state, and enforced game versions.
 */
export const jwtPayloadMiddleware = (): MiddlewareHandler => {
	return async (c, next) => {
		let payload = {} as UserMeta
		const jwtPayload = c.get("jwtPayload") as { user?: string; pwf?: string; issuedAt?: number } | undefined
		try {
			if (jwtPayload && jwtPayload.user) {
				payload = JSON.parse(jwtPayload.user) as UserMeta
			}
		} catch (e) {
			throw new HTTPException(400, {
				message: "Malformed JWT payload",
				cause: e
			})
		}

		if (!Number.isInteger(payload.userId) || payload.userId <= 0) {
			throw new HTTPException(401, { message: "Invalid session payload" })
		}

		const [auth, rbac, enforcedVersions, blockingRestriction] = await Promise.all([
			getUserAuthState(payload.userId),
			getUserRbacState(payload.userId),
			getEnforcedUserGameVersions(payload.userId),
			getBlockingWebRestriction(payload.userId)
		])

		if (!auth.exists) {
			throw new HTTPException(401, { message: "User no longer exists" })
		}
		if (blockingRestriction) {
			throw new HTTPException(403, { message: formatRestrictionMessage(blockingRestriction) })
		}
		if (auth.banned) {
			throw new HTTPException(403, { message: "Account is banned" })
		}
		if (!jwtPayload?.pwf || jwtPayload.pwf !== auth.pwf) {
			throw new HTTPException(401, { message: "Session invalidated" })
		}
		if (auth.revokedBefore > 0 && (!jwtPayload?.issuedAt || jwtPayload.issuedAt < auth.revokedBefore)) {
			throw new HTTPException(401, { message: "Session revoked" })
		}

		const capSet = new Set<DianaCapability>(rbac.capabilities)
		payload.roles = rbac.roles
		payload.capabilities = rbac.capabilities
		payload.maxRank = rbac.maxRank
		payload.permissions =
			rbac.maxRank >= 80 || hasAnyAdminCapability(rbac.capabilities) ? UserRole.Admin : UserRole.User
		payload.versions = enforcedVersions

		c.auth = {
			userId: payload.userId,
			roles: rbac.roles,
			capabilities: capSet,
			maxRank: rbac.maxRank,
			hasCapability: cap => capSet.has(cap)
		}

		c.payload = payload
		await next()
	}
}
