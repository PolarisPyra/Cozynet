import { UserRole } from "@/app/shared/types"
import { type DianaCapability, hasAnyAdminCapability, isDianaCapability } from "@/app/shared/utils/rbac"
import { type Connection, type ResultHeader, type Row, db } from "@/server/db"
import { cached, invalidateCacheKey, invalidateUserResponsePrefix } from "@/server/utils/cache"

const RBAC_TTL_MS = 5 * 1000

type QueryExecutor = Pick<Connection, "execute">

export interface UserRbacState {
	roles: string[]
	maxRank: number
	capabilities: DianaCapability[]
}

export const loadUserRbacState = async (userId: number, conn: QueryExecutor = db): Promise<UserRbacState> => {
	const [roleRows] = await conn.execute<({ slug: string; rank: number } & Row)[]>(
		`SELECT r.slug, r.rank
		FROM diana_user_roles ur
		INNER JOIN diana_roles r ON r.id = ur.role_id
		WHERE ur."user" = ?
		  AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
		ORDER BY r.rank DESC, r.slug ASC`,
		[userId]
	)

	const [roleCapRows] = await conn.execute<({ capability: string } & Row)[]>(
		`SELECT DISTINCT rc.capability
		FROM diana_user_roles ur
		INNER JOIN diana_role_capabilities rc ON rc.role_id = ur.role_id
		WHERE ur."user" = ?
		  AND (ur.expires_at IS NULL OR ur.expires_at > NOW())`,
		[userId]
	)

	const [overrideRows] = await conn.execute<({ capability: string; effect: "allow" | "deny" } & Row)[]>(
		`SELECT capability, effect
		FROM diana_user_capability_overrides
		WHERE "user" = ?
		  AND (expires_at IS NULL OR expires_at > NOW())`,
		[userId]
	)

	const roles = roleRows.length > 0 ? roleRows.map(r => String(r.slug)) : ["member"]
	const maxRank = roleRows.reduce((max, r) => Math.max(max, Number(r.rank) || 0), 0)

	const capSet = new Set<DianaCapability>()
	for (const row of roleCapRows) {
		const cap = String(row.capability)
		if (isDianaCapability(cap)) capSet.add(cap)
	}
	for (const row of overrideRows) {
		const cap = String(row.capability)
		if (!isDianaCapability(cap)) continue
		if (row.effect === "allow") capSet.add(cap)
	}
	// Explicit deny overrides always win over any role or allow grant.
	for (const row of overrideRows) {
		const cap = String(row.capability)
		if (!isDianaCapability(cap)) continue
		if (row.effect === "deny") capSet.delete(cap)
	}

	return {
		roles,
		maxRank,
		capabilities: [...capSet].sort()
	}
}

export const getUserRbacState = (userId: number): Promise<UserRbacState> =>
	cached(`rbac:${userId}`, RBAC_TTL_MS, () => loadUserRbacState(userId))

export const hasUserCapability = async (userId: number, capability: DianaCapability): Promise<boolean> => {
	const state = await getUserRbacState(userId)
	return state.capabilities.includes(capability)
}

export const invalidateUserRbacCache = (userId: number) => {
	invalidateCacheKey(`rbac:${userId}`)
	invalidateCacheKey(`enforced_ver:${userId}`)
	invalidateUserResponsePrefix(`ongeki_cards:${userId}:`)
	invalidateUserResponsePrefix("userbox:")
}

/**
 * Mirrors RBAC state into legacy aime_user.permissions (2 for staff/admin, 1 for member)
 * so external scripts reading aime_user.permissions stay consistent.
 */
export const syncLegacyUserPermissions = async (conn: QueryExecutor, userId: number): Promise<number> => {
	const state = await loadUserRbacState(userId, conn)
	const legacyPerm = state.maxRank >= 80 || hasAnyAdminCapability(state.capabilities) ? UserRole.Admin : UserRole.User
	await conn.execute<ResultHeader>(`UPDATE aime_user SET permissions = ? WHERE id = ?`, [legacyPerm, userId])
	return legacyPerm
}

export const countActiveOwners = async (conn: QueryExecutor = db): Promise<number> => {
	const [rows] = await conn.execute<({ total: number } & Row)[]>(
		`SELECT COUNT(DISTINCT ur."user") AS total
		FROM diana_user_roles ur
		INNER JOIN diana_roles r ON r.id = ur.role_id
		INNER JOIN aime_user u ON u.id = ur."user"
		WHERE r.slug = 'owner'
		  AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
		  AND (u.suspend_expire_time IS NULL OR u.suspend_expire_time <= NOW())`
	)
	return Number(rows[0]?.total ?? 0)
}

export const canActorManageTarget = (
	actor: { userId: number; maxRank: number; capabilities: Set<DianaCapability> },
	targetUserId: number,
	targetMaxRank: number
): boolean => {
	if (actor.userId === targetUserId) return false
	if (actor.capabilities.has("roles.system.manage")) return true
	return actor.maxRank > targetMaxRank
}
