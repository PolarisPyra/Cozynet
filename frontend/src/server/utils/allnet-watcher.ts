import type { PermissionGameKey } from "@/app/shared/utils/permissions"
import { db } from "@/server/db"
import type { ResultHeader, Row } from "@/server/db"
import { getVersionCatalog } from "@/server/utils/version-catalog"

const ALLNET_VER_LIST_URL = "https://sls-tech.jp/allnet/ver_list.html"
const FEED_SOURCE = "allnet_ver_list"

export interface ParsedAllnetEntry {
	game: PermissionGameKey
	gameCode: string
	observedTitle: string
	observedRom: number
	observedPatch: string
	observedDate: string | null
}

export interface FeedObservationRecord {
	id: number
	source: string
	game: PermissionGameKey
	gameCode: string
	observedTitle: string
	observedRom: number
	observedPatch: string
	observedDate: string | null
	status: "pending" | "applied" | "ignored"
	firstSeenAt: string
	lastSeenAt: string
	resolvedBy: number | null
	resolvedByUsername: string | null
	resolvedAt: string | null
}

interface TitleMatcher {
	game: PermissionGameKey
	gameCode: string
	test: (title: string) => boolean
}

const TITLE_MATCHERS: readonly TitleMatcher[] = [
	{
		game: "chunithm",
		gameCode: "SDHD",
		test: t => /^CHUNITHM/i.test(t)
	},
	{
		game: "ongeki",
		gameCode: "SDDT",
		test: t => t.includes("オンゲキ") || /^O\.N\.G\.E\.K\.I\./i.test(t)
	},
	{
		game: "maimaidx",
		gameCode: "SDEZ",
		test: t => t.includes("maimaiでらっくす") || /^maimai\s*DX/i.test(t)
	},
	{
		game: "idac",
		gameCode: "SDGT",
		test: t => t.includes("頭文字D THE ARCADE") || /Initial\s*D\s+THE\s+ARCADE/i.test(t)
	}
]

const stripHtml = (raw: string): string =>
	raw
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<[^>]+>/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&nbsp;/g, " ")
		.replace(/[ \t]+/g, " ")
		.trim()

const parseDateFromText = (text: string): string | null => {
	const match = text.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/)
	if (!match) return null
	const [, y, m, d] = match
	const year = Number(y)
	const month = Number(m)
	const day = Number(d)
	if (year < 2010 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
		return null
	}
	return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

const parseRomFromText = (text: string): number | null => {
	const match = text.match(/Ver\.?\s*(?:DX)?\s*(\d+)\.(\d{2})/i)
	if (!match) return null
	const major = Number(match[1])
	const minor = Number(match[2])
	if (!Number.isInteger(major) || !Number.isInteger(minor)) return null
	return major * 100 + minor
}

const parsePatchFromText = (text: string): string => {
	const match = text.match(/Ver\.?\s*(?:DX)?\d+\.\d{2}(?:-[A-Z0-9]+)?/i)
	return match ? match[0].replace(/\s+/g, "") : ""
}

/**
 * Pure read-only HTML parser for https://sls-tech.jp/allnet/ver_list.html.
 * Extracts only the public retail version cards matching games Diana supports.
 */
export const parseAllnetVerListHtml = (html: string): ParsedAllnetEntry[] => {
	const results: ParsedAllnetEntry[] = []
	const seenGames = new Set<PermissionGameKey>()

	// Split on Bootstrap card containers used by sls-tech.jp/allnet/ver_list.html.
	const cardChunks = html.split(/<div[^>]+class="[^"]*\bcard\b[^"]*"[^>]*>/i).slice(1)
	for (const chunk of cardChunks) {
		const text = stripHtml(chunk)
		if (!text) continue

		const matcher = TITLE_MATCHERS.find(m => m.test(text))
		if (!matcher || seenGames.has(matcher.game)) continue

		const observedRom = parseRomFromText(text)
		if (observedRom === null) continue

		// Extract clean title line (first non-empty line before date/notes).
		const firstLine =
			text
				.split("\n")
				.map(line => line.trim())
				.find(Boolean) ?? text.slice(0, 120)

		const observedTitle = firstLine.slice(0, 160)
		const observedPatch = parsePatchFromText(text)
		const observedDate = parseDateFromText(text)

		seenGames.add(matcher.game)
		results.push({
			game: matcher.game,
			gameCode: matcher.gameCode,
			observedTitle,
			observedRom,
			observedPatch,
			observedDate
		})
	}

	return results
}

type ObservationRow = {
	id: number
	source: string
	game: string
	game_code: string
	observed_title: string
	observed_rom: number
	observed_patch: string
	observed_date: string | Date | null
	status: string
	first_seen_at: string | Date
	last_seen_at: string | Date
	resolved_by: number | null
	resolvedByUsername: string | null
	resolved_at: string | Date | null
} & Row

