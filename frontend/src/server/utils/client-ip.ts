import type { Context } from "hono"

/**
 * Extracts the trusted client IP from proxy headers.
 * Nginx overwrites X-Real-IP with the peer address; the leftmost X-Forwarded-For
 * entry is client-controlled, so we fall back to the rightmost entry appended by the proxy.
 */
export const getClientIpFromHeaders = (headers: Headers): string | null => {
	const realIp = headers.get("x-real-ip")?.trim()
	if (realIp) return realIp.slice(0, 64)

	const forwardedFor = headers.get("x-forwarded-for")
	if (forwardedFor) {
		const rightmost = forwardedFor.split(",").pop()?.trim()
		if (rightmost) return rightmost.slice(0, 64)
	}

	return null
}

export const getClientIp = (c: Context): string | null => {
	const realIp = c.req.header("x-real-ip")?.trim()
	if (realIp) return realIp.slice(0, 64)

	const forwardedFor = c.req.header("x-forwarded-for")
	if (forwardedFor) {
		const rightmost = forwardedFor.split(",").pop()?.trim()
		if (rightmost) return rightmost.slice(0, 64)
	}

	return null
}
