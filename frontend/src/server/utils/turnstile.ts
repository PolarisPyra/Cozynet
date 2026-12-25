import { HTTPException } from "hono/http-exception"

import { getClientIpFromHeaders } from "@/server/utils/client-ip"

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
const TURNSTILE_TIMEOUT_MS = 5000

if (
	process.env.NODE_ENV === "production" &&
	Boolean(process.env.TURNSTILE_SITE_KEY) !== Boolean(process.env.TURNSTILE_SECRET_KEY)
) {
	console.error(
		"[SECURITY] Turnstile misconfigured in production: TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must both be set."
	)
}

export const isTurnstileVerificationEnabled = () => Boolean(process.env.TURNSTILE_SITE_KEY || process.env.TURNSTILE_SECRET_KEY)

export const verifyTurnstileToken = async (token: string | undefined, headers: Headers) => {
	const siteKey = process.env.TURNSTILE_SITE_KEY
	const secret = process.env.TURNSTILE_SECRET_KEY

	if (!siteKey && !secret) return

	if (!siteKey || !secret) {
		console.error(
			"[SECURITY] Turnstile misconfigured: TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must both be set."
		)
		throw new HTTPException(503, {
			message: "Turnstile is misconfigured"
		})
	}

	if (!token) {
		throw new HTTPException(400, {
			message: "Turnstile verification is required"
		})
	}

	const remoteip = getClientIpFromHeaders(headers) ?? undefined
	let response: Response
	try {
		response = await fetch(TURNSTILE_VERIFY_URL, {
			method: "POST",
			headers: {
				"Content-Type": "application/json"
			},
			body: JSON.stringify({
				secret,
				response: token,
				...(remoteip ? { remoteip } : {})
			}),
			signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS)
		})
	} catch {
		throw new HTTPException(502, {
			message: "Turnstile verification failed"
		})
	}

	if (!response.ok) {
		throw new HTTPException(502, {
			message: "Turnstile verification failed"
		})
	}

	const result = (await response.json()) as {
		success?: boolean
		hostname?: string
	}

	if (!result.success) {
		throw new HTTPException(400, {
			message: "Turnstile verification failed"
		})
	}

	if (process.env.NODE_ENV === "production" && process.env.DOMAIN) {
		const expectedHostname = process.env.DOMAIN.trim().toLowerCase().replace(/:\d+$/, "")
		const verifiedHostname = result.hostname?.trim().toLowerCase()
		if (!verifiedHostname || verifiedHostname !== expectedHostname) {
			throw new HTTPException(400, {
				message: "Turnstile verification failed"
			})
		}
	}
}
