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

interface StaticOngekiNameplate {
	nameplateId: number
	imagePath: string
	label: string
}

interface StaticOngekiNameplateCatalog {
	items: StaticOngekiNameplate[]
	byId: Map<number, StaticOngekiNameplate>
}

const INT32_MAX = 2_147_483_647
const boundedIdParam = z
	.string()
	.regex(/^\d{1,10}$/)
	.transform(Number)
	.refine(n => Number.isSafeInteger(n) && n >= 0 && n <= INT32_MAX, {
		message: "Invalid nameplate ID"
	})

const USERBOX_TTL_MS = 60 * 1000

const getStaticOngekiNameplateCatalog = (version: number, allowed: boolean): Promise<StaticOngekiNameplateCatalog> =>
	cached(`static_ongeki_nameplate:${version}:${allowed}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(StaticOngekiNameplate & Row)[]>(
			`SELECT
				dsn."nameplateId",
				dsn."imagePath",
				dsn.name AS label
			FROM cozynet_static_ongeki_nameplates dsn
			LEFT JOIN ongeki_static_opt o ON dsn.opt = o.id
			WHERE dsn.version = ?
				AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
			ORDER BY dsn."nameplateId" DESC`,
			[version, allowed]
		)
		const byId = new Map<number, StaticOngekiNameplate>()
		for (const row of rows) byId.set(row.nameplateId, row)
		return { items: rows, byId }
	})

async function getCurrentNameplate(userId: number, version: number, allowed: boolean) {
	const [[profileRows], catalog] = await Promise.all([
		db.execute<({ nameplateId: number | null } & Row)[]>(
			`SELECT "nameplateId" FROM ongeki_profile_data WHERE "user" = ? AND version = ?`,
			[userId, version]
		),
		getStaticOngekiNameplateCatalog(version, allowed)
	])
	const nameplateId = profileRows[0]?.nameplateId
	if (nameplateId == null) return null
	const item = catalog.byId.get(nameplateId)
	if (!item) return null

	const [owned] = await db.execute<Row[]>(
		`SELECT 1 FROM ongeki_user_item WHERE "user" = ? AND "itemId" = ? AND "itemKind" = 19`,
		[userId, nameplateId]
	)
	return {
		nameplateId: item.nameplateId,
		imagePath: item.imagePath,
		label: item.label,
		locked: owned.length === 0,
		equipped: true
	}
}

const routes = new Hono()
	.get("", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.ongeki_version
			const allowed = await hasGameVersionWebAccess(userId, "ongeki", version)

			return await cachedUserJsonResponse(
				c,
				`userbox:${userId}:ongeki_nameplate:${version}:${allowed}:current`,
				USERBOX_TTL_MS,
				() => getCurrentNameplate(userId, version, allowed)
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get current nameplate", error)
		}
	})
	.post(
		"",
		validateJson(
			z.object({
				nameplateId: z.number().int().positive().max(INT32_MAX)
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.ongeki_version
				const { nameplateId } = c.req.valid("json")

				const allowed = await hasGameVersionWebAccess(userId, "ongeki", version)
				const catalog = await getStaticOngekiNameplateCatalog(version, allowed)
				if (!catalog.byId.has(nameplateId)) {
					throw new HTTPException(400, {
						message: "Invalid nameplate ID"
					})
				}

				const [ownership] = await db.execute<Row[]>(
					`SELECT 1 FROM ongeki_user_item
					WHERE "user" = ? AND "itemId" = ? AND "itemKind" = 19`,
					[userId, nameplateId]
				)

				if (ownership.length === 0) {
					throw new HTTPException(400, {
						message: "You don't own this nameplate"
					})
				}

				await db.execute<ResultHeader>(
					`UPDATE ongeki_profile_data
					SET "nameplateId" = ?
					WHERE "user" = ? AND version = ?`,
					[nameplateId, userId, version]
				)

				invalidateUserResponsePrefix(`userbox:${userId}:ongeki_nameplate:`)
				const result = await getCurrentNameplate(userId, version, allowed)
				return c.json(result)
			} catch (error) {
				throw rethrowWithMessage("Failed to update nameplate", error)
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
				const version = versions.ongeki_version
				const allowed = await hasGameVersionWebAccess(userId, "ongeki", version)
				const { filter } = c.req.valid("json")
				const { locked } = filter

				return await cachedUserJsonResponse(
					c,
					`userbox:${userId}:ongeki_nameplate:${version}:${allowed}:search:${locked}`,
					USERBOX_TTL_MS,
					async () => {
						const [catalog, [ownedRows], [profileRows]] = await Promise.all([
							getStaticOngekiNameplateCatalog(version, allowed),
							db.execute<({ itemId: number } & Row)[]>(
								`SELECT "itemId" FROM ongeki_user_item WHERE "user" = ? AND "itemKind" = 19`,
								[userId]
							),
							db.execute<({ nameplateId: number | null } & Row)[]>(
								`SELECT "nameplateId" FROM ongeki_profile_data WHERE "user" = ? AND version = ?`,
								[userId, version]
							)
						])

						const owned = new Set<number>()
						for (const r of ownedRows) owned.add(r.itemId)
						const equippedId = profileRows[0]?.nameplateId ?? null

						const lockedItems = []
						const unlockedItems = []

						for (const item of catalog.items) {
							const isLocked = !owned.has(item.nameplateId)
							if (locked === true && !isLocked) continue
							if (locked === false && isLocked) continue

							const entry = {
								nameplateId: item.nameplateId,
								imagePath: item.imagePath,
								label: item.label,
								locked: isLocked,
								equipped: equippedId === item.nameplateId
							}
							if (isLocked) lockedItems.push(entry)
							else unlockedItems.push(entry)
						}

						const items = lockedItems.concat(unlockedItems)
						return { items, total: items.length }
					}
				)
			} catch (error) {
				throw rethrowWithMessage("Failed to search nameplates", error)
			}
		}
	)
	.patch(
		"unlock/:nameplateId",
		validateParams(z.object({ nameplateId: boundedIdParam })),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.ongeki_version
				const { nameplateId } = c.req.valid("param")

				const allowed = await hasGameVersionWebAccess(userId, "ongeki", version)
				const catalog = await getStaticOngekiNameplateCatalog(version, allowed)
				if (!catalog.byId.has(nameplateId)) {
					throw new HTTPException(404, {
						message: "Nameplate not found"
					})
				}

				await db.execute<ResultHeader>(
					`INSERT INTO ongeki_user_item
					("user", "itemId", "itemKind", stock, "isValid")
					VALUES (?, ?, 19, 1, true) ON CONFLICT DO NOTHING`,
					[userId, nameplateId]
				)

				invalidateUserResponsePrefix(`userbox:${userId}:ongeki_nameplate:`)
				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to unlock nameplate", error)
			}
		}
	)

export default routes
