import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { DB } from "@/app/shared/types"
import { accessCodeSchema, eamuseAccessCodeSchema } from "@/app/shared/types/validation/auth"
import { type ExecutableConnection, db } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { formatUserMetaForClient } from "@/server/utils/cookie"
import { rethrowWithMessage } from "@/server/utils/error"
import { getUserHideAimeCard } from "@/server/utils/user-options"
import type { ResultHeader, Row } from "@/server/db"

type CardTable = "aime_card" | "eamuse_card"

type LockedCardRow = {
	id: number
	user: number
	is_locked: number | boolean
	is_banned: number | boolean
	last_login_date: string | Date | null
	pin?: string | null
} & Row

const isUniqueViolation = (error: unknown): boolean =>
	typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505"

const bindCard = async (connection: ExecutableConnection, table: CardTable, accessCode: string, userId: number) => {
	const [cards] =
		table === "eamuse_card"
			? await connection.execute<LockedCardRow[]>(
					`SELECT id, "user", is_locked, is_banned, last_login_date, pin FROM eamuse_card WHERE access_code = ? FOR UPDATE`,
					[accessCode]
				)
			: await connection.execute<LockedCardRow[]>(
					`SELECT id, "user", is_locked, is_banned, last_login_date FROM aime_card WHERE access_code = ? FOR UPDATE`,
					[accessCode]
				)

	const card = cards[0]
	if (card && card.user !== userId) {
		if (
			card.is_locked ||
			card.is_banned ||
			card.last_login_date !== null ||
			(card.pin !== null && card.pin !== undefined)
		) {
			throw new HTTPException(409, { message: "Card already bound to another user" })
		}

		const [users] = await connection.execute<(DB.AimeUser & Row)[]>(
			"SELECT id FROM aime_user WHERE id = ? AND (username IS NOT NULL OR password IS NOT NULL)",
			[card.user]
		)
		if (users.length > 0) throw new HTTPException(409, { message: "Card already bound to another user" })

		// The access code alone is not proof of ownership, so a card with any play data, balance, or arcade ownership stays with its player
		const [played] = await connection.execute<Row[]>(
			`SELECT 1 FROM chuni_profile_data WHERE "user" = ?
			 UNION ALL SELECT 1 FROM ongeki_profile_data WHERE "user" = ?
			 UNION ALL SELECT 1 FROM mai2_profile_detail WHERE "user" = ?
			 UNION ALL SELECT 1 FROM idac_profile WHERE "user" = ?
			 UNION ALL SELECT 1 FROM popn_profile WHERE "user" = ?
			 UNION ALL SELECT 1 FROM popn_playlog WHERE user_id = ?
			 UNION ALL SELECT 1 FROM paseli_balance WHERE "user" = ?
			 UNION ALL SELECT 1 FROM arcade_owner WHERE "user" = ?
			 LIMIT 1`,
			[card.user, card.user, card.user, card.user, card.user, card.user, card.user, card.user]
		)
		if (played.length > 0) throw new HTTPException(409, { message: "Card already bound to another user" })

		if (table === "eamuse_card") {
			await connection.execute<ResultHeader>(`UPDATE eamuse_card SET "user" = ? WHERE id = ?`, [userId, card.id])
		} else {
			await connection.execute<ResultHeader>(`UPDATE aime_card SET "user" = ? WHERE id = ?`, [userId, card.id])
		}
		return card.id
	}

	if (card) return card.id

	const [result] =
		table === "eamuse_card"
			? await connection.execute<ResultHeader>(
					`INSERT INTO eamuse_card ("user", access_code, created_date, is_locked, is_banned, memo) VALUES (?, ?, NOW(), false, false, '') RETURNING id`,
					[userId, accessCode]
				)
			: await connection.execute<ResultHeader>(
					`INSERT INTO aime_card ("user", access_code, created_date, is_locked, is_banned, memo) VALUES (?, ?, NOW(), false, false, '') RETURNING id`,
					[userId, accessCode]
				)
	return result.insertId
}

