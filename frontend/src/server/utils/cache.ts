import type { Context, TypedResponse } from "hono"
import { createHash } from "node:crypto"
import { gzipSync } from "node:zlib"

import { db } from "@/server/db"
import type { Row } from "@/server/db"

type Entry = { expires: number; value: Promise<unknown> }
const MAX_STORE_ENTRIES = 1000
const SWEEP_INTERVAL_MS = 5 * 60 * 1000
const store = new Map<string, Entry>()

const evictExpiredFromMap = <V extends { expires: number }>(map: Map<string, V>, now: number) => {
	for (const [key, entry] of map) {
		if (entry.expires <= now) {
			map.delete(key)
		}
	}
}

/**
 * In-process bounded LRU memo with a TTL. Concurrent callers share the same pending load,
 * and a failed load is evicted so the next call retries.
 */
export const cached = <T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> => {
	const now = Date.now()
	const hit = store.get(key)
	if (hit && hit.expires > now) {
		store.delete(key)
		store.set(key, hit)
		return hit.value as Promise<T>
	}
	if (hit) {
		store.delete(key)
	}
	if (store.size >= MAX_STORE_ENTRIES) {
		evictExpiredFromMap(store, now)
		while (store.size >= MAX_STORE_ENTRIES) {
			store.delete(store.keys().next().value!)
		}
	}
	const value = load()
	store.set(key, { expires: now + ttlMs, value })
	value.catch(() => {
		if (store.get(key)?.value === value) store.delete(key)
	})
	return value
}

export const invalidateCacheKey = (key: string) => {
	store.delete(key)
}

export const invalidateCachePrefix = (prefix: string) => {
	for (const key of store.keys()) {
		if (key.startsWith(prefix)) store.delete(key)
	}
}

/** Static game data only changes when someone re-imports it, so a few minutes of staleness is fine. */
export const STATIC_TTL_MS = 10 * 60 * 1000
const WEB_PERM_TTL_MS = 60 * 1000

/** Whether the user may see songs locked behind disabled option packs (cozynet_web_permissions.status = 1). */
export const hasWebPermission = (userId: number): Promise<boolean> => {
	return cached(`web_perm:${userId}`, WEB_PERM_TTL_MS, async () => {
		const [rows] = await db.execute<({ status: number } & Row)[]>(
			`SELECT status FROM cozynet_web_permissions WHERE "user" = ?`,
			[userId]
		)
		return rows[0]?.status === 1
	})
}

export const invalidateWebPermission = (userId: number) => {
	store.delete(`web_perm:${userId}`)
}

export interface EncodedPayload {
	json: Uint8Array<ArrayBuffer>
	gzip: Uint8Array<ArrayBuffer> | null
	etag: string
}

const PRECOMPRESS_THRESHOLD = 1024

/**
 * Pre-serializes JSON and pre-compresses with native zlib once on cache fill,
 * so cache hits pay zero JSON.stringify and zero gzip CPU.
 */
export const encodeJsonPayload = (data: unknown, etag?: string): EncodedPayload => {
	const buf = Buffer.from(JSON.stringify(data), "utf8")
	const json = new Uint8Array(new ArrayBuffer(buf.byteLength))
	json.set(buf)

	let gzip: Uint8Array<ArrayBuffer> | null = null
	if (buf.byteLength >= PRECOMPRESS_THRESHOLD) {
		const gz = gzipSync(buf, { level: 6 })
		gzip = new Uint8Array(new ArrayBuffer(gz.byteLength))
		gzip.set(gz)
	}

	const tag = etag ?? `W/"${createHash("sha1").update(buf).digest("base64url").slice(0, 16)}"`
	return { json, gzip, etag: tag }
}

export type CachedJsonResponse<T> = Response & TypedResponse<T, 200, "json">

