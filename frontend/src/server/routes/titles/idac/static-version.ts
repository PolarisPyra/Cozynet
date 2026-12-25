import { IDAC_PUBLIC_MAX_VERSION } from "@/app/shared/utils/idac"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cached, STATIC_TTL_MS } from "@/server/utils/cache"
import { getPermittedWebVersions, type PermittedWebVersions } from "@/server/utils/permissions"

export { IDAC_PUBLIC_MAX_VERSION }

export const isIdacVersionPermitted = (perm: PermittedWebVersions, version: number): boolean =>
	version <= perm.publicMaxVersion || perm.allVersions || perm.versions.includes(version)

export const getAvailableIdacStaticVersions = (): Promise<number[]> =>
	cached("idac:static-versions", STATIC_TTL_MS, async () => {
		const [carRows] = await db.execute<({ version: number } & Row)[]>(
			`SELECT DISTINCT version FROM cozynet_static_idac_car ORDER BY version DESC`
		)
		if (carRows.length > 0) {
			return carRows.map(r => Number(r.version))
		}

		const [itemRows] = await db.execute<({ version: number } & Row)[]>(
			`SELECT DISTINCT version FROM cozynet_static_idac_item ORDER BY version DESC`
		)
		return itemRows.map(r => Number(r.version))
	})

export const resolveIdacStaticVersion = async (
	perm: PermittedWebVersions,
	preferredVersion?: number | null
): Promise<number | null> => {
	const available = await getAvailableIdacStaticVersions()
	const permitted = available.filter(v => isIdacVersionPermitted(perm, v))
	if (typeof preferredVersion === "number" && preferredVersion >= 0 && permitted.includes(preferredVersion)) {
		return preferredVersion
	}
	return permitted[0] ?? null
}

export const resolveUserIdacVersion = async (
	userId: number,
	perm: PermittedWebVersions,
	jwtVersion?: number | null
): Promise<number | null> => {
	if (typeof jwtVersion === "number" && jwtVersion >= 0 && isIdacVersionPermitted(perm, jwtVersion)) {
		return jwtVersion
	}
	const [rows] = await db.execute<({ version: number } & Row)[]>(
		`SELECT DISTINCT version
		FROM idac_profile
		WHERE "user" = ?
		ORDER BY version DESC`,
		[userId]
	)
	const match = rows.map(r => Number(r.version)).find(v => isIdacVersionPermitted(perm, v))
	return match !== undefined ? match : null
}

export const resolveIdacContext = async (userId: number, jwtVersion?: number | null) => {
	const perm = await getPermittedWebVersions(userId, "idac")
	const userVersion = await resolveUserIdacVersion(userId, perm, jwtVersion)
	const staticVersion = await resolveIdacStaticVersion(perm, userVersion)
	return { perm, userVersion, staticVersion }
}
