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

export enum AvatarSlot {
	BACK = "back",
	FACE = "face",
	FRONT = "front",
	HEAD = "head",
	ITEM = "item",
	SKIN = "skin",
	WEAR = "wear"
}

interface StaticAvatarItem {
	avatarAccessoryId: number
	imagePath: string
	label: string
	category: number
	slot: AvatarSlot
}

interface StaticAvatarCatalog {
	items: StaticAvatarItem[]
	byId: Map<number, StaticAvatarItem>
}

const INT32_MAX = 2_147_483_647
const validAvatarItemId = z.number().int().min(0).max(INT32_MAX).optional()
const boundedAvatarIdParam = z
	.string()
	.regex(/^\d{1,10}$/)
	.transform(Number)
	.refine(n => Number.isSafeInteger(n) && n >= 0 && n <= INT32_MAX, {
		message: "Invalid avatar item ID"
	})

const SLOT_TO_CATEGORY: Record<AvatarSlot, number> = {
	[AvatarSlot.WEAR]: 1,
	[AvatarSlot.HEAD]: 2,
	[AvatarSlot.FACE]: 3,
	[AvatarSlot.SKIN]: 4,
	[AvatarSlot.ITEM]: 5,
	[AvatarSlot.FRONT]: 6,
	[AvatarSlot.BACK]: 7
}

const USERBOX_TTL_MS = 60 * 1000

