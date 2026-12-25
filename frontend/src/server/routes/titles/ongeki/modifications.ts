import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { db } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { invalidateUserResponsePrefix } from "@/server/utils/cache"
import { hasGameVersionWebAccess } from "@/server/utils/permissions"
import { rethrowWithMessage } from "@/server/utils/error"
import type { Row } from "@/server/db"

interface CardCountResult {
	cards: number
	level: number
}

const ALLOWED_REWARD_ITEM_KINDS = new Set([2, 3, 17, 19])

const OngekiModsRoutes = new Hono()
	.post(
		"unlockcards",
		validateJson(
			z.object({
				version: z.number().int().min(1).max(99).optional()
			})
		),
		async c => {
			const conn = await db.getConnection()
			try {
				const { userId, versions } = c.payload
				const version = versions.ongeki_version
				if (!Number.isInteger(version) || version < 1) {
					throw new HTTPException(400, { message: "Invalid Ongeki version" })
				}
				const allowed = await hasGameVersionWebAccess(userId, "ongeki", version)

				await conn.beginTransaction()

				await conn.execute(
					`
						INSERT INTO ongeki_user_card
							("user", "cardId", "digitalStock", "analogStock", level, "maxLevel", exp, "printCount", "useCount", "isNew", "kaikaDate", "choKaikaDate", "skillId", "isAcquired", created)
						SELECT DISTINCT ON (c."cardId")
							?, c."cardId", 5, 0, 70, 70, 0, 0, 0, false, '2021-01-01 00:00:00.0', '2021-01-01 00:00:00.0', c."choKaikaSkillId", true, '2021-01-01 00:00:00.0'
						FROM ongeki_static_cards AS c
						LEFT JOIN ongeki_static_opt o ON c.opt = o.id
						WHERE c.version <= ?
							AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
						ORDER BY c."cardId", c.version DESC
						ON CONFLICT ("user", "cardId") DO UPDATE SET
							"digitalStock" = 5,
							level = 70,
							"maxLevel" = 70,
							"kaikaDate" = GREATEST('2021-01-01 00:00:00.0', ongeki_user_card."kaikaDate"),
							"choKaikaDate" = GREATEST('2021-01-01 00:00:00.0', ongeki_user_card."choKaikaDate"),
							"skillId" = EXCLUDED."skillId",
							"isAcquired" = true,
							created = GREATEST('2021-01-01 00:00:00.0', ongeki_user_card.created)
				`,
					[userId, version, allowed]
				)

				await conn.execute(
					`
						UPDATE ongeki_user_card uc
						SET
							"digitalStock" = 11,
							level = 100,
							"maxLevel" = 100
						FROM ongeki_static_cards sc
						LEFT JOIN ongeki_static_opt o ON sc.opt = o.id
						WHERE uc."cardId" = sc."cardId"
							AND uc."user" = ?
							AND sc.version <= ?
							AND sc.rarity = 0
							AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
					`,
					[userId, version, allowed]
				)

				const [result] = await conn.execute<(CardCountResult & Row)[]>(
					`
					SELECT COUNT(id) AS cards, level
					FROM ongeki_user_card
					WHERE "user" = ?
					GROUP BY level
				`,
					[userId]
				)

				await conn.commit()
				invalidateUserResponsePrefix(`ongeki_cards:${userId}:`)

				// Return the card count result as JSON, but with a success status code
				return c.json({ result })
			} catch (error) {
				await conn.rollback()
				throw rethrowWithMessage("Failed to unlock Ongeki cards", error)
			} finally {
				conn.release()
			}
		}
	)

	.post(
		"unlockspecificitem",
		validateJson(
			z.object({
				itemKind: z
					.number()
					.int()
					.refine(kind => ALLOWED_REWARD_ITEM_KINDS.has(kind), {
						message: "Invalid item kind"
					}),
				version: z.number().int().min(1).max(99).optional()
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const version = versions.ongeki_version
				if (!Number.isInteger(version) || version < 1) {
					throw new HTTPException(400, { message: "Invalid Ongeki version" })
				}
				const { itemKind } = c.req.valid("json")
				const allowed = await hasGameVersionWebAccess(userId, "ongeki", version)

				await db.execute(
					`
					INSERT INTO ongeki_user_item
						("user", "itemKind", "itemId", stock, "isValid")
					SELECT
						?, r."itemKind", r."itemId", 1, true
					FROM ongeki_static_rewards r
					LEFT JOIN ongeki_static_opt o ON r.opt = o.id
					WHERE r.version = ? AND r."itemKind" = ?
						AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
					ON CONFLICT DO NOTHING
				`,
					[userId, version, itemKind, allowed]
				)

				invalidateUserResponsePrefix(`userbox:ongeki_nameplate:${userId}:`)
				return new Response()
			} catch (error) {
				throw rethrowWithMessage("Failed to unlock specific Ongeki item", error)
			}
		}
	)

	.post("unlockallitems", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.ongeki_version
			if (!Number.isInteger(version) || version < 1) {
				throw new HTTPException(400, { message: "Invalid Ongeki version" })
			}
			const allowed = await hasGameVersionWebAccess(userId, "ongeki", version)

			const itemKinds = [2, 3, 17, 19]
			for (const itemKind of itemKinds) {
				await db.execute(
					`
						INSERT INTO ongeki_user_item
							("user", "itemKind", "itemId", stock, "isValid")
						SELECT
							?, r."itemKind", r."itemId", 1, true
						FROM ongeki_static_rewards r
						LEFT JOIN ongeki_static_opt o ON r.opt = o.id
						WHERE r.version = ? AND r."itemKind" = ?
							AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
						ON CONFLICT DO NOTHING
				`,
					[userId, version, itemKind, allowed]
				)
			}
			invalidateUserResponsePrefix(`userbox:ongeki_nameplate:${userId}:`)
			return new Response()
		} catch (error) {
			throw rethrowWithMessage("Failed to unlock all Ongeki items", error)
		}
	})

export { OngekiModsRoutes }
