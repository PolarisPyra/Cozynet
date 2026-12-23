import { DB, DaphnisUserOptionKey } from "@/app/shared/types"
import { type Connection, type ResultHeader, type Row, db } from "@/server/db"

const parseBooleanOption = (value: string | number | null | undefined, fallback: boolean): boolean => {
	if (value === null || value === undefined) return fallback
	const normalized = String(value).trim().toLowerCase()
	if (normalized === "0" || normalized === "false") return false
	if (normalized === "1" || normalized === "true") return true
	return fallback
}

type QueryExecutor = Pick<Connection, "execute">

const HIDE_CARD_TTL_MS = 60 * 1000
const hideCardCache = new Map<number, { expires: number; value: Promise<boolean> }>()

/**
 * Returns whether the user's Aime card access code should be hidden in the UI.
 * Defaults to true (hidden) and seeds the option in cozynet_user_option if missing.
 */
export const getUserHideAimeCard = async (userId: number, conn: QueryExecutor = db): Promise<boolean> => {
	if (conn === db) {
		const now = Date.now()
		const hit = hideCardCache.get(userId)
		if (hit && hit.expires > now) return hit.value

		const value = (async () => {
			const [rows] = await db.execute<(Pick<DB.DaphnisUserOption, "value"> & Row)[]>(
				`SELECT value FROM cozynet_user_option WHERE "user" = ? AND "key" = ?`,
				[userId, DaphnisUserOptionKey.HideAimeCard]
			)

			if (rows.length === 0) {
				await db.execute<ResultHeader>(
					`INSERT INTO cozynet_user_option ("user", "key", value) VALUES (?, ?, ?) ON CONFLICT ("user", "key") DO NOTHING`,
					[userId, DaphnisUserOptionKey.HideAimeCard, "1"]
				)
				return true
			}

			return parseBooleanOption(rows[0]?.value, true)
		})()

		hideCardCache.set(userId, { expires: now + HIDE_CARD_TTL_MS, value })
		value.catch(() => {
			if (hideCardCache.get(userId)?.value === value) hideCardCache.delete(userId)
		})
		while (hideCardCache.size > 1000) {
			hideCardCache.delete(hideCardCache.keys().next().value!)
		}
		return value
	}

	const [rows] = await conn.execute<(Pick<DB.DaphnisUserOption, "value"> & Row)[]>(
		`SELECT value FROM cozynet_user_option WHERE "user" = ? AND "key" = ?`,
		[userId, DaphnisUserOptionKey.HideAimeCard]
	)

	if (rows.length === 0) {
		await conn.execute<ResultHeader>(
			`INSERT INTO cozynet_user_option ("user", "key", value) VALUES (?, ?, ?) ON CONFLICT ("user", "key") DO NOTHING`,
			[userId, DaphnisUserOptionKey.HideAimeCard, "1"]
		)
		return true
	}

	return parseBooleanOption(rows[0]?.value, true)
}

export const setUserHideAimeCard = async (
	userId: number,
	hideAimeCard: boolean,
	conn: QueryExecutor = db
): Promise<boolean> => {
	await conn.execute<ResultHeader>(
		`
			INSERT INTO cozynet_user_option ("user", "key", value)
			VALUES (?, ?, ?)
			ON CONFLICT ("user", "key") DO UPDATE SET value = EXCLUDED.value
		`,
		[userId, DaphnisUserOptionKey.HideAimeCard, hideAimeCard ? "1" : "0"]
	)

	hideCardCache.set(userId, { expires: Date.now() + HIDE_CARD_TTL_MS, value: Promise.resolve(hideAimeCard) })
	return hideAimeCard
}
