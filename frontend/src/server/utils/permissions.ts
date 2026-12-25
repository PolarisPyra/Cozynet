import { ALL_VERSIONS, type PermissionGameKey } from "@/app/shared/utils/permissions"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cached, invalidateCacheKey, invalidateCachePrefix, invalidateUserResponsePrefix } from "@/server/utils/cache"
import { hasUserCapability } from "@/server/utils/rbac"
import { getGameVersionNumbersDesc, getRetailTierVersion } from "@/server/utils/version-catalog"

const PERM_TTL_MS = 60 * 1000
const POLICY_TTL_MS = 10 * 1000

export interface ActiveVersionGrant {
	id: number
	game: string
	version: number
	effect: "allow" | "deny"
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
			const retailN1 = await getRetailTierVersion(game, "n-1")
			return {
				game,
				publicMaxInternalVersion: retailN1 ? retailN1.internalVersion : -1,
				publicMaxRomVersion: retailN1 ? retailN1.jpMaxRom : -1,
				enforceWebGate: true,
				enforceCabinetGate: true,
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
	invalidateCachePrefix("resp:mai2_static_music:")
	invalidateCachePrefix("resp:popn_static_music:")
	invalidateCachePrefix("resp:static_ongeki_cards:")
	invalidateUserResponsePrefix("userbox:")
}

/** Loads all active (non-expired) diana_version_permissions rules for a user. */
export const getUserVersionPermissions = (userId: number): Promise<ActiveVersionGrant[]> => {
	return cached(`ver_perm:${userId}`, PERM_TTL_MS, async () => {
		const [rows] = await db.execute<
			({
				id: number
				game: string
				version: number
				effect: string | null
				max_rom_version: number | null
				web_access: boolean
				game_access: boolean
				expires_at: string | null
			} & Row)[]
		>(
			`SELECT id, game, version, effect, max_rom_version, web_access, game_access, expires_at
			FROM diana_version_permissions
			WHERE "user" = ? AND (expires_at IS NULL OR expires_at > NOW())`,
			[userId]
		)
		return rows.map(r => ({
			id: Number(r.id),
			game: String(r.game),
			version: Number(r.version),
			effect: r.effect === "deny" ? "deny" : "allow",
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
	invalidateUserResponsePrefix(`userbox:${userId}:`)
	invalidateUserResponsePrefix(`popn_playlog:${userId}:`)
}

export interface PermittedWebVersions {
	allVersions: boolean
	versions: number[]
	denyAll: boolean
	deniedVersions: number[]
	publicMaxVersion: number
	enforceWebGate: boolean
}

/**
 * Evaluates a resolved `PermittedWebVersions` snapshot for a specific internal version.
 * Precedence: explicit deny > explicit allow / preview capability > public n-1 baseline.
 */
export const isVersionPermitted = (perm: PermittedWebVersions, version: number): boolean => {
	if (!Number.isInteger(version) || version < 0) return false
	if (perm.denyAll || perm.deniedVersions.includes(version)) return false
	if (!perm.enforceWebGate || version <= perm.publicMaxVersion) return true
	return perm.allVersions || perm.versions.includes(version)
}

/**
 * Checks whether the user has elevated web access for `(game, version)` while
 * honoring explicit `deny` overrides (which beat `versions.preview` and `allow`).
 */
export const hasGameVersionWebAccess = async (
	userId: number,
	game: PermissionGameKey,
	version?: number | null
): Promise<boolean> => {
	const grants = await getUserVersionPermissions(userId)

	// Explicit deny always takes precedence over preview role and allow grants
	const explicitlyDenied = grants.some(
		g =>
			g.game === game &&
			g.webAccess &&
			g.effect === "deny" &&
			(g.version === ALL_VERSIONS || (version !== undefined && version !== null && g.version === version))
	)
	if (explicitlyDenied) return false

	if (await hasUserCapability(userId, "versions.preview")) {
		return true
	}

	return grants.some(
		g =>
			g.game === game &&
			g.webAccess &&
			g.effect === "allow" &&
			(g.version === ALL_VERSIONS || version === undefined || version === null || g.version === version)
	)
}

/**
 * Decides whether `userId` is permitted to view/select `version` of `game` on the web.
 * Explicit `deny` rules override even the public n-1 baseline and `versions.preview`.
 */
export const isVersionAllowedForWeb = async (
	userId: number,
	game: PermissionGameKey,
	version: number
): Promise<boolean> => {
	if (!Number.isInteger(version) || version < 0) return false
	const perm = await getPermittedWebVersions(userId, game)
	return isVersionPermitted(perm, version)
}

/**
 * Returns the public cap plus explicit allow and deny web rules for `(userId, game)`.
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

	let denyAll = false
	const deniedSet = new Set<number>()
	let allowAll = false
	const allowedSet = new Set<number>()

	for (const g of grants) {
		if (g.game !== game || !g.webAccess) continue
		if (g.effect === "deny") {
			if (g.version === ALL_VERSIONS) {
				denyAll = true
			} else {
				deniedSet.add(g.version)
			}
		} else {
			if (g.version === ALL_VERSIONS) {
				allowAll = true
			} else {
				allowedSet.add(g.version)
			}
		}
	}

	const deniedVersions = [...deniedSet]
	if (denyAll) {
		return {
			allVersions: false,
			versions: [],
			denyAll: true,
			deniedVersions,
			publicMaxVersion: policy.publicMaxInternalVersion,
			enforceWebGate: policy.enforceWebGate
		}
	}

	if (!policy.enforceWebGate || hasPreview) {
		return {
			allVersions: true,
			versions: [],
			denyAll: false,
			deniedVersions,
			publicMaxVersion: policy.publicMaxInternalVersion,
			enforceWebGate: policy.enforceWebGate
		}
	}

	return {
		allVersions: allowAll,
		versions: [...allowedSet].filter(v => !deniedSet.has(v)),
		denyAll: false,
		deniedVersions,
		publicMaxVersion: policy.publicMaxInternalVersion,
		enforceWebGate: policy.enforceWebGate
	}
}

/**
 * Resolves the highest permitted pop'n music version for web viewing.
 * Returns -1 when all versions are explicitly denied for this user.
 */
export const getMaxAllowedPopnVersion = async (userId: number): Promise<number> => {
	const [perm, versionsDesc] = await Promise.all([
		getPermittedWebVersions(userId, "popn"),
		getGameVersionNumbersDesc("popn")
	])
	for (const version of versionsDesc) {
		if (isVersionPermitted(perm, version)) {
			return version
		}
	}
	return -1
}