const getStaticAvatarCatalog = (version: number, allowed: boolean): Promise<StaticAvatarCatalog> =>
	cached(`static_chuni_avatar:${version}:${allowed}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(StaticAvatarItem & Row)[]>(
			`WITH latest AS (
				SELECT DISTINCT ON ("avatarAccessoryId")
					"avatarAccessoryId",
					"texturePath" AS "imagePath",
					name AS label,
					category,
					CASE category
						WHEN 1 THEN 'wear'
						WHEN 2 THEN 'head'
						WHEN 3 THEN 'face'
						WHEN 4 THEN 'skin'
						WHEN 5 THEN 'item'
						WHEN 6 THEN 'front'
						WHEN 7 THEN 'back'
					END AS slot,
					opt
				FROM chuni_static_avatar
				WHERE version <= ?
				ORDER BY "avatarAccessoryId" DESC, version DESC
			)
			SELECT
				l."avatarAccessoryId",
				l."imagePath",
				l.label,
				l.category,
				l.slot
			FROM latest l
			LEFT JOIN chuni_static_opts cso ON l.opt = cso.id
			WHERE (?::boolean OR cso."isEnable" = true OR cso.name IS NULL)
			ORDER BY l."avatarAccessoryId" DESC`,
			[version, allowed]
		)

		const byId = new Map<number, StaticAvatarItem>()
		for (const row of rows) {
			byId.set(row.avatarAccessoryId, row)
		}
		return { items: rows, byId }
	})

interface AvatarProfileRow {
	avatarWear: number | null
	avatarHead: number | null
	avatarFace: number | null
	avatarSkin: number | null
	avatarItem: number | null
	avatarFront: number | null
	avatarBack: number | null
}

async function getCurrentAvatarItems(userId: number, version: number, allowed: boolean) {
	const [catalog, [profileRows], [ownedRows]] = await Promise.all([
		getStaticAvatarCatalog(version, allowed),
		db.execute<(AvatarProfileRow & Row)[]>(
			`SELECT "avatarWear", "avatarHead", "avatarFace", "avatarSkin", "avatarItem", "avatarFront", "avatarBack"
			FROM chuni_profile_data
			WHERE "user" = ? AND version = ?`,
			[userId, version]
		),
		db.execute<({ itemId: number } & Row)[]>(
			`SELECT "itemId" FROM chuni_item_item WHERE "user" = ? AND "itemKind" = 11`,
			[userId]
		)
	])

	const profile = profileRows[0]
	if (!profile) return []

	const owned = new Set<number>()
	for (const r of ownedRows) owned.add(r.itemId)

	const equippedByCategory: [number, number | null][] = [
		[1, profile.avatarWear],
		[2, profile.avatarHead],
		[3, profile.avatarFace],
		[4, profile.avatarSkin],
		[5, profile.avatarItem],
		[6, profile.avatarFront],
		[7, profile.avatarBack]
	]

	const result = []
	for (const [category, id] of equippedByCategory) {
		if (id == null) continue
		const item = catalog.byId.get(id)
		if (!item || item.category !== category) continue
		result.push({
			avatarAccessoryId: item.avatarAccessoryId,
			imagePath: item.imagePath,
			label: item.label,
			slot: item.slot,
			locked: !owned.has(item.avatarAccessoryId)
		})
	}
	return result
}

const routes = new Hono()
	.get("", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)

			return await cachedUserJsonResponse(
				c,
				`userbox:${userId}:chuni_avatar:${version}:${allowed}:current`,
				USERBOX_TTL_MS,
				() => getCurrentAvatarItems(userId, version, allowed)
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to get current avatar", error)
		}
	})
	.post(
		"",
		validateJson(
			z.object({
				[AvatarSlot.BACK]: validAvatarItemId,
				[AvatarSlot.FACE]: validAvatarItemId,
				[AvatarSlot.FRONT]: validAvatarItemId,
				[AvatarSlot.HEAD]: validAvatarItemId,
				[AvatarSlot.ITEM]: validAvatarItemId,
				[AvatarSlot.SKIN]: validAvatarItemId,
				[AvatarSlot.WEAR]: validAvatarItemId
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const { back, face, front, head, item, skin, wear } = c.req.valid("json")

				const providedEntries: [AvatarSlot, number][] = (
					[
						[AvatarSlot.BACK, back],
						[AvatarSlot.FACE, face],
						[AvatarSlot.FRONT, front],
						[AvatarSlot.HEAD, head],
						[AvatarSlot.ITEM, item],
						[AvatarSlot.SKIN, skin],
						[AvatarSlot.WEAR, wear]
					] as [AvatarSlot, number | undefined][]
				).filter((entry): entry is [AvatarSlot, number] => entry[1] !== undefined && entry[1] !== null)

				if (providedEntries.length === 0) {
					throw new HTTPException(400, {
						message: "At least one avatar item must be provided"
					})
				}

				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const catalog = await getStaticAvatarCatalog(version, allowed)
				const nonZeroIds = new Set<number>()

				for (const [slot, id] of providedEntries) {
					if (id === 0) continue
					const catalogItem = catalog.byId.get(id)
					if (!catalogItem) {
						throw new HTTPException(400, {
							message: "Invalid avatar item IDs"
						})
					}
					if (catalogItem.category !== SLOT_TO_CATEGORY[slot]) {
						throw new HTTPException(400, {
							message: "Avatar item does not match the requested slot"
						})
					}
					nonZeroIds.add(id)
				}

				if (nonZeroIds.size > 0) {
					const requiredIds = [...nonZeroIds]
					const [ownedRows] = await db.execute<({ itemId: number } & Row)[]>(
						`SELECT "itemId" FROM chuni_item_item WHERE "user" = ? AND "itemKind" = 11 AND "itemId" = ANY(?::int[])`,
						[userId, requiredIds]
					)
					const ownedSet = new Set(ownedRows.map(r => r.itemId))
					for (const id of requiredIds) {
						if (!ownedSet.has(id)) {
							throw new HTTPException(403, {
								message: "You don't own one or more selected avatar items"
							})
						}
					}
				}

				const [result] = await db.execute<ResultHeader>(
					`UPDATE chuni_profile_data
					SET
						"avatarBack" = COALESCE(?, "avatarBack"),
						"avatarFace" = COALESCE(?, "avatarFace"),
						"avatarFront" = COALESCE(?, "avatarFront"),
						"avatarHead" = COALESCE(?, "avatarHead"),
						"avatarItem" = COALESCE(?, "avatarItem"),
						"avatarSkin" = COALESCE(?, "avatarSkin"),
						"avatarWear" = COALESCE(?, "avatarWear")
					WHERE "user" = ?
					  AND version = ?`,
					[back ?? null, face ?? null, front ?? null, head ?? null, item ?? null, skin ?? null, wear ?? null, userId, version]
				)

				if (result.affectedRows === 0) {
					throw new HTTPException(404)
				}

				invalidateUserResponsePrefix(`userbox:${userId}:chuni_avatar:`)
				const updatedAvatar = await getCurrentAvatarItems(userId, version, allowed)
				return c.json(updatedAvatar)
			} catch (error) {
				throw rethrowWithMessage("Failed to update avatar", error)
			}
		}
	)
	.post(
		"search",
		validateJson(
			z.object({
				filter: z.object({
					slot: z.array(z.nativeEnum(AvatarSlot)).min(1).max(7),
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
				const { slot, locked } = filter
				const slotKey = [...new Set(slot)].sort().join(",")

				return await cachedUserJsonResponse(
					c,
					`userbox:${userId}:chuni_avatar:${version}:${allowed}:search:${slotKey}:${locked}`,
					USERBOX_TTL_MS,
					async () => {
						const [catalog, [ownedRows], [profileRows]] = await Promise.all([
							getStaticAvatarCatalog(version, allowed),
							db.execute<({ itemId: number } & Row)[]>(
								`SELECT "itemId" FROM chuni_item_item WHERE "user" = ? AND "itemKind" = 11`,
								[userId]
							),
							db.execute<(AvatarProfileRow & Row)[]>(
								`SELECT "avatarWear", "avatarHead", "avatarFace", "avatarSkin", "avatarItem", "avatarFront", "avatarBack"
								FROM chuni_profile_data
								WHERE "user" = ? AND version = ?`,
								[userId, version]
							)
						])

						const owned = new Set<number>()
						for (const r of ownedRows) owned.add(r.itemId)
						const profile = profileRows[0]
						const slotSet = new Set(slot)

						const isEquipped = (item: StaticAvatarItem): boolean => {
							if (!profile) return false
							switch (item.category) {
								case 1:
									return profile.avatarWear === item.avatarAccessoryId
								case 2:
									return profile.avatarHead === item.avatarAccessoryId
								case 3:
									return profile.avatarFace === item.avatarAccessoryId
								case 4:
									return profile.avatarSkin === item.avatarAccessoryId
								case 5:
									return profile.avatarItem === item.avatarAccessoryId
								case 6:
									return profile.avatarFront === item.avatarAccessoryId
								case 7:
									return profile.avatarBack === item.avatarAccessoryId
								default:
									return false
							}
						}

						const currentLocked = []
						const currentUnlocked = []
						const otherLocked = []
						const otherUnlocked = []

						for (const item of catalog.items) {
							if (!slotSet.has(item.slot)) continue
							const isLocked = !owned.has(item.avatarAccessoryId)
							if (locked === true && !isLocked) continue
							if (locked === false && isLocked) continue

							const entry = {
								avatarAccessoryId: item.avatarAccessoryId,
								imagePath: item.imagePath,
								label: item.label,
								slot: item.slot,
								locked: isLocked
							}
							const current = isEquipped(item)
							if (current) {
								if (isLocked) currentLocked.push(entry)
								else currentUnlocked.push(entry)
							} else {
								if (isLocked) otherLocked.push(entry)
								else otherUnlocked.push(entry)
							}
						}

						const cleanItems = currentLocked.concat(currentUnlocked, otherLocked, otherUnlocked)
						return {
							items: cleanItems,
							total: cleanItems.length
						}
					}
				)
			} catch (error) {
				throw rethrowWithMessage("Failed to search avatar items", error)
			}
		}
	)
	.patch(
		"unlock/:id",
		validateParams(
			z.object({
				id: boundedAvatarIdParam
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const { id } = c.req.valid("param")

				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const catalog = await getStaticAvatarCatalog(version, allowed)
				if (!catalog.byId.has(id)) {
					throw new HTTPException(404, {
						message: "Avatar item not found"
					})
				}

				await db.execute<ResultHeader>(
					`INSERT INTO chuni_item_item ("user", "itemId", "itemKind", stock, "isValid")
					VALUES (?, ?, 11, 1, true)
					ON CONFLICT DO NOTHING`,
					[userId, id]
				)
				invalidateUserResponsePrefix(`userbox:${userId}:chuni_avatar:`)
				return c.json({ message: "Avatar item unlocked successfully" })
			} catch (error) {
				throw rethrowWithMessage("Failed to unlock avatar item", error)
			}
		}
	)
	.get(":id", validateParams(z.object({ id: boundedAvatarIdParam })), async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const { id } = c.req.valid("param")
			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)

			const [catalog, [owned]] = await Promise.all([
				getStaticAvatarCatalog(version, allowed),
				db.execute<Row[]>(
					`SELECT 1 FROM chuni_item_item WHERE "user" = ? AND "itemId" = ? AND "itemKind" = 11`,
					[userId, id]
				)
			])
			const item = catalog.byId.get(id)
			if (!item) {
				throw new HTTPException(404, {
					message: "Avatar item not found"
				})
			}
			return c.json({
				avatarAccessoryId: item.avatarAccessoryId,
				imagePath: item.imagePath,
				label: item.label,
				slot: item.slot,
				locked: owned.length === 0
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to get avatar item", error)
		}
	})

export default routes