const formatDateOnly = (v: string | Date | null | undefined): string | null => {
	if (!v) return null
	if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10)
	const s = String(v)
	return s.length >= 10 ? s.slice(0, 10) : s
}

const formatTs = (v: string | Date | null | undefined): string => {
	if (!v) return ""
	if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString()
	return String(v)
}

export const listFeedObservations = async (): Promise<FeedObservationRecord[]> => {
	const [rows] = await db.execute<ObservationRow[]>(
		`SELECT
			o.id,
			o.source,
			o.game,
			o.game_code,
			o.observed_title,
			o.observed_rom,
			o.observed_patch,
			o.observed_date,
			o.status,
			o.first_seen_at,
			o.last_seen_at,
			o.resolved_by,
			u.username AS "resolvedByUsername",
			o.resolved_at
		FROM diana_version_feed_observations o
		LEFT JOIN aime_user u ON u.id = o.resolved_by
		ORDER BY
			CASE o.status WHEN 'pending' THEN 0 WHEN 'applied' THEN 1 ELSE 2 END ASC,
			o.last_seen_at DESC,
			o.id DESC
		LIMIT 100`
	)

	return rows.map(r => ({
		id: Number(r.id),
		source: String(r.source),
		game: String(r.game) as PermissionGameKey,
		gameCode: String(r.game_code),
		observedTitle: String(r.observed_title),
		observedRom: Number(r.observed_rom),
		observedPatch: String(r.observed_patch ?? ""),
		observedDate: formatDateOnly(r.observed_date),
		status: (r.status === "applied" || r.status === "ignored" ? r.status : "pending") as
			| "pending"
			| "applied"
			| "ignored",
		firstSeenAt: formatTs(r.first_seen_at),
		lastSeenAt: formatTs(r.last_seen_at),
		resolvedBy: r.resolved_by !== null && r.resolved_by !== undefined ? Number(r.resolved_by) : null,
		resolvedByUsername: r.resolvedByUsername ? String(r.resolvedByUsername) : null,
		resolvedAt: r.resolved_at ? formatTs(r.resolved_at) : null
	}))
}

/**
 * Fetches the public sls-tech.jp ALL.Net version list HTML (read-only),
 * diffs it against diana_game_versions, and records observations without
 * modifying any live version policy automatically.
 */
export const syncAllnetRetailFeed = async () => {
	const controller = new AbortController()
	const timeout = setTimeout(() => controller.abort(), 12000)

	let html: string
	try {
		const res = await fetch(ALLNET_VER_LIST_URL, {
			signal: controller.signal,
			headers: {
				"User-Agent": "DianaVersionWatcher/1.0 (+read-only-check)",
				Accept: "text/html,application/xhtml+xml"
			}
		})
		if (!res.ok) {
			throw new Error(`ALL.Net version page returned HTTP ${res.status}`)
		}
		html = await res.text()
	} finally {
		clearTimeout(timeout)
	}

	const parsed = parseAllnetVerListHtml(html)
	const catalog = await getVersionCatalog()
	let newPendingCount = 0

	for (const entry of parsed) {
		const gameVersions = catalog.byGame[entry.game] ?? []
		const highestKnownMaxRom = gameVersions.reduce((max, v) => Math.max(max, v.jpMaxRom), -1)
		const alreadyCovered = entry.observedRom <= highestKnownMaxRom
		const initialStatus = alreadyCovered ? "applied" : "pending"

		const [existing] = await db.execute<({ id: number; status: string } & Row)[]>(
			`SELECT id, status
			FROM diana_version_feed_observations
			WHERE source = ? AND game = ? AND observed_rom = ? AND observed_patch = ?
			LIMIT 1`,
			[FEED_SOURCE, entry.game, entry.observedRom, entry.observedPatch]
		)

		if (existing[0]) {
			await db.execute<ResultHeader>(
				`UPDATE diana_version_feed_observations
				SET observed_title = ?,
					observed_date = COALESCE(?, observed_date),
					last_seen_at = NOW()
				WHERE id = ?`,
				[entry.observedTitle, entry.observedDate, Number(existing[0].id)]
			)
		} else {
			await db.execute<ResultHeader>(
				`INSERT INTO diana_version_feed_observations
					(source, game, game_code, observed_title, observed_rom, observed_patch, observed_date, status, first_seen_at, last_seen_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
				[
					FEED_SOURCE,
					entry.game,
					entry.gameCode,
					entry.observedTitle,
					entry.observedRom,
					entry.observedPatch,
					entry.observedDate,
					initialStatus
				]
			)
			if (initialStatus === "pending") {
				newPendingCount++
			}
		}
	}

	const observations = await listFeedObservations()
	return {
		fetchedAt: new Date().toISOString(),
		matchedCount: parsed.length,
		newPendingCount,
		parsed,
		observations
	}
}
