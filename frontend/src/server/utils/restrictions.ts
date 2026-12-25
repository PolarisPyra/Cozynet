import type { MiddlewareHandler } from "hono"
import { HTTPException } from "hono/http-exception"

import type { PermissionGameKey } from "@/app/shared/utils/permissions"
import { type DianaRestrictionScope, RESTRICTION_SCOPE_LABELS } from "@/app/shared/utils/rbac"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cached, invalidateCacheKey } from "@/server/utils/cache"

const RESTRICTION_TTL_MS = 10 * 1000

export interface ActiveUserRestriction {
	id: number
	user: number
	scope: DianaRestrictionScope
	game: PermissionGameKey | null
	reason: string
	note: string | null
	expiresAt: string | null
	createdAt: string
	createdBy: number | null
}

/**
 * Loads all active (non-revoked, non-expired) restrictions for a user.
 */
export const getActiveUserRestrictions = (userId: number): Promise<ActiveUserRestriction[]> =>
	cached(`user_restr:${userId}`, RESTRICTION_TTL_MS, async () => {
		const [rows] = await db.execute<
			({
				id: number
				user: number
				scope: string
				game: string | null
				reason: string
				note: string | null
				expires_at: string | null
				created_at: string
				created_by: number | null
			} & Row)[]
		>(
			`SELECT id, "user", scope, game, reason, note, expires_at, created_at, created_by
			FROM diana_user_restrictions
			WHERE "user" = ?
				AND revoked_at IS NULL
				AND (expires_at IS NULL OR expires_at > NOW())
			ORDER BY id DESC`,
			[userId]
		)

		return rows.map(r => ({
			id: Number(r.id),
			user: Number(r.user),
			scope: String(r.scope) as DianaRestrictionScope,
			game: r.game ? (String(r.game) as PermissionGameKey) : null,
			reason: String(r.reason ?? ""),
			note: r.note ?? null,
			expiresAt: r.expires_at ?? null,
			createdAt: String(r.created_at),
			createdBy: r.created_by !== null && r.created_by !== undefined ? Number(r.created_by) : null
		}))
	})

export const invalidateUserRestrictions = (userId: number) => {
	invalidateCacheKey(`user_restr:${userId}`)
}

export const getBlockingWebRestriction = async (userId: number): Promise<ActiveUserRestriction | null> => {
	const list = await getActiveUserRestrictions(userId)
	return list.find(r => r.scope === "global" || r.scope === "web") ?? null
}

export const getActiveRestrictionForScope = async (
	userId: number,
	scope: DianaRestrictionScope,
	game?: PermissionGameKey | null
): Promise<ActiveUserRestriction | null> => {
	const list = await getActiveUserRestrictions(userId)
	for (const r of list) {
		if (r.scope === "global") return r
		if (r.scope !== scope) continue
		if (r.game === null) return r
		if (game && r.game === game) return r
	}
	return null
}

export const hasActiveRestriction = async (
	userId: number,
	scope: DianaRestrictionScope,
	game?: PermissionGameKey | null
): Promise<boolean> => (await getActiveRestrictionForScope(userId, scope, game)) !== null

export const formatRestrictionMessage = (r: ActiveUserRestriction): string => {
	const label = RESTRICTION_SCOPE_LABELS[r.scope]?.label ?? "Account Restricted"
	const parts = [label]
	if (r.reason.trim()) {
		parts.push(r.reason.trim())
	}
	if (r.expiresAt) {
		const dt = new Date(r.expiresAt)
		if (!Number.isNaN(dt.getTime())) {
			parts.push(`Expires ${dt.toISOString()}`)
		}
	}
	return parts.join(" - ")
}

/**
 * Hono middleware blocking requests when the authenticated user has an active
 * restriction matching `scope` (and optional `game`) or a `global` restriction.
 */
export const requireNoRestriction = (
	scope: DianaRestrictionScope,
	game?: PermissionGameKey
): MiddlewareHandler => {
	return async (c, next) => {
		const userId = c.payload?.userId
		if (!userId) {
			throw new HTTPException(401, { message: "Authentication required" })
		}
		const restriction = await getActiveRestrictionForScope(userId, scope, game)
		if (restriction) {
			throw new HTTPException(403, { message: formatRestrictionMessage(restriction) })
		}
		await next()
	}
}
