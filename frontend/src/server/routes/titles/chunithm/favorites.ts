import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { db } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { hasGameVersionWebAccess } from "@/server/utils/permissions"
import { rethrowWithMessage } from "@/server/utils/error"
import { DB } from "@/app/shared/types"
import type { ResultHeader, Row } from "@/server/db"

const INT32_MAX = 2_147_483_647
const MAX_FAVORITES = 200

const FavoriteRequestSchema = z
	.object({
		favId: z.number().int().positive().max(INT32_MAX),
		version: z.number().int().min(0).max(99).optional(),
		favKind: z.number().int().min(1).max(10).optional()
	})
	.strict()

const FavoritesRoutes = new Hono()

	.post("add", validateJson(FavoriteRequestSchema), async c => {
		try {
			const { userId, versions } = c.payload
			const { favId } = c.req.valid("json")

			const version = versions.chunithm_version
			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)

			const [songRows] = await db.execute<Row[]>(
				`SELECT 1
				FROM chuni_static_music m
				LEFT JOIN chuni_static_opts o ON m.opt = o.id
				WHERE m."songId" = ?
					AND m.version <= ?
					AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
				LIMIT 1`,
				[favId, version, allowed]
			)
			if (songRows.length === 0) {
				throw new HTTPException(404, { message: "Song not found" })
			}

			const [countRows] = await db.execute<({ count: number } & Row)[]>(
				`SELECT COUNT(*) AS count
				FROM chuni_item_favorite
				WHERE "user" = ? AND version = ? AND "favKind" = 1`,
				[userId, version]
			)
			if ((countRows[0]?.count ?? 0) >= MAX_FAVORITES) {
				throw new HTTPException(400, { message: `Maximum of ${MAX_FAVORITES} favorites reached` })
			}

			const [insert] = await db.execute<ResultHeader>(
				`INSERT INTO chuni_item_favorite ("user", version, "favId", "favKind")
				VALUES (?, ?, ?, 1)
				ON CONFLICT DO NOTHING`,
				[userId, version, favId]
			)

			return c.json(insert)
		} catch (error) {
			throw rethrowWithMessage("Failed to add favorite", error)
		}
	})

	.post("remove", validateJson(FavoriteRequestSchema), async c => {
		try {
			const { userId, versions } = c.payload
			const { favId } = c.req.valid("json")

			const version = versions.chunithm_version

			const [result] = await db.execute<ResultHeader>(
				`DELETE FROM chuni_item_favorite
				WHERE "user" = ? AND version = ? AND "favId" = ? AND "favKind" = 1`,
				[userId, version, favId]
			)

			return c.json(result)
		} catch (error) {
			throw rethrowWithMessage("Failed to remove favorite", error)
		}
	})

	.get("all", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version

			const [results] = await db.execute<(DB.ChuniItemFavorite & Row)[]>(
				`SELECT "favId" FROM chuni_item_favorite
         WHERE "user" = ? AND version = ? AND "favKind" = 1
         LIMIT ?`,
				[userId, version, MAX_FAVORITES]
			)

			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to get favorites", error)
		}
	})

export { FavoritesRoutes }
