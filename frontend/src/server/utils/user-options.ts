import { type Connection, type ResultHeader, type Row, db } from "@/server/db"

type QueryExecutor = Pick<Connection, "execute">

const HIDE_CARD_TTL_MS = 60 * 1000
const hideCardCache = new Map<number, { expires: number; value: Promise<boolean> }>()

/**
 * Returns whether the user's Aime card access code should be hidden in the UI.
 * Backed by diana_user_settings (defaults to true).
 */
export const getUserHideAimeCard = async (userId: number, conn: QueryExecutor = db): Promise<boolean> => {
	if (conn === db) {
		const now = Date.now()
		const hit = hideCardCache.get(userId)
		if (hit && hit.expires > now) return hit.value

		const value = (async () => {
			const [rows] = await db.execute<({ hide_aime_card: boolean } & Row)[]>(
				`SELECT hide_aime_card FROM diana_user_settings WHERE "user" = ? LIMIT 1`,
				[userId]
			)

			if (rows.length === 0) {
				await db.execute<ResultHeader>(
					`INSERT INTO diana_user_settings ("user", hide_aime_card) VALUES (?, true) ON CONFLICT ("user") DO NOTHING`,
					[userId]
				)
				return true
			}

			return Boolean(rows[0]?.hide_aime_card)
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

	const [rows] = await conn.execute<({ hide_aime_card: boolean } & Row)[]>(
		`SELECT hide_aime_card FROM diana_user_settings WHERE "user" = ? LIMIT 1`,
		[userId]
	)

	if (rows.length === 0) {
		await conn.execute<ResultHeader>(
			`INSERT INTO diana_user_settings ("user", hide_aime_card) VALUES (?, true) ON CONFLICT ("user") DO NOTHING`,
			[userId]
		)
		return true
	}

	return Boolean(rows[0]?.hide_aime_card)
}

export const setUserHideAimeCard = async (
	userId: number,
	hideAimeCard: boolean,
	conn: QueryExecutor = db
): Promise<boolean> => {
	await conn.execute<ResultHeader>(
		`INSERT INTO diana_user_settings ("user", hide_aime_card, updated_at)
		VALUES (?, ?, NOW())
		ON CONFLICT ("user") DO UPDATE SET
			hide_aime_card = EXCLUDED.hide_aime_card,
			updated_at = NOW()`,
		[userId, hideAimeCard]
	)

	hideCardCache.set(userId, { expires: Date.now() + HIDE_CARD_TTL_MS, value: Promise.resolve(hideAimeCard) })
	return hideAimeCard
}

export const revokeUserSessionsBefore = async (
	userId: number,
	timestampMs: number,
	conn: QueryExecutor = db
): Promise<void> => {
	await conn.execute<ResultHeader>(
		`INSERT INTO diana_user_settings ("user", session_revoked_before, updated_at)
		VALUES (?, ?, NOW())
		ON CONFLICT ("user") DO UPDATE SET
			session_revoked_before = EXCLUDED.session_revoked_before,
			updated_at = NOW()`,
		[userId, timestampMs]
	)
}

export interface ChuniUserOptions {
	unlockAllSongs: boolean
	maxTickets: boolean
}

export const setChuniUserOption = async (
	userId: number,
	field: "unlock_all_songs" | "max_tickets",
	enabled: boolean,
	conn: QueryExecutor = db
): Promise<void> => {
	if (field === "unlock_all_songs") {
		await conn.execute<ResultHeader>(
			`INSERT INTO diana_chuni_user_options ("user", unlock_all_songs, updated_at)
			VALUES (?, ?, NOW())
			ON CONFLICT ("user") DO UPDATE SET
				unlock_all_songs = EXCLUDED.unlock_all_songs,
				updated_at = NOW()`,
			[userId, enabled]
		)
		return
	}
	await conn.execute<ResultHeader>(
		`INSERT INTO diana_chuni_user_options ("user", max_tickets, updated_at)
		VALUES (?, ?, NOW())
		ON CONFLICT ("user") DO UPDATE SET
			max_tickets = EXCLUDED.max_tickets,
			updated_at = NOW()`,
		[userId, enabled]
	)
}

export interface PopnUserOptions {
	musicPhase: number
	extraStagePhase: number
	tataitePonponPhase: number
	forceUnlockSongs: boolean
	forceUnlockDeco: boolean
	enableTimePlayMode: boolean
	enableLicenses: boolean
}

export const DEFAULT_POPN_WEB_OPTIONS: PopnUserOptions = {
	musicPhase: 7,
	extraStagePhase: 0,
	tataitePonponPhase: 0,
	forceUnlockSongs: true,
	forceUnlockDeco: true,
	enableTimePlayMode: true,
	enableLicenses: true
}

export const getPopnUserOptions = async (userId: number, conn: QueryExecutor = db): Promise<PopnUserOptions> => {
	const [rows] = await conn.execute<
		({
			music_phase: number
			extra_stage_phase: number
			tataite_ponpon_phase: number
			force_unlock_songs: boolean
			force_unlock_deco: boolean
			enable_time_play_mode: boolean
			enable_licenses: boolean
		} & Row)[]
	>(
		`SELECT
			music_phase,
			extra_stage_phase,
			tataite_ponpon_phase,
			force_unlock_songs,
			force_unlock_deco,
			enable_time_play_mode,
			enable_licenses
		FROM diana_popn_user_options
		WHERE "user" = ?
		LIMIT 1`,
		[userId]
	)
	const row = rows[0]
	if (!row) return { ...DEFAULT_POPN_WEB_OPTIONS }
	return {
		musicPhase: Number(row.music_phase),
		extraStagePhase: Number(row.extra_stage_phase),
		tataitePonponPhase: Number(row.tataite_ponpon_phase),
		forceUnlockSongs: Boolean(row.force_unlock_songs),
		forceUnlockDeco: Boolean(row.force_unlock_deco),
		enableTimePlayMode: Boolean(row.enable_time_play_mode),
		enableLicenses: Boolean(row.enable_licenses)
	}
}

export const updatePopnUserOptions = async (
	userId: number,
	patch: Partial<PopnUserOptions>,
	conn: QueryExecutor = db
): Promise<PopnUserOptions> => {
	const current = await getPopnUserOptions(userId, conn)
	const next: PopnUserOptions = {
		musicPhase: patch.musicPhase ?? current.musicPhase,
		extraStagePhase: patch.extraStagePhase ?? current.extraStagePhase,
		tataitePonponPhase: patch.tataitePonponPhase ?? current.tataitePonponPhase,
		forceUnlockSongs: patch.forceUnlockSongs ?? current.forceUnlockSongs,
		forceUnlockDeco: patch.forceUnlockDeco ?? current.forceUnlockDeco,
		enableTimePlayMode: patch.enableTimePlayMode ?? current.enableTimePlayMode,
		enableLicenses: patch.enableLicenses ?? current.enableLicenses
	}

	await conn.execute<ResultHeader>(
		`INSERT INTO diana_popn_user_options (
			"user",
			force_unlock_songs,
			force_unlock_deco,
			enable_time_play_mode,
			enable_licenses,
			music_phase,
			extra_stage_phase,
			tataite_ponpon_phase,
			updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
		ON CONFLICT ("user") DO UPDATE SET
			force_unlock_songs = EXCLUDED.force_unlock_songs,
			force_unlock_deco = EXCLUDED.force_unlock_deco,
			enable_time_play_mode = EXCLUDED.enable_time_play_mode,
			enable_licenses = EXCLUDED.enable_licenses,
			music_phase = EXCLUDED.music_phase,
			extra_stage_phase = EXCLUDED.extra_stage_phase,
			tataite_ponpon_phase = EXCLUDED.tataite_ponpon_phase,
			updated_at = NOW()`,
		[
			userId,
			next.forceUnlockSongs,
			next.forceUnlockDeco,
			next.enableTimePlayMode,
			next.enableLicenses,
			next.musicPhase,
			next.extraStagePhase,
			next.tataitePonponPhase
		]
	)
	return next
}
