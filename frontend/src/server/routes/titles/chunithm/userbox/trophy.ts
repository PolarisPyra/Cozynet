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

interface StaticTrophy {
	trophyId: number
	label: string
	imagePath: string | null
	trophyRareType: number
	version: number
}

interface StaticTrophyCatalog {
	items: StaticTrophy[]
	byId: Map<number, StaticTrophy>
}

const defaultTrophy = {
	trophyId: -1,
	label: "",
	imagePath: null,
	locked: false,
	slot: "main",
	trophyRareType: 9
}

const INT32_MAX = 2_147_483_647
const boundedIdParam = z
	.string()
	.regex(/^\d{1,10}$/)
	.transform(Number)
	.refine(n => Number.isSafeInteger(n) && n >= 0 && n <= INT32_MAX, {
		message: "Invalid trophy ID"
	})

const USERBOX_TTL_MS = 60 * 1000

const getStaticTrophyCatalog = (version: number, allowed: boolean): Promise<StaticTrophyCatalog> =>
	cached(`static_chuni_trophy:${version}:${allowed}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(StaticTrophy & Row)[]>(
			`WITH latest AS (
				SELECT DISTINCT ON ("trophyId")
					"trophyId",
					name AS label,
					"imagePath",
					"rareType" AS "trophyRareType",
					version,
					opt
				FROM cozynet_static_chuni_trophy
				WHERE version <= ?
				ORDER BY "trophyId" DESC, version DESC
			)
			SELECT
				l."trophyId",
				l.label,
				l."imagePath",
				l."trophyRareType",
				l.version
			FROM latest l
			LEFT JOIN chuni_static_opts cso ON l.opt = cso.id
			WHERE (?::boolean OR cso."isEnable" = true OR cso.name IS NULL)
			ORDER BY l."trophyId" DESC`,
			[version, allowed]
		)
		const byId = new Map<number, StaticTrophy>()
		for (const row of rows) {
			byId.set(row.trophyId, row)
		}
		return { items: rows, byId }
	})

const routes = new Hono()
	.get("", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)

			return await cachedUserJsonResponse(
				c,
				`userbox:${userId}:chuni_trophy:${version}:${allowed}:current`,
				USERBOX_TTL_MS,
				async () => {
					const [[profileRows], catalog] = await Promise.all([
						db.execute<
							({ trophyId: number | null; trophyIdSub1: number | null; trophyIdSub2: number | null } & Row)[]
						>(
							`SELECT "trophyId", "trophyIdSub1", "trophyIdSub2"
							FROM chuni_profile_data
							WHERE "user" = ? AND version = ?`,
							[userId, version]
						),
						getStaticTrophyCatalog(version, allowed)
					])

					const profile = profileRows[0]
					const resolveSlot = (id: number | null | undefined, slot: "main" | "sub1" | "sub2") => {
						const item = id != null ? catalog.byId.get(id) : undefined
						if (!item) return { ...defaultTrophy, slot }
						return {
							trophyId: item.trophyId,
							label: item.label,
							imagePath: item.imagePath,
							trophyRareType: item.trophyRareType,
							slot,
							locked: false
						}
					}

					return [
						resolveSlot(profile?.trophyId, "main"),
						resolveSlot(profile?.trophyIdSub1, "sub1"),
						resolveSlot(profile?.trophyIdSub2, "sub2")
					]
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get current trophy", error)
		}
	})

	.post(
		"",
		validateJson(
			z.object({
				trophyId: z.number().int().min(0).max(INT32_MAX),
				slot: z.enum(["main", "sub1", "sub2"])
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const { trophyId, slot } = c.req.valid("json")

				// Check if user owns this trophy (trophy ID 0 is always owned - means no trophy)
				if (trophyId !== 0) {
					const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
					const catalog = await getStaticTrophyCatalog(version, allowed)
					if (!catalog.byId.has(trophyId)) {
						throw new HTTPException(400, {
							message: "Invalid trophy ID"
						})
					}

					const [ownership] = await db.execute<Row[]>(
						`SELECT 1 FROM chuni_item_item
						WHERE "user" = ? AND "itemId" = ? AND "itemKind" = 3`,
						[userId, trophyId]
					)

					if (ownership.length === 0) {
						throw new HTTPException(400, {
							message: "You don't own this trophy"
						})
					}
				}

				if (slot === "sub1") {
					await db.execute<ResultHeader>(
						`UPDATE chuni_profile_data
						SET "trophyIdSub1" = (CASE WHEN "trophyIdSub1" = ? THEN null ELSE ?::int END)
						WHERE "user" = ? AND version = ?`,
						[trophyId, trophyId, userId, version]
					)
				} else if (slot === "sub2") {
					await db.execute<ResultHeader>(
						`UPDATE chuni_profile_data
						SET "trophyIdSub2" = (CASE WHEN "trophyIdSub2" = ? THEN null ELSE ?::int END)
						WHERE "user" = ? AND version = ?`,
						[trophyId, trophyId, userId, version]
					)
				} else {
					await db.execute<ResultHeader>(
						`UPDATE chuni_profile_data
						SET "trophyId" = (CASE WHEN "trophyId" = ? THEN null ELSE ?::int END)
						WHERE "user" = ? AND version = ?`,
						[trophyId, trophyId, userId, version]
					)
				}

				invalidateUserResponsePrefix(`userbox:${userId}:chuni_trophy:`)
				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to update trophy", error)
			}
		}
	)

	.post(
		"search",
		validateJson(
			z.object({
				filter: z.object({
					locked: z.boolean().nullable(),
					rareType: z.number().int().min(0).max(99).nullable()
				})
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const { filter } = c.req.valid("json")
				const { locked, rareType } = filter

				return await cachedUserJsonResponse(
					c,
					`userbox:${userId}:chuni_trophy:${version}:${allowed}:search:${locked}:${rareType}`,
					USERBOX_TTL_MS,
					async () => {
						const [catalog, [ownedRows], [profileRows]] = await Promise.all([
							getStaticTrophyCatalog(version, allowed),
							db.execute<({ itemId: number } & Row)[]>(
								`SELECT "itemId" FROM chuni_item_item WHERE "user" = ? AND "itemKind" = 3`,
								[userId]
							),
							db.execute<({ trophyId: number | null } & Row)[]>(
								`SELECT "trophyId" FROM chuni_profile_data WHERE "user" = ? AND version = ?`,
								[userId, version]
							)
						])

						const owned = new Set<number>()
						for (const r of ownedRows) owned.add(r.itemId)
						const equippedId = profileRows[0]?.trophyId ?? null

						const unlockedItems = []
						const lockedItems = []

						for (const item of catalog.items) {
							if (rareType !== null && item.trophyRareType !== rareType) continue
							const isLocked = item.trophyId !== 0 && !owned.has(item.trophyId)
							if (locked === true && !isLocked) continue
							if (locked === false && isLocked) continue

							const entry = {
								trophyId: item.trophyId,
								label: item.label,
								imagePath: item.imagePath,
								trophyRareType: item.trophyRareType,
								version: item.version,
								locked: isLocked,
								equipped: equippedId === item.trophyId
							}
							if (isLocked) lockedItems.push(entry)
							else unlockedItems.push(entry)
						}

						const items = unlockedItems.concat(lockedItems)
						return { items, total: items.length }
					}
				)
			} catch (error) {
				throw rethrowWithMessage("Failed to search trophies", error)
			}
		}
	)

	.patch("unlock/:id", validateParams(z.object({ id: boundedIdParam })), async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const { id } = c.req.valid("param")

			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
			const catalog = await getStaticTrophyCatalog(version, allowed)
			if (!catalog.byId.has(id)) {
				throw new HTTPException(404, {
					message: "Trophy not found"
				})
			}

			await db.execute<ResultHeader>(
				`INSERT INTO chuni_item_item ("user", "itemId", "itemKind", stock, "isValid")
				VALUES (?, ?, 3, 1, true) ON CONFLICT DO NOTHING`,
				[userId, id]
			)

			invalidateUserResponsePrefix(`userbox:chuni_trophy:${userId}:`)
			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to unlock trophy", error)
		}
	})

export default routes
