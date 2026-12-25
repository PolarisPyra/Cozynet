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

interface StaticSystemVoice {
	systemVoiceId: number
	label: string
	imagePath: string
}

interface StaticSystemVoiceCatalog {
	items: StaticSystemVoice[]
	byId: Map<number, StaticSystemVoice>
}

const INT32_MAX = 2_147_483_647
const boundedIdParam = z
	.string()
	.regex(/^\d{1,10}$/)
	.transform(Number)
	.refine(n => Number.isSafeInteger(n) && n >= 0 && n <= INT32_MAX, {
		message: "Invalid systemvoice ID"
	})

const USERBOX_TTL_MS = 60 * 1000

const SearchRequestSchema = z.object({
	filter: z.object({
		locked: z.boolean().nullable()
	})
})

const EquipRequestSchema = z.object({
	systemVoiceId: z.number().int().positive().max(INT32_MAX)
})

const getStaticSystemVoiceCatalog = (version: number, allowed: boolean): Promise<StaticSystemVoiceCatalog> =>
	cached(`static_chuni_systemvoice:${version}:${allowed}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(StaticSystemVoice & Row)[]>(
			`SELECT DISTINCT ON (dssv."systemVoiceId")
				dssv."systemVoiceId",
				dssv.name AS label,
				dssv."imagePath"
			FROM cozynet_static_chuni_system_voice dssv
			LEFT JOIN chuni_static_opts cso ON dssv.opt = cso.id
			WHERE dssv.version <= ?
				AND (?::boolean OR cso."isEnable" = true OR cso.name IS NULL)
			ORDER BY dssv."systemVoiceId" DESC, dssv.version DESC`,
			[version, allowed]
		)
		const byId = new Map<number, StaticSystemVoice>()
		for (const row of rows) byId.set(row.systemVoiceId, row)
		return { items: rows, byId }
	})

// The voice the game uses until the player picks one
const DEFAULT_VOICE_ID = 1

async function getCurrentSystemVoice(userId: number, version: number, allowed: boolean) {
	const [[profileRows], catalog] = await Promise.all([
		db.execute<({ voiceId: number | null } & Row)[]>(
			`SELECT "voiceId" FROM chuni_profile_data WHERE "user" = ? AND version = ?`,
			[userId, version]
		),
		getStaticSystemVoiceCatalog(version, allowed)
	])
	const voiceId = profileRows[0]?.voiceId
	if (voiceId == null) return null
	const item = catalog.byId.get(voiceId)
	if (!item) return null

	const [owned] = await db.execute<Row[]>(
		`SELECT 1 FROM chuni_item_item WHERE "user" = ? AND "itemId" = ? AND "itemKind" = 9`,
		[userId, voiceId]
	)
	return {
		systemVoiceId: item.systemVoiceId,
		label: item.label,
		imagePath: item.imagePath,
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
				`userbox:${userId}:chuni_systemvoice:${version}:${allowed}:current`,
				USERBOX_TTL_MS,
				async () => {
					const result = await getCurrentSystemVoice(userId, version, allowed)
					if (result) return result

					const { byId } = await getStaticSystemVoiceCatalog(version, allowed)
					return {
						systemVoiceId: DEFAULT_VOICE_ID,
						label: "Default",
						imagePath: byId.get(DEFAULT_VOICE_ID)?.imagePath ?? null,
						locked: false
					}
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch current systemvoice", error)
		}
	})

	.post("", validateJson(EquipRequestSchema), async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const { systemVoiceId } = c.req.valid("json")

			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
			const catalog = await getStaticSystemVoiceCatalog(version, allowed)
			if (!catalog.byId.has(systemVoiceId)) {
				throw new HTTPException(400, {
					message: "Invalid systemvoice ID"
				})
			}

			const [ownershipResult] = await db.execute<Row[]>(
				`SELECT 1
				FROM chuni_item_item
				WHERE "user" = ? AND "itemId" = ? AND "itemKind" = 9`,
				[userId, systemVoiceId]
			)

			if (ownershipResult.length === 0) {
				throw new HTTPException(403, {
					message: "You don't own this systemvoice"
				})
			}

			const [result] = await db.execute<ResultHeader>(
				`UPDATE chuni_profile_data
				SET "voiceId" = ?
				WHERE "user" = ? AND version = ?`,
				[systemVoiceId, userId, version]
			)

			if (result.affectedRows === 0) {
				throw new HTTPException(404, {
					message: "Profile not found"
				})
			}

			invalidateUserResponsePrefix(`userbox:${userId}:chuni_systemvoice:`)
			const updatedSystemVoice = await getCurrentSystemVoice(userId, version, allowed)
			return c.json(updatedSystemVoice)
		} catch (error) {
			throw rethrowWithMessage("Failed to equip systemvoice", error)
		}
	})

	.post("search", validateJson(SearchRequestSchema), async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.chunithm_version
			const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
			const { filter } = c.req.valid("json")
			const { locked } = filter

			return await cachedUserJsonResponse(
				c,
				`userbox:${userId}:chuni_systemvoice:${version}:${allowed}:search:${locked}`,
				USERBOX_TTL_MS,
				async () => {
					const [catalog, [ownedRows]] = await Promise.all([
						getStaticSystemVoiceCatalog(version, allowed),
						db.execute<({ itemId: number } & Row)[]>(
							`SELECT "itemId" FROM chuni_item_item WHERE "user" = ? AND "itemKind" = 9`,
							[userId]
						)
					])

					const owned = new Set<number>()
					for (const r of ownedRows) owned.add(r.itemId)

					const lockedItems = []
					const unlockedItems = []

					for (const item of catalog.items) {
						const isLocked = !owned.has(item.systemVoiceId)
						if (locked === true && !isLocked) continue
						if (locked === false && isLocked) continue

						const entry = {
							systemVoiceId: item.systemVoiceId,
							label: item.label,
							imagePath: item.imagePath,
							locked: isLocked
						}
						if (isLocked) lockedItems.push(entry)
						else unlockedItems.push(entry)
					}

					const items = lockedItems.concat(unlockedItems)
					return { items, total: items.length }
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to search systemvoices", error)
		}
	})

	.patch(
		"unlock/:id",
		validateParams(
			z.object({
				id: boundedIdParam
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.chunithm_version
				const { id } = c.req.valid("param")

				const allowed = await hasGameVersionWebAccess(userId, "chunithm", version)
				const catalog = await getStaticSystemVoiceCatalog(version, allowed)
				if (!catalog.byId.has(id)) {
					throw new HTTPException(404, {
						message: "Systemvoice not found"
					})
				}

				const [ownershipResult] = await db.execute<Row[]>(
					`SELECT 1 FROM chuni_item_item WHERE "user" = ? AND "itemId" = ? AND "itemKind" = 9`,
					[userId, id]
				)

				if (ownershipResult.length > 0) {
					throw new HTTPException(400, {
						message: "You already own this systemvoice"
					})
				}

				await db.execute<ResultHeader>(
					`INSERT INTO chuni_item_item ("user", "itemId", "itemKind", stock, "isValid")
					VALUES (?, ?, 9, 1, true)
					ON CONFLICT DO NOTHING`,
					[userId, id]
				)

				invalidateUserResponsePrefix(`userbox:${userId}:chuni_systemvoice:`)
				return c.json({ message: "Systemvoice unlocked successfully" })
			} catch (error) {
				throw rethrowWithMessage("Failed to unlock systemvoice", error)
			}
		}
	)

export default routes
