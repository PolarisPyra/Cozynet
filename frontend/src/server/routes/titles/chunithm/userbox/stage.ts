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

interface StaticStage {
	stageId: number
	imagePath: string
	label: string
}

interface StaticStageCatalog {
	items: StaticStage[]
	byId: Map<number, StaticStage>
}

const INT32_MAX = 2_147_483_647
const boundedIdParam = z
	.string()
	.regex(/^\d{1,10}$/)
	.transform(Number)
	.refine(n => Number.isSafeInteger(n) && n >= 0 && n <= INT32_MAX, {
		message: "Invalid stage ID"
	})

const USERBOX_TTL_MS = 60 * 1000

const getStaticStageCatalog = (version: number, allowed: boolean): Promise<StaticStageCatalog> =>
	cached(`static_chuni_stage:${version}:${allowed}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(StaticStage & Row)[]>(
			`WITH latest AS (
				SELECT DISTINCT ON ("stageId")
					"stageId",
					"imagePath",
					name AS label,
					opt
				FROM cozynet_static_chuni_stages
				WHERE version <= ?
					AND name != 'Linked VERSE'
				ORDER BY "stageId" DESC, version DESC
			)
			SELECT
				l."stageId",
				l."imagePath",
				l.label
			FROM latest l
			LEFT JOIN chuni_static_opts cso ON l.opt = cso.id
			WHERE (cso.name IS NULL OR ((?::boolean OR cso."isEnable" = true) AND cso.name NOT IN ('A000', 'A283')))
			ORDER BY l."stageId" DESC`,
			[version, allowed]
		)
		const byId = new Map<number, StaticStage>()
		for (const row of rows) {
			if (!byId.has(row.stageId)) byId.set(row.stageId, row)
		}
		return { items: rows, byId }
	})

async function getCurrentStage(userId: number, version: number, allowed: boolean) {
	const [[profileRows], catalog] = await Promise.all([
		db.execute<({ stageId: number | null } & Row)[]>(
			`SELECT "stageId" FROM chuni_profile_data WHERE "user" = ? AND version = ?`,
			[userId, version]
		),
		getStaticStageCatalog(version, allowed)
	])
	const stageId = profileRows[0]?.stageId
	if (stageId == null) return null
	const item = catalog.byId.get(stageId)
	if (!item) return null

	const [owned] = await db.execute<Row[]>(
		`SELECT 1 FROM chuni_item_item WHERE "user" = ? AND "itemId" = ? AND "itemKind" = 13`,
		[userId, stageId]
	)
	return {
		stageId: item.stageId,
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
			const version = versions.chunithm_version
			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)

			return await cachedUserJsonResponse(
				c,
				`userbox:${userId}:chuni_stage:${version}:${allowed}:current`,
				USERBOX_TTL_MS,
				() => getCurrentStage(userId, version, allowed)
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get current stage", error)
		}
	})
	.post(
		"",
		validateJson(
			z.object({
				stageId: z.number().int().positive().max(INT32_MAX)
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const { stageId } = c.req.valid("json")

				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const catalog = await getStaticStageCatalog(version, allowed)
				if (!catalog.byId.has(stageId)) {
					throw new HTTPException(400, {
						message: "Invalid stage ID"
					})
				}

				const [ownership] = await db.execute<Row[]>(
					`SELECT 1
					FROM chuni_item_item
					WHERE "user" = ?
						AND "itemId" = ?
						AND "itemKind" = 13`,
					[userId, stageId]
				)

				if (ownership.length === 0) {
					throw new HTTPException(400, {
						message: "You don't own this stage"
					})
				}

				await db.execute<ResultHeader>(
					`UPDATE chuni_profile_data
					SET "stageId" = ?
					WHERE "user" = ?
						AND version = ?`,
					[stageId, userId, version]
				)

				invalidateUserResponsePrefix(`userbox:${userId}:chuni_stage:`)
				const result = await getCurrentStage(userId, version, allowed)
				return c.json(result)
			} catch (error) {
				throw rethrowWithMessage("Failed to update stage", error)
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
					`userbox:${userId}:chuni_stage:${version}:${allowed}:search:${locked}`,
					USERBOX_TTL_MS,
					async () => {
						const [catalog, [ownedRows], [profileRows]] = await Promise.all([
							getStaticStageCatalog(version, allowed),
							db.execute<({ itemId: number } & Row)[]>(
								`SELECT "itemId" FROM chuni_item_item WHERE "user" = ? AND "itemKind" = 13`,
								[userId]
							),
							db.execute<({ stageId: number | null } & Row)[]>(
								`SELECT "stageId" FROM chuni_profile_data WHERE "user" = ? AND version = ?`,
								[userId, version]
							)
						])

						const owned = new Set<number>()
						for (const r of ownedRows) owned.add(r.itemId)
						const equippedId = profileRows[0]?.stageId ?? null

						const lockedItems = []
						const unlockedItems = []

						for (const item of catalog.items) {
							const isLocked = !owned.has(item.stageId)
							if (locked === true && !isLocked) continue
							if (locked === false && isLocked) continue

							const entry = {
								stageId: item.stageId,
								imagePath: item.imagePath,
								label: item.label,
								locked: isLocked,
								equipped: equippedId === item.stageId
							}
							if (isLocked) lockedItems.push(entry)
							else unlockedItems.push(entry)
						}

						const items = lockedItems.concat(unlockedItems)
						return { items, total: items.length }
					}
				)
			} catch (error) {
				throw rethrowWithMessage("Failed to search stages", error)
			}
		}
	)
	.patch(
		"unlock/:stageId",
		validateParams(z.object({ stageId: boundedIdParam })),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const { stageId } = c.req.valid("param")

				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const catalog = await getStaticStageCatalog(version, allowed)
				if (!catalog.byId.has(stageId)) {
					throw new HTTPException(404, {
						message: "Stage not found"
					})
				}

				await db.execute<ResultHeader>(
					`INSERT INTO chuni_item_item
						("user", "itemId", "itemKind", stock, "isValid")
					VALUES (?, ?, 13, 1, true)
					ON CONFLICT DO NOTHING`,
					[userId, stageId]
				)

				invalidateUserResponsePrefix(`userbox:${userId}:chuni_stage:`)
				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to unlock stage", error)
			}
		}
	)

export default routes
