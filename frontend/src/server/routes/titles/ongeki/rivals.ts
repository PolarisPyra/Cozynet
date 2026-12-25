import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { db } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { rethrowWithMessage } from "@/server/utils/error"
import { requireNoRestriction } from "@/server/utils/restrictions"
import type { ResultHeader, Row } from "@/server/db"

const INT32_MAX = 2_147_483_647
const MAX_RIVALS = 20

const OngekiRivalsRoutes = new Hono()
	.post(
		"add",
		requireNoRestriction("rivals", "ongeki"),
		validateJson(
			z.object({
				rivalUserId: z.number().int().positive().max(INT32_MAX)
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.ongeki_version
				const { rivalUserId } = c.req.valid("json")

				if (rivalUserId === userId) {
					throw new HTTPException(400, { message: "Cannot add yourself as a rival" })
				}

				const [targetProfile] = await db.execute<Row[]>(
					`SELECT 1 FROM ongeki_profile_data WHERE "user" = ? AND version = ? LIMIT 1`,
					[rivalUserId, version]
				)
				if (targetProfile.length === 0) {
					throw new HTTPException(404, { message: "Rival not found" })
				}

				const [countRows] = await db.execute<({ count: number } & Row)[]>(
					`SELECT COUNT(*) AS count FROM ongeki_profile_rival WHERE "user" = ?`,
					[userId]
				)
				if ((countRows[0]?.count ?? 0) >= MAX_RIVALS) {
					throw new HTTPException(400, { message: `Maximum of ${MAX_RIVALS} rivals reached` })
				}

				const [results] = await db.execute<ResultHeader>(
					`
						INSERT INTO ongeki_profile_rival ("user", "rivalUserId")
						VALUES (?, ?)
						ON CONFLICT DO NOTHING
					`,
					[userId, rivalUserId]
				)
				return c.json(results)
			} catch (error) {
				throw rethrowWithMessage("Failed to add rival", error)
			}
		}
	)

	.post(
		"remove",
		requireNoRestriction("rivals", "ongeki"),
		validateJson(
			z.object({
				rivalUserId: z.number().int().positive().max(INT32_MAX)
			})
		),
		async c => {
			try {
				const userId = c.payload.userId
				const { rivalUserId } = c.req.valid("json")

				const [results] = await db.execute<ResultHeader>(
					`
						DELETE FROM ongeki_profile_rival
         				WHERE "user" = ? AND "rivalUserId" = ?
					`,
					[userId, rivalUserId]
				)
				return c.json(results)
			} catch (error) {
				throw rethrowWithMessage("Failed to remove rival", error)
			}
		}
	)

	.get("all", async c => {
		try {
			const userId = c.payload.userId

			const [results] = await db.execute<({ rivalUserId: number } & Row)[]>(
				`
					SELECT "rivalUserId"
         			FROM ongeki_profile_rival
         			WHERE "user" = ?
				`,
				[userId]
			)

			return c.json(results.map(row => row.rivalUserId))
		} catch (error) {
			throw rethrowWithMessage("Failed to get rivals", error)
		}
	})

	.get("mutual", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.ongeki_version

			const [results] = await db.execute<({ rivalId: number; isMutual: number } & Row)[]>(
				`
					SELECT
						r1."rivalUserId" AS "rivalId",
						CASE
							WHEN EXISTS (
							SELECT 1
							FROM ongeki_profile_rival AS r2
							WHERE r2."user" = r1."rivalUserId"
								AND r2."rivalUserId" = r1."user"
							) THEN 1
							ELSE 0
						END AS "isMutual"
					FROM ongeki_profile_rival AS r1
					WHERE r1."user" = ?
						AND EXISTS (
							SELECT 1
							FROM ongeki_profile_data AS opd
							WHERE opd."user" = r1."rivalUserId"
								AND opd.version = ?
						)
				`,
				[userId, version]
			)

			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to get mutual rivals", error)
		}
	})

	.get("userlookup", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.ongeki_version

			const [results] = await db.execute<({ id: number; username: string } & Row)[]>(
				`
					SELECT
          				"user" AS id,
          				"userName" AS username
         			FROM ongeki_profile_data
         			WHERE version = ?
         			AND "user" != ?
         			ORDER BY "user" ASC
         			LIMIT 500
				`,
				[version, userId]
			)

			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to get Aime users", error)
		}
	})

	.get("count", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.ongeki_version

			const [result] = await db.execute<({ rivalCount: number } & Row)[]>(
				`SELECT COUNT(*) AS "rivalCount"
         FROM ongeki_profile_rival AS opr
         WHERE opr."user" = ?
         	AND EXISTS (
         		SELECT 1
         		FROM ongeki_profile_data AS opd
         		WHERE opd."user" = opr."rivalUserId"
         			AND opd.version = ?
         	)`,
				[userId, version]
			)

			return c.json(result[0].rivalCount)
		} catch (error) {
			throw rethrowWithMessage("Failed to get rival count", error)
		}
	})

export { OngekiRivalsRoutes }
