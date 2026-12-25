import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cached, STATIC_TTL_MS } from "@/server/utils/cache"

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

export const resolveIdacStaticVersion = async (preferredVersion?: number | null): Promise<number> => {
	const available = await getAvailableIdacStaticVersions()
	if (typeof preferredVersion === "number" && preferredVersion >= 0 && available.includes(preferredVersion)) {
		return preferredVersion
	}
	return available[0] ?? 5
}

export const resolveUserIdacVersion = async (
	userId: number,
	jwtVersion?: number | null
): Promise<number | null> => {
	if (typeof jwtVersion === "number" && jwtVersion >= 0) {
		return jwtVersion
	}
	const [rows] = await db.execute<({ version: number | null } & Row)[]>(
		`SELECT MAX(version) AS version FROM idac_profile WHERE "user" = ?`,
		[userId]
	)
	const version = rows[0]?.version
	return version !== null && version !== undefined ? Number(version) : null
}
