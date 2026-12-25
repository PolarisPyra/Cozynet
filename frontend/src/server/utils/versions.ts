import { HTTPException } from "hono/http-exception"

import { DaphnisUserOptionVersionKey } from "@/app/shared/types"
import type { PermissionGameKey } from "@/app/shared/utils/permissions"
import { type Connection, type ResultHeader, type Row, db } from "@/server/db"
import { cached, invalidateCacheKey } from "@/server/utils/cache"
import { getPermittedWebVersions, isVersionAllowedForWeb } from "@/server/utils/permissions"

import type { GameVersions } from "../types/jwt"

type QueryExecutor = Pick<Connection, "execute">

const VERSION_CACHE_TTL_MS = 10 * 1000

const VERSION_KEY_TO_GAME: Record<DaphnisUserOptionVersionKey, PermissionGameKey> = {
	[DaphnisUserOptionVersionKey.Chunithm]: "chunithm",
	[DaphnisUserOptionVersionKey.Ongeki]: "ongeki",
	[DaphnisUserOptionVersionKey.MaimaiDX]: "maimaidx",
	[DaphnisUserOptionVersionKey.Idac]: "idac"
}

const getProfileVersionsForGame = async (
	userId: number,
	game: PermissionGameKey,
	conn: QueryExecutor
): Promise<number[]> => {
	switch (game) {
		case "chunithm": {
			const [rows] = await conn.execute<({ version: number } & Row)[]>(
				`SELECT DISTINCT version FROM chuni_profile_data WHERE "user" = ? ORDER BY version DESC`,
				[userId]
			)
			return rows.map(r => Number(r.version)).filter(Number.isFinite)
		}
		case "ongeki": {
			const [rows] = await conn.execute<({ version: number } & Row)[]>(
				`SELECT DISTINCT version FROM ongeki_profile_data WHERE "user" = ? ORDER BY version DESC`,
				[userId]
			)
			return rows.map(r => Number(r.version)).filter(Number.isFinite)
		}
		case "maimaidx": {
			const [rows] = await conn.execute<({ version: number } & Row)[]>(
				`SELECT DISTINCT version FROM mai2_profile_detail WHERE "user" = ? ORDER BY version DESC`,
				[userId]
			)
			return rows.map(r => Number(r.version)).filter(Number.isFinite)
		}
		case "idac": {
			const [rows] = await conn.execute<({ version: number } & Row)[]>(
				`SELECT DISTINCT version FROM idac_profile WHERE "user" = ? ORDER BY version DESC`,
				[userId]
			)
			return rows.map(r => Number(r.version)).filter(Number.isFinite)
		}
		default:
			return []
	}
}

export const getPermittedProfileVersions = async (
	userId: number,
	game: PermissionGameKey,
	conn: QueryExecutor = db
): Promise<number[]> => {
	const [versions, perm] = await Promise.all([
		getProfileVersionsForGame(userId, game, conn),
		getPermittedWebVersions(userId, game)
	])
	if (perm.allVersions) return versions
	return versions.filter(v => v <= perm.publicMaxVersion || perm.versions.includes(v))
}

const getHighestPermittedVersion = async (
	userId: number,
	game: PermissionGameKey,
	conn: QueryExecutor
): Promise<number> => {
	const permitted = await getPermittedProfileVersions(userId, game, conn)
	return permitted[0] ?? -1
}

export const invalidateUserGameVersionsCache = (userId: number) => {
	invalidateCacheKey(`enforced_ver:${userId}`)
}

export const setUserGameVersion = async (
	userId: number,
	game: PermissionGameKey,
	version: number,
	conn: QueryExecutor = db
): Promise<void> => {
	await conn.execute<ResultHeader>(
		`INSERT INTO diana_user_game_versions ("user", game, selected_version, updated_at)
		VALUES (?, ?, ?, NOW())
		ON CONFLICT ("user", game) DO UPDATE SET
			selected_version = EXCLUDED.selected_version,
			updated_at = NOW()`,
		[userId, game, version]
	)
	invalidateUserGameVersionsCache(userId)
}

/**
 * Retrieves the set of user game versions from diana_user_game_versions,
 * initializing missing rows and enforcing each game's public n-1 policy +
 * preview role + diana_version_permissions grants.
 */
export const getUserGameVersions = async (userId: number, conn: QueryExecutor = db): Promise<GameVersions> => {
	try {
		const [rows] = await conn.execute<({ game: string; selected_version: number } & Row)[]>(
			`SELECT game, selected_version
			FROM diana_user_game_versions
			WHERE "user" = ?`,
			[userId]
		)

		const stored = new Map<string, number>()
		for (const row of rows) {
			const parsed = Number(row.selected_version)
			if (Number.isFinite(parsed)) {
				stored.set(String(row.game), parsed)
			}
		}

		const result = {} as GameVersions
		const entries = Object.entries(VERSION_KEY_TO_GAME) as [DaphnisUserOptionVersionKey, PermissionGameKey][]

		for (const [versionKey, game] of entries) {
			let selected = stored.get(game)
			if (selected === undefined) {
				selected = await getHighestPermittedVersion(userId, game, conn)
				await conn.execute<ResultHeader>(
					`INSERT INTO diana_user_game_versions ("user", game, selected_version, updated_at)
					VALUES (?, ?, ?, NOW())
					ON CONFLICT ("user", game) DO NOTHING`,
					[userId, game, selected]
				)
			} else if (selected >= 0 && !(await isVersionAllowedForWeb(userId, game, selected))) {
				selected = await getHighestPermittedVersion(userId, game, conn)
			}
			result[versionKey] = selected
		}

		return result
	} catch (cause) {
		throw new HTTPException(500, {
			message: "Failed to get game versions",
			cause
		})
	}
}

/**
 * Short-TTL cached wrapper used by jwtPayloadMiddleware so every request sees
 * enforced game versions even if a grant or preview role was revoked mid-session.
 */
export const getEnforcedUserGameVersions = (userId: number): Promise<GameVersions> =>
	cached(`enforced_ver:${userId}`, VERSION_CACHE_TTL_MS, () => getUserGameVersions(userId, db))
