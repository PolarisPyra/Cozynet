import { Hono } from "hono"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import { cachedJsonResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import type { Row } from "@/server/db"

const LEADERBOARD_TTL_MS = 15 * 1000

const OngekiLeaderboardRoutes = new Hono().get("", async c => {
	try {
		const { versions } = c.payload
		const version = versions.ongeki_version

		return await cachedJsonResponse(
			c,
			`ongeki_leaderboard:${version}`,
			LEADERBOARD_TTL_MS,
			async () => {
				const [results] = await db.execute<(DB.OngekiProfileData & Row)[]>(
					`SELECT
						opd."user",
						opd."playerRating",
						opd."userName",
						opd."newPlayerRating"
					FROM ongeki_profile_data opd
					WHERE opd.version = ?
						AND NOT EXISTS (
							SELECT 1 FROM diana_user_restrictions r
							WHERE r."user" = opd."user"
								AND r.revoked_at IS NULL
								AND (r.expires_at IS NULL OR r.expires_at > NOW())
								AND (r.scope = 'global' OR (r.scope = 'leaderboard' AND (r.game IS NULL OR r.game = 'ongeki')))
						)
					ORDER BY COALESCE(opd."newPlayerRating", opd."playerRating") DESC
					LIMIT 500`,
					[version]
				)
				return results
			},
			"private, no-cache"
		)
	} catch (error) {
		throw rethrowWithMessage("Failed to get leaderboard", error)
	}
})

export { OngekiLeaderboardRoutes }
