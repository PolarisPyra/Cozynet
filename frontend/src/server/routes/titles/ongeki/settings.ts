import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { db } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { signAndSetCookie } from "@/server/utils/cookie"
import { rethrowWithMessage } from "@/server/utils/error"
import { getUserGameVersions } from "@/server/utils/versions"
import { DB, DaphnisUserOptionKey } from "@/app/shared/types"
import type { ResultHeader, Row } from "@/server/db"

interface VersionResponse {
	version: string
}

interface VersionsResponse {
	versions: number[]
}

interface VersionResult {
	value: string
}

interface VersionEntry {
	version: number
}

const OngekiSettingsRoutes = new Hono()

	.get("get", async (c): Promise<Response> => {
		try {
			const userId = c.payload.userId

			const [results] = await db.execute<(VersionResult & Row)[]>(
				`SELECT value
       FROM cozynet_user_option
       WHERE "user" = ? AND "key" = ?`,
				[userId, DaphnisUserOptionKey.OngekiVersion]
			)

			return c.json({
				version: results[0]?.value ?? "No version"
			} as VersionResponse)
		} catch (error) {
			throw rethrowWithMessage("Failed to get Ongeki version", error)
		}
	})
	.post(
		"update",
		validateJson(
			z.object({
				version: z.number().int().min(1).max(99)
			})
		),
		async c => {
			const conn = await db.getConnection()
			try {
				await conn.beginTransaction()

				const { userId, aimeCardId } = c.payload
				const { version } = c.req.valid("json")

				const [profileRows] = await conn.execute<Row[]>(
					`SELECT 1 FROM ongeki_profile_data WHERE "user" = ? AND version = ? LIMIT 1`,
					[userId, version]
				)
				if (profileRows.length === 0) {
					throw new HTTPException(400, { message: "Invalid or unavailable Ongeki version" })
				}

				const [result] = await conn.execute<ResultHeader>(
					`
        UPDATE cozynet_user_option
        SET value = ?
        WHERE "user" = ? AND "key" = ?
        `,
					[version, userId, DaphnisUserOptionKey.OngekiVersion]
				)
				if (result.affectedRows === 0) {
					throw new HTTPException(404)
				}

				// Gotta update the cookie now that the version has changed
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

			const [versions] = await db.execute<(VersionEntry & Row)[]>(
				`SELECT DISTINCT version
       FROM ongeki_profile_data
       WHERE "user" = ?
       ORDER BY version DESC`,
				[userId]
			)

			return c.json({
				versions: versions.map(v => v.version)
			} as VersionsResponse)
		} catch (error) {
			throw rethrowWithMessage("Failed to get Ongeki versions", error)
		}
	})

export { OngekiSettingsRoutes }
