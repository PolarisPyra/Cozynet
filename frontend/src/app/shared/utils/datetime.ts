const JST_OFFSET_MS = 9 * 60 * 60 * 1000
const SQL_OR_ISO_JST_RE =
	/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?/

export interface DateParts {
	date: string
	time: string
}

const DEFAULT_DATE_PARTS: DateParts = { date: "—", time: "—" }

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n))

const shortDateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "short" })
const shortTimeFmt = new Intl.DateTimeFormat(undefined, { timeStyle: "short" })
const mmmDYFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" })
const mmmDDYFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", year: "numeric" })
const tzNameFmt = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })

/** Parses a SQL or ISO-like JST wall-clock timestamp (fixed UTC+9, no DST) into UTC epoch ms. */
export const parseJstTimestampToMillis = (raw: string | null | undefined): number | null => {
	if (!raw) return null
	const m = SQL_OR_ISO_JST_RE.exec(raw.trim())
	if (!m) return null
	const year = Number(m[1])
	const month = Number(m[2])
	const day = Number(m[3])
	const hour = m[4] ? Number(m[4]) : 0
	const minute = m[5] ? Number(m[5]) : 0
	const second = m[6] ? Number(m[6]) : 0
	const ms = m[7] ? Number(m[7].slice(0, 3).padEnd(3, "0")) : 0
	const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms) - JST_OFFSET_MS
	return Number.isFinite(utcMs) ? utcMs : null
}

/** Formats a local Date into `{ date: "MM/dd/yyyy", time: "h:mm a" }`. */
const formatLocalParts = (d: Date): DateParts => {
	const month = pad2(d.getMonth() + 1)
	const day = pad2(d.getDate())
	const year = d.getFullYear()
	const hours24 = d.getHours()
	const ampm = hours24 >= 12 ? "PM" : "AM"
	const hours12 = hours24 % 12 || 12
	const minutes = pad2(d.getMinutes())
	return {
		date: `${month}/${day}/${year}`,
		time: `${hours12}:${minutes} ${ampm}`
	}
}

/** Converts a JST SQL or ISO timestamp string into local `{ date, time }` parts. */
export const formatJstToLocalParts = (raw: string | null | undefined): DateParts => {
	const ms = parseJstTimestampToMillis(raw)
	if (ms === null) return DEFAULT_DATE_PARTS
	return formatLocalParts(new Date(ms))
}

/** Formats a JST SQL timestamp into localized `"DATE_SHORT · TIME_SIMPLE"`. */
export const formatJstDateTimeShort = (raw: string | null | undefined): string | null => {
	const ms = parseJstTimestampToMillis(raw)
	if (ms === null) return null
	const d = new Date(ms)
	return `${shortDateFmt.format(d)} · ${shortTimeFmt.format(d)}`
}

/** Formats a profile last-played timestamp (JST SQL or ISO) into `"MMM d, yyyy"`. */
export const formatLastPlayedDate = (raw: string | null | undefined): string | null => {
	if (!raw) return null
	const jstMs = parseJstTimestampToMillis(raw)
	if (jstMs !== null) return mmmDYFmt.format(new Date(jstMs))
	const parsed = Date.parse(raw)
	if (Number.isFinite(parsed)) return mmmDYFmt.format(new Date(parsed))
	return null
}

/** Formats epoch milliseconds into local `"yyyy-LL-dd HH:mm"`. */
export const formatMillisYmdHm = (ms: number): string => {
	const d = new Date(ms)
	return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** Parses build date `"yyyy-MM-dd"` and `"h:mm a"` in UTC and formats in local time. */
export const formatUtcBuildDateTime = (ymd: string, time12: string): { date: string; time: string } => {
	const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim())
	const tm = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(time12.trim())
	if (!dm || !tm) return { date: ymd, time: time12 }

	let hour = Number(tm[1]) % 12
	if (tm[3].toUpperCase() === "PM") hour += 12
	const d = new Date(Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), hour, Number(tm[2])))
	if (Number.isNaN(d.getTime())) return { date: ymd, time: time12 }

	const tzPart = tzNameFmt.formatToParts(d).find(p => p.type === "timeZoneName")?.value ?? ""
	const hours24 = d.getHours()
	const ampm = hours24 >= 12 ? "PM" : "AM"
	const hours12 = hours24 % 12 || 12
	return {
		date: mmmDDYFmt.format(d),
		time: `${hours12}:${pad2(d.getMinutes())} ${ampm}${tzPart ? ` ${tzPart}` : ""}`
	}
}