const UserRoutes = new Hono()
	.post("/verify", async c => {
		try {
			const hideAimeCard = c.payload.userId ? await getUserHideAimeCard(c.payload.userId) : true
			return c.json(formatUserMetaForClient(c.payload, hideAimeCard))
		} catch (error) {
			throw rethrowWithMessage("Failed to verify user", error)
		}
	})
	// User card management routes
	.get("/cards", async c => {
		try {
			const { userId } = c.payload
			if (!userId) throw new HTTPException(403)

			const [cards] = await db.execute<(DB.UserCard & Row)[]>(
				`SELECT id, "user", access_code, idm, created_date, last_login_date, is_locked, is_banned, memo,
					'allnet' AS card_type, NULL AS is_primary
				 FROM aime_card WHERE "user" = ?
				 UNION ALL
				 SELECT id, "user", access_code, idm, created_date, last_login_date, is_locked, is_banned, memo,
						'eamuse' AS card_type,
						EXISTS (
							SELECT 1 FROM aime_card primary_card
							WHERE primary_card."user" = eamuse_card."user"
							  AND primary_card.primary_eamuse_card = eamuse_card.id
						) AS is_primary
				 FROM eamuse_card WHERE "user" = ?
				 ORDER BY created_date ASC, id ASC`,
				[userId, userId]
			)

			return c.json({ cards })
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch user cards", error)
		}
	})
	.post(
		"/cards/bind",
		validateJson(
			z
				.object({
					accessCode: accessCodeSchema.optional(),
					eamuseAccessCode: eamuseAccessCodeSchema.optional()
				})
				.refine(value => value.accessCode || value.eamuseAccessCode, {
					message: "An ALL.NET access code or e-amusement code is required"
				})
		),
		async c => {
			try {
				const { userId } = c.payload
				const { accessCode, eamuseAccessCode } = c.req.valid("json")

				if (!userId) throw new HTTPException(403)
				const connection = (await db.getConnection()) as ExecutableConnection
				try {
					await connection.beginTransaction()
					if (accessCode) await bindCard(connection, "aime_card", accessCode, userId)
					if (eamuseAccessCode) {
						const eamuseCardId = await bindCard(connection, "eamuse_card", eamuseAccessCode, userId)
						const [primaryCandidates] = await connection.execute<(Pick<DB.AimeCard, "id"> & Row)[]>(
							`SELECT id FROM aime_card WHERE "user" = ? AND primary_eamuse_card IS NULL ORDER BY id ASC LIMIT 1`,
							[userId]
						)
						if (eamuseCardId && primaryCandidates[0]) {
							await connection.execute<ResultHeader>(
								`UPDATE aime_card SET primary_eamuse_card = ? WHERE id = ? AND "user" = ? AND primary_eamuse_card IS NULL`,
								[eamuseCardId, primaryCandidates[0].id, userId]
							)
						}
					}
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				return c.json({ success: true })
			} catch (error) {
				if (isUniqueViolation(error)) {
					throw new HTTPException(409, { message: "Card already bound to another user" })
				}
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to bind card", error)
			}
		}
	)
	.post(
		"/cards/unbind",
		validateJson(
			z
				.object({
					accessCode: accessCodeSchema.optional(),
					eamuseAccessCode: eamuseAccessCodeSchema.optional()
				})
				.refine(value => value.accessCode || value.eamuseAccessCode, {
					message: "An ALL.NET access code or e-amusement code is required"
				})
		),
		async c => {
			try {
				const { userId } = c.payload
				const { accessCode, eamuseAccessCode } = c.req.valid("json")

				if (!userId) throw new HTTPException(403)

				const [result] = accessCode
					? await db.execute<ResultHeader>(
							`DELETE FROM aime_card WHERE "user" = ? AND access_code = ? AND is_banned = false AND is_locked = false`,
							[userId, accessCode]
						)
					: await db.execute<ResultHeader>(
							`DELETE FROM eamuse_card WHERE "user" = ? AND access_code = ? AND is_banned = false AND is_locked = false`,
							[userId, eamuseAccessCode!]
						)

				if (result.affectedRows === 0)
					throw new HTTPException(404, { message: "Card not found, not bound to your account, or locked" })

				return c.json({ success: true })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to unbind card", error)
			}
		}
	)
export { UserRoutes }