/** Sends a pre-encoded JSON response, handling 304 ETag revalidation and pre-compressed gzip. */
export const sendEncodedJson = <T>(
	c: Context,
	payload: EncodedPayload,
	cacheControl = "private, no-cache"
): CachedJsonResponse<T> => {
	c.header("ETag", payload.etag)
	c.header("Cache-Control", cacheControl)
	c.header("Vary", "Accept-Encoding")

	if (c.req.header("If-None-Match") === payload.etag) {
		return c.body(null, 304) as unknown as CachedJsonResponse<T>
	}

	c.header("Content-Type", "application/json; charset=utf-8")
	const acceptEncoding = c.req.header("Accept-Encoding")
	if (payload.gzip && acceptEncoding && acceptEncoding.includes("gzip")) {
		c.header("Content-Encoding", "gzip")
		c.header("Content-Length", String(payload.gzip.byteLength))
		return c.body(payload.gzip, 200) as unknown as CachedJsonResponse<T>
	}

	c.header("Content-Length", String(payload.json.byteLength))
	return c.body(payload.json, 200) as unknown as CachedJsonResponse<T>
}

/**
 * Caches a pre-serialized, pre-gzipped JSON response in memory with ETag support.
 */
export const cachedJsonResponse = async <T>(
	c: Context,
	key: string,
	ttlMs: number,
	load: () => Promise<T>,
	cacheControl = "private, max-age=60, stale-while-revalidate=300"
): Promise<CachedJsonResponse<T>> => {
	const payload = await cached<EncodedPayload>(`resp:${key}`, ttlMs, async () => {
		const data = await load()
		return encodeJsonPayload(data)
	})
	return sendEncodedJson<T>(c, payload, cacheControl)
}

// Bounded LRU cache for per-user pre-encoded JSON responses (userbox searches, ratings, etc.)
type LruEntry = { expires: number; value: Promise<EncodedPayload> }
const lruStore = new Map<string, LruEntry>()
const LRU_MAX = 256

export const cachedUserJsonResponse = async <T>(
	c: Context,
	key: string,
	ttlMs: number,
	load: () => Promise<T>,
	cacheControl = "private, no-cache"
): Promise<CachedJsonResponse<T>> => {
	const now = Date.now()
	const hit = lruStore.get(key)
	let payloadPromise: Promise<EncodedPayload>
	if (hit && hit.expires > now) {
		lruStore.delete(key)
		lruStore.set(key, hit)
		payloadPromise = hit.value
	} else {
		payloadPromise = load().then(data => encodeJsonPayload(data))
		lruStore.delete(key)
		lruStore.set(key, { expires: now + ttlMs, value: payloadPromise })
		payloadPromise.catch(() => {
			if (lruStore.get(key)?.value === payloadPromise) lruStore.delete(key)
		})
		while (lruStore.size > LRU_MAX) {
			lruStore.delete(lruStore.keys().next().value!)
		}
	}
	const payload = await payloadPromise
	return sendEncodedJson<T>(c, payload, cacheControl)
}

export const invalidateUserResponsePrefix = (prefix: string) => {
	for (const key of lruStore.keys()) {
		if (key.startsWith(prefix)) lruStore.delete(key)
	}
}

type UserEntry = { fingerprint: string; value: Promise<EncodedPayload> }
const userStore = new Map<string, UserEntry>()
/** Score histories can be a few MB each (pre-gzipped ~100-400KB), so keep only the most recently used ones. */
const USER_CACHE_MAX = 32

const PLAYLOG_TABLES = ["chuni_score_playlog", "ongeki_score_playlog", "mai2_playlog", "popn_playlog"] as const
export type PlaylogTable = (typeof PLAYLOG_TABLES)[number]

const FINGERPRINT_TTL_MS = 5 * 1000
type FingerprintEntry = { expires: number; value: Promise<string> }
const fingerprintStore = new Map<string, FingerprintEntry>()

