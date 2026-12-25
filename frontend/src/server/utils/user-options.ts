import { type Connection, type ResultHeader, type Row, db } from "@/server/db"

type QueryExecutor = Pick<Connection, "execute">

const HIDE_CARD_TTL_MS = 60 * 1000
const hideCardCache = new Map<number, { expires: number; value: Promise<boolean> }>()

export const invalidateHideAimeCardCache = (userId: number) => {
	hideCardCache.delete(userId)
}

/**
 * Returns whether the user's Aime card access code should be hidden in the UI.
 * Backed by diana_user_settings (defaults to true without writing on read).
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
			if (rows.length === 0) return true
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
	if (rows.length === 0) return true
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

	// Avoid poisoning the cache before an uncommitted transaction commits.
	if (conn === db) {
		hideCardCache.set(userId, { expires: Date.now() + HIDE_CARD_TTL_MS, value: Promise.resolve(hideAimeCard) })
	}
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

export const DEFAULT_CHUNI_USER_OPTIONS: ChuniUserOptions = {
	unlockAllSongs: false,
	maxTickets: false
}

export const getChuniUserOptions = async (userId: number, conn: QueryExecutor = db): Promise<ChuniUserOptions> => {
	const [rows] = await conn.execute<({ unlock_all_songs: boolean; max_tickets: boolean } & Row)[]>(
		`SELECT unlock_all_songs, max_tickets
		FROM diana_chuni_user_options
		WHERE "user" = ?
		LIMIT 1`,
		[userId]
	)
	const row = rows[0]
	if (!row) return { ...DEFAULT_CHUNI_USER_OPTIONS }
	return {
		unlockAllSongs: Boolean(row.unlock_all_songs),
		maxTickets: Boolean(row.max_tickets)
	}
}

export const updateChuniUserOptions = async (
	userId: number,
	patch: Partial<ChuniUserOptions>,
	conn: QueryExecutor = db
): Promise<ChuniUserOptions> => {
	const [res] = await conn.execute<ResultHeader>(
		`INSERT INTO diana_chuni_user_options ("user", unlock_all_songs, max_tickets, updated_at)
		VALUES (?, COALESCE(?, false), COALESCE(?, false), NOW())
		ON CONFLICT ("user") DO UPDATE SET
			unlock_all_songs = COALESCE(?, diana_chuni_user_options.unlock_all_songs),
			max_tickets = COALESCE(?, diana_chuni_user_options.max_tickets),
			updated_at = NOW()
		RETURNING unlock_all_songs, max_tickets`,
		[
			userId,
			patch.unlockAllSongs ?? null,
			patch.maxTickets ?? null,
			patch.unlockAllSongs ?? null,
			patch.maxTickets ?? null
		]
	)
	const row = res.rows[0]
	return {
		unlockAllSongs: Boolean(row?.unlock_all_songs),
		maxTickets: Boolean(row?.max_tickets)
	}
}

export const setChuniUserOption = async (
	userId: number,
	field: "unlock_all_songs" | "max_tickets",
	enabled: boolean,
	conn: QueryExecutor = db
): Promise<void> => {
	if (field === "unlock_all_songs") {
		await updateChuniUserOptions(userId, { unlockAllSongs: enabled }, conn)
		return
	}
	await updateChuniUserOptions(userId, { maxTickets: enabled }, conn)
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
	musicPhase: 8,
	extraStagePhase: 4,
	tataitePonponPhase: 12,
	forceUnlockSongs: true,
	forceUnlockDeco: true,
	enableTimePlayMode: false,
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
	const [res] = await conn.execute<ResultHeader>(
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
		) VALUES (
			?, ?, ?, ?, ?, ?, ?, ?, NOW()
		)
		ON CONFLICT ("user") DO UPDATE SET
			force_unlock_songs = COALESCE(?, diana_popn_user_options.force_unlock_songs),
			force_unlock_deco = COALESCE(?, diana_popn_user_options.force_unlock_deco),
			enable_time_play_mode = COALESCE(?, diana_popn_user_options.enable_time_play_mode),
			enable_licenses = COALESCE(?, diana_popn_user_options.enable_licenses),
			music_phase = COALESCE(?, diana_popn_user_options.music_phase),
			extra_stage_phase = COALESCE(?, diana_popn_user_options.extra_stage_phase),
			tataite_ponpon_phase = COALESCE(?, diana_popn_user_options.tataite_ponpon_phase),
			updated_at = NOW()
		RETURNING
			music_phase,
			extra_stage_phase,
			tataite_ponpon_phase,
			force_unlock_songs,
			force_unlock_deco,
			enable_time_play_mode,
			enable_licenses`,
		[
			userId,
			patch.forceUnlockSongs ?? DEFAULT_POPN_WEB_OPTIONS.forceUnlockSongs,
			patch.forceUnlockDeco ?? DEFAULT_POPN_WEB_OPTIONS.forceUnlockDeco,
			patch.enableTimePlayMode ?? DEFAULT_POPN_WEB_OPTIONS.enableTimePlayMode,
			patch.enableLicenses ?? DEFAULT_POPN_WEB_OPTIONS.enableLicenses,
			patch.musicPhase ?? DEFAULT_POPN_WEB_OPTIONS.musicPhase,
			patch.extraStagePhase ?? DEFAULT_POPN_WEB_OPTIONS.extraStagePhase,
			patch.tataitePonponPhase ?? DEFAULT_POPN_WEB_OPTIONS.tataitePonponPhase,
			patch.forceUnlockSongs ?? null,
			patch.forceUnlockDeco ?? null,
			patch.enableTimePlayMode ?? null,
			patch.enableLicenses ?? null,
			patch.musicPhase ?? null,
			patch.extraStagePhase ?? null,
			patch.tataitePonponPhase ?? null
		]
	)
	const row = res.rows[0]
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
