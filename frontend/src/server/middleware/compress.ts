import type { MiddlewareHandler } from "hono"
import { gzip } from "node:zlib"
import { promisify } from "node:util"

const gzipAsync = promisify(gzip)

const MIN_COMPRESS_BYTES = 1024
const MAX_COMPRESS_BYTES = 10 * 1024 * 1024 // 10 MB cap to avoid buffering huge responses in memory
const COMPRESSIBLE_RE = /^(?:application\/(?:json|javascript|xml|x-javascript)|text\/|image\/svg\+xml)/i

/**
 * Native node:zlib gzip middleware.
 * Much faster than Hono's Web CompressionStream on Node.js, skips tiny or oversized payloads,
 * and passes through responses that are already pre-compressed (Content-Encoding set).
 */
export const nativeCompress = (): MiddlewareHandler => {
	return async (c, next) => {
		await next()

		const res = c.res
		if (!res || !res.body) return
		if (res.status === 204 || res.status === 304) return
		if (res.headers.has("Content-Encoding")) return

		const acceptEncoding = c.req.header("Accept-Encoding")
		if (!acceptEncoding || !acceptEncoding.includes("gzip")) return

		const contentType = res.headers.get("Content-Type")
		if (!contentType || !COMPRESSIBLE_RE.test(contentType)) return

		const contentLength = res.headers.get("Content-Length")
		if (contentLength !== null) {
			const parsedLength = Number(contentLength)
			if (Number.isFinite(parsedLength) && (parsedLength < MIN_COMPRESS_BYTES || parsedLength > MAX_COMPRESS_BYTES)) {
				return
			}
		}

		const raw = Buffer.from(await res.arrayBuffer())
		if (raw.byteLength < MIN_COMPRESS_BYTES || raw.byteLength > MAX_COMPRESS_BYTES) {
			const headers = new Headers(res.headers)
			headers.set("Content-Length", String(raw.byteLength))
			c.res = new Response(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), {
				status: res.status,
				statusText: res.statusText,
				headers
			})
			return
		}

		const compressed = await gzipAsync(raw, { level: 5 })
		const headers = new Headers(res.headers)
		headers.set("Content-Encoding", "gzip")
		headers.set("Content-Length", String(compressed.byteLength))
		const existingVary = headers.get("Vary")
		if (!existingVary) {
			headers.set("Vary", "Accept-Encoding")
		} else if (!existingVary.toLowerCase().includes("accept-encoding")) {
			headers.set("Vary", `${existingVary}, Accept-Encoding`)
		}

		c.res = new Response(new Uint8Array(compressed.buffer, compressed.byteOffset, compressed.byteLength), {
			status: res.status,
			statusText: res.statusText,
			headers
		})
	}
}
