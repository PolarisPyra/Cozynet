import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { db } from "@/server/db"
import { validateJson, validateParams } from "@/server/middleware/validator"
import {
	STATIC_TTL_MS,
	cached,
	cachedUserJsonResponse,
	invalidateUserResponsePrefix
} from "@/server/utils/cache"
import { hasGameVersionWebAccess } from "@/server/utils/permissions"
import { rethrowWithMessage } from "@/server/utils/error"
import type { ResultHeader, Row } from "@/server/db"

interface StaticMapicon {
	mapiconId: number
	imagePath: string
	label: string
}

interface StaticMapiconCatalog {
	items: StaticMapicon[]
	byId: Map<number, StaticMapicon>
}

const INT32_MAX = 2_147_483_647
const boundedIdParam = z
	.string()
	.regex(/^\d{1,10}$/)
	.transform(Number)
	.refine(n => Number.isSafeInteger(n) && n >= 0 && n <= INT32_MAX, {
		message: "Invalid mapicon ID"
	})

const USERBOX_TTL_MS = 60 * 1000

const getStaticMapiconCatalog = (version: number, allowed: boolean): Promise<StaticMapiconCatalog> =>
	cached(`static_chuni_mapicon:${version}:${allowed}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(StaticMapicon & Row)[]>(
			`WITH latest AS (
				SELECT DISTINCT ON ("mapIconId")
					"mapIconId" AS "mapiconId",
					"imagePath",
					name AS label,
					opt
				FROM cozynet_static_chuni_map_icon
				WHERE version <= ?
				ORDER BY "mapIconId" DESC, version DESC
			)
			SELECT
				l."mapiconId",
				l."imagePath",
				l.label
			FROM latest l
			LEFT JOIN chuni_static_opts cso ON l.opt = cso.id
			WHERE (?::boolean OR cso."isEnable" = true OR cso.name IS NULL)
			ORDER BY l."mapiconId" DESC`,
			[version, allowed]
		)
		const byId = new Map<number, StaticMapicon>()
		for (const row of rows) byId.set(row.mapiconId, row)
		return { items: rows, byId }
	})

async function getCurrentMapicon(userId: number, version: number, allowed: boolean) {
	const [[profileRows], catalog] = await Promise.all([
		db.execute<({ mapIconId: number | null } & Row)[]>(
			`SELECT "mapIconId" FROM chuni_profile_data WHERE "user" = ? AND version = ?`,
			[userId, version]
		),
		getStaticMapiconCatalog(version, allowed)
	])
	const mapIconId = profileRows[0]?.mapIconId
	if (mapIconId == null) return null
	const item = catalog.byId.get(mapIconId)
	if (!item) return null

	const [owned] = await db.execute<Row[]>(
		`SELECT 1 FROM chuni_item_item WHERE "user" = ? AND "itemId" = ? AND "itemKind" = 8`,
		[userId, mapIconId]
	)
	return {
		mapiconId: item.mapiconId,
		imagePath: item.imagePath,
		label: item.label,
		locked: owned.length === 0
	}
}

const routes = new Hono()
	.get("", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)

			return await cachedUserJsonResponse(
				c,
				`userbox:${userId}:chuni_mapicon:${version}:${allowed}:current`,
				USERBOX_TTL_MS,
				() => getCurrentMapicon(userId, version, allowed)
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get current mapicon", error)
		}
	})
	.post(
		"",
		validateJson(
			z.object({
				mapIconId: z.number().int().positive().max(INT32_MAX)
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const { mapIconId } = c.req.valid("json")

				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const catalog = await getStaticMapiconCatalog(version, allowed)
				if (!catalog.byId.has(mapIconId)) {
					throw new HTTPException(400, {
						message: "Invalid mapicon ID"
					})
				}

				const [ownership] = await db.execute<Row[]>(
					`SELECT 1 FROM chuni_item_item
					WHERE "user" = ?
					  AND "itemId" = ?
					  AND "itemKind" = 8`,
					[userId, mapIconId]
				)

				if (ownership.length === 0) {
					throw new HTTPException(400, {
						message: "You don't own this mapicon"
					})
				}

				await db.execute<ResultHeader>(
					`UPDATE chuni_profile_data
					SET "mapIconId" = ?
					WHERE "user" = ?
					  AND version = ?`,
					[mapIconId, userId, version]
				)

				invalidateUserResponsePrefix(`userbox:${userId}:chuni_mapicon:`)
				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to update mapicon", error)
			}
		}
	)
	.post(
		"search",
		validateJson(
			z.object({
				filter: z.object({
					locked: z.boolean().nullable()
				})
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const { filter } = c.req.valid("json")
				const { locked } = filter

				return await cachedUserJsonResponse(
					c,
					`userbox:${userId}:chuni_mapicon:${version}:${allowed}:search:${locked}`,
					USERBOX_TTL_MS,
					async () => {
						const [catalog, [ownedRows], [profileRows]] = await Promise.all([
							getStaticMapiconCatalog(version, allowed),
							db.execute<({ itemId: number } & Row)[]>(
								`SELECT "itemId" FROM chuni_item_item WHERE "user" = ? AND "itemKind" = 8`,
								[userId]
							),
							db.execute<({ mapIconId: number | null } & Row)[]>(
								`SELECT "mapIconId" FROM chuni_profile_data WHERE "user" = ? AND version = ?`,
								[userId, version]
							)
						])

						const owned = new Set<number>()
						for (const r of ownedRows) owned.add(r.itemId)
						const equippedId = profileRows[0]?.mapIconId ?? null

						const lockedItems = []
						const unlockedItems = []

						for (const item of catalog.items) {
							const isLocked = !owned.has(item.mapiconId)
							if (locked === true && !isLocked) continue
							if (locked === false && isLocked) continue

							const entry = {
								mapiconId: item.mapiconId,
								imagePath: item.imagePath,
								label: item.label,
								locked: isLocked,
								equipped: equippedId === item.mapiconId
							}
							if (isLocked) lockedItems.push(entry)
							else unlockedItems.push(entry)
						}

						const items = lockedItems.concat(unlockedItems)
						return { items, total: items.length }
					}
				)
			} catch (error) {
				throw rethrowWithMessage("Failed to search mapicons", error)
			}
		}
	)
	.patch("unlock/:id", validateParams(z.object({ id: boundedIdParam })), async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const { id } = c.req.valid("param")

			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
			const catalog = await getStaticMapiconCatalog(version, allowed)
			if (!catalog.byId.has(id)) {
				throw new HTTPException(404, {
					message: "Mapicon not found"
				})
			}

			await db.execute<ResultHeader>(
				`INSERT INTO chuni_item_item ("user", "itemId", "itemKind", stock, "isValid")
				VALUES (?, ?, 8, 1, true)
				ON CONFLICT DO NOTHING`,
				[userId, id]
			)

			invalidateUserResponsePrefix(`userbox:${userId}:chuni_mapicon:`)
			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to unlock mapicon", error)
		}
	})

export default routes
