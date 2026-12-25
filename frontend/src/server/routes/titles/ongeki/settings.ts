import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { signAndSetCookie } from "@/server/utils/cookie"
import { rethrowWithMessage } from "@/server/utils/error"
import { isVersionAllowedForWeb } from "@/server/utils/permissions"
import { getPermittedProfileVersions, getUserGameVersions, setUserGameVersion } from "@/server/utils/versions"

interface VersionResponse {
	version: string
}

interface VersionsResponse {
	versions: number[]
}

const OngekiSettingsRoutes = new Hono()
	.get("get", async (c): Promise<Response> => {
		try {
			const version = c.payload.versions?.ongeki_version
			return c.json({
				version: version !== undefined && version >= 0 ? String(version) : "No version"
			} as VersionResponse)
		} catch (error) {
			throw rethrowWithMessage("Failed to get Ongeki version", error)
		}
	})
	.post(
		"update",
		validateJson(
			z
				.object({
					version: z.number().int().min(0).max(99)
				})
				.strict()
		),
		async c => {
			const conn = await db.getConnection()
			try {
				await conn.beginTransaction()

				const { userId, aimeCardId } = c.payload
				const { version } = c.req.valid("json")

				if (!(await isVersionAllowedForWeb(userId, "ongeki", version))) {
					throw new HTTPException(403, { message: "This Ongeki version is not available for your account" })
				}

				const [profileRows] = await conn.execute<Row[]>(
					`SELECT 1 FROM ongeki_profile_data WHERE "user" = ? AND version = ? LIMIT 1`,
					[userId, version]
				)
				if (profileRows.length === 0) {
					throw new HTTPException(400, { message: "Invalid or unavailable Ongeki version" })
				}

				await setUserGameVersion(userId, "ongeki", version, conn)

				const [users] = await conn.execute<(DB.AimeUser & Row)[]>("SELECT * FROM aime_user WHERE id = ?", [
					userId
				])
				const user = users[0]
				if (!user) {
					throw new HTTPException(404)
				}

				let card: (DB.AimeCard & Row) | undefined
				if (aimeCardId) {
					const [cards] = await conn.execute<(DB.AimeCard & Row)[]>(
						`SELECT * FROM aime_card WHERE access_code = ? AND "user" = ?`,
						[aimeCardId, userId]
					)
					card = cards[0]
				}
				if (!card) {
					const [fallbackCards] = await conn.execute<(DB.AimeCard & Row)[]>(
						`SELECT * FROM aime_card WHERE "user" = ? ORDER BY id ASC LIMIT 1`,
						[userId]
					)
					card = fallbackCards[0]
				}

				const versions = await getUserGameVersions(userId, conn)
				const cookieResult = await signAndSetCookie(c, user, card, versions)

				await conn.commit()
				return c.json(cookieResult)
			} catch (error) {
				await conn.rollback()
				throw rethrowWithMessage("Failed to update settings", error)
			} finally {
				conn.release()
			}
		}
	)
	.get("versions", async (c): Promise<Response> => {
		try {
			const userId = c.payload.userId
			const versions = await getPermittedProfileVersions(userId, "ongeki")
			return c.json({ versions } as VersionsResponse)
		} catch (error) {
			throw rethrowWithMessage("Failed to get Ongeki versions", error)
		}
	})

export { OngekiSettingsRoutes }
