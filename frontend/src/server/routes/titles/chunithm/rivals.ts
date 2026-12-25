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

const RivalsRoutes = new Hono()

	.post(
		"add",
		requireNoRestriction("rivals", "chunithm"),
		validateJson(
			z.object({
				favId: z.number().int().positive().max(INT32_MAX)
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version

				const { favId } = c.req.valid("json")

				if (favId === userId) {
					throw new HTTPException(400, { message: "Cannot add yourself as a rival" })
				}

				const [targetProfile] = await db.execute<Row[]>(
					`SELECT 1 FROM chuni_profile_data WHERE "user" = ? AND version = ? LIMIT 1`,
					[favId, version]
				)
				if (targetProfile.length === 0) {
					throw new HTTPException(404, { message: "Rival not found" })
				}

				const [countRows] = await db.execute<({ count: number } & Row)[]>(
					`SELECT COUNT(*) AS count
					FROM chuni_item_favorite
					WHERE "user" = ? AND version = ? AND "favKind" = 2`,
					[userId, version]
				)
				if ((countRows[0]?.count ?? 0) >= MAX_RIVALS) {
					throw new HTTPException(400, { message: `Maximum of ${MAX_RIVALS} rivals reached` })
				}

				const [results] = await db.execute<ResultHeader>(
					`
						INSERT INTO chuni_item_favorite ("user", version, "favId", "favKind")
       					VALUES (?, ?, ?, 2)
						ON CONFLICT DO NOTHING
					`,
					[userId, version, favId]
				)

				return c.json(results)
			} catch (error) {
				throw rethrowWithMessage("Failed to add rival", error)
			}
		}
	)

	.post(
		"remove",
		requireNoRestriction("rivals", "chunithm"),
		validateJson(
			z.object({
				favId: z.number().int().positive().max(INT32_MAX)
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version

				const { favId } = c.req.valid("json")

				const [results] = await db.execute<ResultHeader>(
					`
						DELETE FROM chuni_item_favorite
       					WHERE "user" = ?
						  AND version = ?
						  AND "favId" = ?
						  AND "favKind" = 2
					`,
					[userId, version, favId]
				)

				return c.json(results)
			} catch (error) {
				throw rethrowWithMessage("Failed to remove rival", error)
			}
		}
	)

	.get("all", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version

			const [results] = await db.execute<({ favId: number } & Row)[]>(
				`
					SELECT "favId"
			        FROM chuni_item_favorite
       			    WHERE "user" = ?
					  AND version = ?
					  AND "favKind" = 2
				`,
				[userId, version]
			)

			return c.json(results.map(r => r.favId))
		} catch (error) {
			throw rethrowWithMessage("Failed to get rivals", error)
		}
	})

	.get("mutual", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version

			const [results] = await db.execute<({ rivalId: number; isMutual: number } & Row)[]>(
				`
					SELECT
						f1."favId" AS "rivalId",
						CASE
							WHEN EXISTS (
								SELECT 1
								FROM chuni_item_favorite AS f2
								WHERE f2."user" = f1."favId"
									AND f2."favId" = f1."user"
									AND f2.version = f1.version
									AND f2."favKind" = 2
							) THEN 1
							ELSE 0
						END AS "isMutual"
					FROM chuni_item_favorite AS f1
					WHERE f1."user" = ?
					  AND f1.version = ?
					  AND f1."favKind" = 2
					  AND EXISTS (
					    SELECT 1
					    FROM chuni_profile_data AS cpd
					    WHERE cpd."user" = f1."favId"
					      AND cpd.version = ?
					  )
				`,
				[userId, version, version]
			)

			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to get mutual rivals", error)
		}
	})

	.get("userlookup", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version

			const [results] = await db.execute<({ id: number; username: string } & Row)[]>(
				`
					SELECT
						"user" AS id,
						"userName" AS username
					FROM chuni_profile_data
					WHERE version = ?
					AND "user" != ?
					ORDER BY "user" ASC
					LIMIT 500
				`,
				[version, userId]
			)

			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to get user lookup", error)
		}
	})

	.get("count", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version

			const [result] = await db.execute<({ rivalCount: number } & Row)[]>(
				`
					SELECT COUNT(*) AS "rivalCount"
					FROM chuni_item_favorite AS cif
					WHERE cif."user" = ?
					  AND cif.version = ?
					  AND cif."favKind" = 2
					  AND EXISTS (
					    SELECT 1
					    FROM chuni_profile_data AS cpd
					    WHERE cpd."user" = cif."favId"
					      AND cpd.version = ?
					  )
				`,
				[userId, version, version]
			)

			return c.json(result[0].rivalCount)
		} catch (error) {
			throw rethrowWithMessage("Failed to count rivals", error)
		}
	})

export { RivalsRoutes }
