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

interface StaticCharacter {
	characterId: number
	imagePath: string
	label: string
}

interface StaticCharacterCatalog {
	items: StaticCharacter[]
	byId: Map<number, StaticCharacter>
}

const INT32_MAX = 2_147_483_647
const boundedIdParam = z
	.string()
	.regex(/^\d{1,10}$/)
	.transform(Number)
	.refine(n => Number.isSafeInteger(n) && n >= 0 && n <= INT32_MAX, {
		message: "Invalid character ID"
	})

const USERBOX_TTL_MS = 60 * 1000

const getStaticCharacterCatalog = (version: number, allowed: boolean): Promise<StaticCharacterCatalog> =>
	cached(`static_chuni_character:${version}:${allowed}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(StaticCharacter & Row)[]>(
			`WITH latest AS (
				SELECT DISTINCT ON ("characterId")
					"characterId",
					"imagePath",
					name AS label,
					opt
				FROM cozynet_static_chuni_character
				WHERE version <= ?
				ORDER BY "characterId" DESC, version DESC
			)
			SELECT
				l."characterId",
				l."imagePath",
				l.label
			FROM latest l
			LEFT JOIN chuni_static_opts cso ON l.opt = cso.id
			WHERE (?::boolean OR cso."isEnable" = true OR cso.name IS NULL)
			ORDER BY l."characterId" DESC`,
			[version, allowed]
		)
		const byId = new Map<number, StaticCharacter>()
		for (const row of rows) byId.set(row.characterId, row)
		return { items: rows, byId }
	})

async function getCurrentCharacter(userId: number, version: number, allowed: boolean) {
	const [[profileRows], catalog] = await Promise.all([
		db.execute<({ characterId: number | null } & Row)[]>(
			`SELECT "characterId" FROM chuni_profile_data WHERE "user" = ? AND version = ?`,
			[userId, version]
		),
		getStaticCharacterCatalog(version, allowed)
	])
	const characterId = profileRows[0]?.characterId
	if (characterId == null) return null
	const item = catalog.byId.get(characterId)
	if (!item) return null

	const [owned] = await db.execute<Row[]>(
		`SELECT 1 FROM chuni_item_character WHERE "user" = ? AND "characterId" = ?`,
		[userId, characterId]
	)
	return {
		characterId: item.characterId,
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
				`userbox:${userId}:chuni_character:${version}:${allowed}:current`,
				USERBOX_TTL_MS,
				() => getCurrentCharacter(userId, version, allowed)
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get current character", error)
		}
	})
	.post(
		"",
		validateJson(
			z.object({
				characterId: z.number().int().positive().max(INT32_MAX)
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const { characterId } = c.req.valid("json")

				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const catalog = await getStaticCharacterCatalog(version, allowed)
				if (!catalog.byId.has(characterId)) {
					throw new HTTPException(400, {
						message: "Invalid character ID"
					})
				}

				const [ownership] = await db.execute<Row[]>(
					`SELECT 1 FROM chuni_item_character
					WHERE "user" = ? AND "characterId" = ?`,
					[userId, characterId]
				)

				if (ownership.length === 0) {
					throw new HTTPException(400, {
						message: "You don't own this character"
					})
				}

				await db.execute<ResultHeader>(
					`UPDATE chuni_profile_data
					SET "characterId" = ?
					WHERE "user" = ? AND version = ?`,
					[characterId, userId, version]
				)

				invalidateUserResponsePrefix(`userbox:${userId}:chuni_character:`)
				const result = await getCurrentCharacter(userId, version, allowed)
				return c.json(result)
			} catch (error) {
				throw rethrowWithMessage("Failed to update character", error)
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
					`userbox:${userId}:chuni_character:${version}:${allowed}:search:${locked}`,
					USERBOX_TTL_MS,
					async () => {
						const [catalog, [ownedRows], [profileRows]] = await Promise.all([
							getStaticCharacterCatalog(version, allowed),
							db.execute<({ characterId: number } & Row)[]>(
								`SELECT "characterId" FROM chuni_item_character WHERE "user" = ?`,
								[userId]
							),
							db.execute<({ characterId: number | null } & Row)[]>(
								`SELECT "characterId" FROM chuni_profile_data WHERE "user" = ? AND version = ?`,
								[userId, version]
							)
						])

						const owned = new Set<number>()
						for (const r of ownedRows) owned.add(r.characterId)
						const equippedId = profileRows[0]?.characterId ?? null

						const lockedItems = []
						const unlockedItems = []

						for (const item of catalog.items) {
							const isLocked = !owned.has(item.characterId)
							if (locked === true && !isLocked) continue
							if (locked === false && isLocked) continue

							const entry = {
								characterId: item.characterId,
								imagePath: item.imagePath,
								label: item.label,
								locked: isLocked,
								equipped: equippedId === item.characterId
							}
							if (isLocked) lockedItems.push(entry)
							else unlockedItems.push(entry)
						}

						const items = lockedItems.concat(unlockedItems)
						return { items, total: items.length }
					}
				)
			} catch (error) {
				throw rethrowWithMessage("Failed to search characters", error)
			}
		}
	)
	.patch(
		"unlock/:characterId",
		validateParams(z.object({ characterId: boundedIdParam })),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const { characterId } = c.req.valid("param")

				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const catalog = await getStaticCharacterCatalog(version, allowed)
				if (!catalog.byId.has(characterId)) {
					throw new HTTPException(404, {
						message: "Character not found"
					})
				}

				await db.execute<ResultHeader>(
					`INSERT INTO chuni_item_character
					("user", "characterId", level, "isValid", "assignIllust")
					VALUES (?, ?, 1, true, ?) ON CONFLICT DO NOTHING`,
					[userId, characterId, characterId]
				)

				invalidateUserResponsePrefix(`userbox:${userId}:chuni_character:`)
				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to unlock character", error)
			}
		}
	)

export default routes
