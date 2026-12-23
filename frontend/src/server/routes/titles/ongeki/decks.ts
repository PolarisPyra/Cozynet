import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import type { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { rethrowWithMessage } from "@/server/utils/error"
import type { Row } from "@/server/db"

const INT32_MAX = 2_147_483_647

const OngekiDecksRoutes = new Hono()
	.get("/", async c => {
		try {
			const { userId } = c.payload

			const [decks] = await db.execute<(Row & DB.OngekiUserDeck)[]>(
				`SELECT * FROM ongeki_user_deck WHERE "user" = ? ORDER BY "deckId" ASC`,
				[userId]
			)

			return c.json({ decks })
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch Ongeki decks", error)
		}
	})
	.post(
		"/update",
		validateJson(
			z.object({
				deckId: z.number().int().min(1).max(10),
				cardId1: z.number().int().min(0).max(INT32_MAX),
				cardId2: z.number().int().min(0).max(INT32_MAX),
				cardId3: z.number().int().min(0).max(INT32_MAX)
			})
		),
		async c => {
			try {
				const { userId } = c.payload
				const { deckId, cardId1, cardId2, cardId3 } = c.req.valid("json")

				const nonZeroCards = [...new Set([cardId1, cardId2, cardId3].filter(id => id !== 0))]
				if (nonZeroCards.length > 0) {
					const [ownedRows] = await db.execute<({ cardId: number } & Row)[]>(
						`SELECT "cardId"
						FROM ongeki_user_card
						WHERE "user" = ?
							AND "cardId" = ANY(?::int[])
							AND ("isAcquired" = true OR "digitalStock" > 0 OR "analogStock" > 0)`,
						[userId, nonZeroCards]
					)
					const ownedSet = new Set(ownedRows.map(r => r.cardId))
					for (const cardId of nonZeroCards) {
						if (!ownedSet.has(cardId)) {
							throw new HTTPException(403, { message: "You don't own one or more selected cards" })
						}
					}
				}

				// Check if deck exists
				const [existing] = await db.execute<Row[]>(
					`SELECT id FROM ongeki_user_deck WHERE "user" = ? AND "deckId" = ?`,
					[userId, deckId]
				)

				if (existing.length > 0) {
					await db.execute(
						`UPDATE ongeki_user_deck SET "cardId1" = ?, "cardId2" = ?, "cardId3" = ? WHERE "user" = ? AND "deckId" = ?`,
						[cardId1, cardId2, cardId3, userId, deckId]
					)
				} else {
					await db.execute(
						`INSERT INTO ongeki_user_deck ("user", "deckId", "cardId1", "cardId2", "cardId3") VALUES (?, ?, ?, ?, ?)`,
						[userId, deckId, cardId1, cardId2, cardId3]
					)
				}

				return c.json({ success: true })
			} catch (error) {
				throw rethrowWithMessage("Failed to update Ongeki deck", error)
			}
		}
	)

export { OngekiDecksRoutes }