const queryPlaylogFingerprint = (table: PlaylogTable, userId: number) => {
	switch (table) {
		case "chuni_score_playlog":
			return db.execute<({ n: number; last: number } & Row)[]>(
				`SELECT count(*) AS n, COALESCE(MAX(id), 0) AS last FROM chuni_score_playlog WHERE "user" = ?`,
				[userId]
			)
		case "ongeki_score_playlog":
			return db.execute<({ n: number; last: number } & Row)[]>(
				`SELECT count(*) AS n, COALESCE(MAX(id), 0) AS last FROM ongeki_score_playlog WHERE "user" = ?`,
				[userId]
			)
		case "mai2_playlog":
			return db.execute<({ n: number; last: number } & Row)[]>(
				`SELECT count(*) AS n, COALESCE(MAX(id), 0) AS last FROM mai2_playlog WHERE "user" = ?`,
				[userId]
			)
		case "popn_playlog":
			return db.execute<({ n: number; last: number } & Row)[]>(
				`SELECT count(*) AS n, COALESCE(MAX(id), 0) AS last FROM popn_playlog WHERE user_id = ?`,
				[userId]
			)
	}
}

/** Changes whenever the user's play history does (a new play or an import adds rows). */
const playlogFingerprint = (table: PlaylogTable, userId: number): Promise<string> => {
	if (!PLAYLOG_TABLES.includes(table)) throw new Error(`unknown playlog table ${table}`)
	const fpKey = `${table}:${userId}`
	const now = Date.now()
	const hit = fingerprintStore.get(fpKey)
	if (hit && hit.expires > now) return hit.value

	const value = queryPlaylogFingerprint(table, userId).then(([rows]) => `${rows[0].n}.${rows[0].last}`)

	fingerprintStore.set(fpKey, { expires: now + FINGERPRINT_TTL_MS, value })
	value.catch(() => {
		if (fingerprintStore.get(fpKey)?.value === value) fingerprintStore.delete(fpKey)
	})
	while (fingerprintStore.size > 512) {
		fingerprintStore.delete(fingerprintStore.keys().next().value!)
	}
	return value
}

export const invalidatePlaylogCache = (table: PlaylogTable, userId: number) => {
	const key = `${table}:${userId}`
	fingerprintStore.delete(key)
	userStore.delete(key)
}

/**
 * Serves a user's score history from a pre-serialized, pre-gzipped in-memory cache while unchanged,
 * and lets the browser revalidate with an ETag.
 */
export const cachedPlaylogResponse = async <T>(
	c: Context,
	table: PlaylogTable,
	userId: number,
	variant: string,
	load: () => Promise<T>
): Promise<CachedJsonResponse<T>> => {
	const bucket = Math.floor(Date.now() / STATIC_TTL_MS)
	const fingerprint = `${await playlogFingerprint(table, userId)}.${variant}.${bucket}`
	const etag = `W/"${table}-${userId}-${fingerprint}"`

	c.header("ETag", etag)
	c.header("Cache-Control", "private, no-cache")
	c.header("Vary", "Accept-Encoding")
	if (c.req.header("If-None-Match") === etag) {
		return c.body(null, 304) as unknown as CachedJsonResponse<T>
	}

	const key = `${table}:${userId}`
	const hit = userStore.get(key)
	let payloadPromise: Promise<EncodedPayload>
	if (hit && hit.fingerprint === fingerprint) {
		userStore.delete(key)
		userStore.set(key, hit)
		payloadPromise = hit.value
	} else {
		payloadPromise = load().then(data => encodeJsonPayload(data, etag))
		userStore.delete(key)
		userStore.set(key, { fingerprint, value: payloadPromise })
		payloadPromise.catch(() => {
			if (userStore.get(key)?.value === payloadPromise) userStore.delete(key)
		})
		while (userStore.size > USER_CACHE_MAX) {
			userStore.delete(userStore.keys().next().value!)
		}
	}

	const payload = await payloadPromise
	return sendEncodedJson<T>(c, payload, "private, no-cache")
}

// Periodically sweep expired entries across TTL maps so stale entries don't linger in memory.
const sweepTimer = setInterval(() => {
	const now = Date.now()
	evictExpiredFromMap(store, now)
	evictExpiredFromMap(lruStore, now)
	evictExpiredFromMap(fingerprintStore, now)
}, SWEEP_INTERVAL_MS)
sweepTimer.unref()
