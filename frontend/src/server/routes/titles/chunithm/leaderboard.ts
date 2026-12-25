import { Hono } from "hono"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import { cachedJsonResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"
import type { Row } from "@/server/db"

const LEADERBOARD_TTL_MS = 15 * 1000

const ChunithmLeaderboardRoutes = new Hono().get("", async c => {
	try {
		const { versions } = c.payload
		const version = versions.chunithm_version

		return await cachedJsonResponse(
			c,
			`chuni_leaderboard:${version}`,
			LEADERBOARD_TTL_MS,
			async () => {
				const [results] = await db.execute<(DB.ChuniProfileData & Row)[]>(
					`SELECT
						cpd."user",
						cpd."playerRating",
						cpd."userName"
					FROM chuni_profile_data cpd
					WHERE cpd.version = ?
						AND NOT EXISTS (
							SELECT 1 FROM diana_user_restrictions r
							WHERE r."user" = cpd."user"
								AND r.revoked_at IS NULL
								AND (r.expires_at IS NULL OR r.expires_at > NOW())
								AND (r.scope = 'global' OR (r.scope = 'leaderboard' AND (r.game IS NULL OR r.game = 'chunithm')))
						)
					ORDER BY cpd."playerRating" DESC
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

export { ChunithmLeaderboardRoutes }
