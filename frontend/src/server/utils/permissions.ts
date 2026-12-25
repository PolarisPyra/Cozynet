import { ALL_VERSIONS, type PermissionGameKey } from "@/app/shared/utils/permissions"
import { DEFAULT_GAME_VERSION_POLICIES } from "@/app/shared/utils/rbac"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cached, invalidateCacheKey, invalidateCachePrefix, invalidateUserResponsePrefix } from "@/server/utils/cache"
import { hasUserCapability } from "@/server/utils/rbac"

const PERM_TTL_MS = 60 * 1000
const POLICY_TTL_MS = 10 * 1000

export interface ActiveVersionGrant {
	id: number
	game: string
	version: number
	maxRomVersion: number | null
	webAccess: boolean
	gameAccess: boolean
	expiresAt: string | null
}

export interface GameVersionPolicy {
	game: PermissionGameKey
	publicMaxInternalVersion: number
	publicMaxRomVersion: number
	enforceWebGate: boolean
	enforceCabinetGate: boolean
	updatedBy: number | null
	updatedAt: string | null
}

export const getGameVersionPolicy = (game: PermissionGameKey): Promise<GameVersionPolicy> =>
	cached(`ver_policy:${game}`, POLICY_TTL_MS, async () => {
		const def = DEFAULT_GAME_VERSION_POLICIES[game]
		const [rows] = await db.execute<
			({
				game: string
				public_max_internal_version: number
				public_max_rom_version: number
				enforce_web_gate: boolean
				enforce_cabinet_gate: boolean
				updated_by: number | null
				updated_at: string | null
			} & Row)[]
		>(
			`SELECT
				game,
				public_max_internal_version,
				public_max_rom_version,
				enforce_web_gate,
				enforce_cabinet_gate,
				updated_by,
				updated_at
			FROM diana_game_version_policy
			WHERE game = ?
			LIMIT 1`,
			[game]
		)
		const r = rows[0]
		if (!r) {
			return {
				game,
				publicMaxInternalVersion: def.publicMaxInternalVersion,
				publicMaxRomVersion: def.publicMaxRomVersion,
				enforceWebGate: def.enforceWebGate,
				enforceCabinetGate: def.enforceCabinetGate,
				updatedBy: null,
				updatedAt: null
			}
		}
		return {
			game,
			publicMaxInternalVersion: Number(r.public_max_internal_version),
			publicMaxRomVersion: Number(r.public_max_rom_version),
			enforceWebGate: Boolean(r.enforce_web_gate),
			enforceCabinetGate: Boolean(r.enforce_cabinet_gate),
			updatedBy: r.updated_by !== null && r.updated_by !== undefined ? Number(r.updated_by) : null,
			updatedAt: r.updated_at ?? null
		}
	})

export const invalidateGameVersionPolicyCache = (game?: PermissionGameKey) => {
	if (game) {
		invalidateCacheKey(`ver_policy:${game}`)
	} else {
		invalidateCachePrefix("ver_policy:")
	}
	invalidateCachePrefix("enforced_ver:")
	invalidateUserResponsePrefix("userbox:")
}

/** Loads all active (non-expired) diana_version_permissions grants for a user. */
export const getUserVersionPermissions = (userId: number): Promise<ActiveVersionGrant[]> => {
	return cached(`ver_perm:${userId}`, PERM_TTL_MS, async () => {
		const [rows] = await db.execute<
			({
				id: number
				game: string
				version: number
				max_rom_version: number | null
				web_access: boolean
				game_access: boolean
				expires_at: string | null
			} & Row)[]
		>(
			`SELECT id, game, version, max_rom_version, web_access, game_access, expires_at
			FROM diana_version_permissions
			WHERE "user" = ? AND (expires_at IS NULL OR expires_at > NOW())`,
			[userId]
		)
		return rows.map(r => ({
			id: Number(r.id),
			game: String(r.game),
			version: Number(r.version),
			maxRomVersion:
				r.max_rom_version !== null && r.max_rom_version !== undefined ? Number(r.max_rom_version) : null,
			webAccess: Boolean(r.web_access),
			gameAccess: Boolean(r.game_access),
			expiresAt: r.expires_at ?? null
		}))
	})
}

export const invalidateVersionPermissions = (userId: number) => {
	invalidateCacheKey(`ver_perm:${userId}`)
	invalidateCacheKey(`enforced_ver:${userId}`)
	invalidateUserResponsePrefix(`ongeki_cards:${userId}:`)
	invalidateUserResponsePrefix("userbox:")
}

/**
 * Checks whether the user holds preview (`versions.preview`) access or an active
 * `web_access` grant in `diana_version_permissions` matching `(game, version)`.
 *
 * When `version` is omitted or null/undefined, either `versions.preview` or any
 * active `web_access` grant for that game satisfies the check.
 */
export const hasGameVersionWebAccess = async (
	userId: number,
	game: PermissionGameKey,
	version?: number | null
): Promise<boolean> => {
	if (await hasUserCapability(userId, "versions.preview")) {
		return true
	}
	const grants = await getUserVersionPermissions(userId)
	return grants.some(
		g =>
			g.game === game &&
			g.webAccess &&
			(g.version === ALL_VERSIONS || version === undefined || version === null || g.version === version)
	)
}

/**
 * Decides whether `userId` is permitted to view/select `version` of `game` on the web,
 * enforcing the game's public n-1 baseline (`diana_game_version_policy`), the
 * `versions.preview` role capability, and explicit `diana_version_permissions` grants.
 */
export const isVersionAllowedForWeb = async (
	userId: number,
	game: PermissionGameKey,
	version: number
): Promise<boolean> => {
	if (!Number.isInteger(version) || version < 0) return false
	const policy = await getGameVersionPolicy(game)
	if (!policy.enforceWebGate || version <= policy.publicMaxInternalVersion) {
		return true
	}
	return hasGameVersionWebAccess(userId, game, version)
}

export interface PermittedWebVersions {
	allVersions: boolean
	versions: number[]
	publicMaxVersion: number
	enforceWebGate: boolean
}

/**
 * Returns the public cap and any elevated web version grants for `(userId, game)`.
 */
export const getPermittedWebVersions = async (
	userId: number,
	game: PermissionGameKey
): Promise<PermittedWebVersions> => {
	const [policy, hasPreview, grants] = await Promise.all([
		getGameVersionPolicy(game),
		hasUserCapability(userId, "versions.preview"),
		getUserVersionPermissions(userId)
	])

	if (!policy.enforceWebGate || hasPreview) {
		return {
			allVersions: true,
			versions: [],
			publicMaxVersion: policy.publicMaxInternalVersion,
			enforceWebGate: policy.enforceWebGate
		}
	}

	let allVersions = false
	const versionSet = new Set<number>()
	for (const g of grants) {
		if (g.game !== game || !g.webAccess) continue
		if (g.version === ALL_VERSIONS) {
			allVersions = true
		} else {
			versionSet.add(g.version)
		}
	}
	return {
		allVersions,
		versions: [...versionSet],
		publicMaxVersion: policy.publicMaxInternalVersion,
		enforceWebGate: policy.enforceWebGate
	}
}
