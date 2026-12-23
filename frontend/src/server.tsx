/** @jsxImportSource hono/jsx */
import "dotenv/config"
import { serve } from "@hono/node-server"
import { serveStatic } from "@hono/node-server/serve-static"
import { type Context, Hono } from "hono"
import { rateLimiter } from "hono-rate-limiter"
import { bodyLimit } from "hono/body-limit"
import { cors } from "hono/cors"
import { csrf } from "hono/csrf"
import { HTTPException } from "hono/http-exception"
import { jsxRenderer } from "hono/jsx-renderer"
import { jwt } from "hono/jwt"
import { logger } from "hono/logger"
import { secureHeaders } from "hono/secure-headers"
import { ZodError } from "zod"

import { nativeCompress } from "./server/middleware/compress"
import { jwtPayloadMiddleware } from "./server/middleware/jwtPayload"
import { Routes, UnprotectedRoutes } from "./server/routes"

const { NODE_ENV, CLIENT_PORT, DOMAIN, JWT_SECRET, SERVER_PORT, CDN_URL, ENABLE_RATE_LIMIT } = process.env
const isProduction = NODE_ENV === "production"

if (isProduction && (!JWT_SECRET || JWT_SECRET.length < 32)) {
	throw new Error("JWT_SECRET must be set and at least 32 characters long in production")
}
if (!JWT_SECRET) {
	throw new Error("JWT_SECRET environment variable must be set")
}

const protocol = isProduction ? "https" : "http"
const port = isProduction ? "" : `:${CLIENT_PORT}`
const origin = `${protocol}://${DOMAIN}${port}`

let cdnOrigin: string | undefined
if (CDN_URL) {
	try {
		cdnOrigin = new URL(CDN_URL).origin
	} catch {
		// Ignore malformed CDN_URL
	}
}

const SCORE_IMPORT_PATHS = new Set(["/api/chunithm/scoreExporter/import", "/api/ongeki/scoreExporter/import"])

const defaultApiBodyLimit = bodyLimit({
	maxSize: 512 * 1024, // 512 KB default API limit
	onError: c => c.json({ error: "Payload too large" }, 413)
})

const scoreImportBodyLimit = bodyLimit({
	maxSize: 5 * 1024 * 1024, // 5 MB limit for score imports
	onError: c => c.json({ error: "Payload too large" }, 413)
})

const server = new Hono()
	.use(
		"*",
		cors({
			origin: [origin],
			credentials: true,
			allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
			allowHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"]
		})
	)
	.use(
		"*",
		csrf({
			origin: requestOrigin => {
				const allowedOrigins = [origin]
				return allowedOrigins.includes(requestOrigin)
			}
		})
	)
	.use(
		secureHeaders({
			xFrameOptions: "DENY",
			contentSecurityPolicy: {
				defaultSrc: ["'self'"],
				scriptSrc: [
					"'self'",
					"https://challenges.cloudflare.com",
					...(isProduction ? [] : ["'unsafe-inline'", "'unsafe-eval'"])
				],
				styleSrc: ["'self'", "'unsafe-inline'"],
				imgSrc: ["'self'", "data:", "blob:", ...(cdnOrigin ? [cdnOrigin] : [])],
				fontSrc: ["'self'", "data:", ...(cdnOrigin ? [cdnOrigin] : [])],
				mediaSrc: ["'self'", "blob:", ...(cdnOrigin ? [cdnOrigin] : [])],
				connectSrc: [
					"'self'",
					"https://kamai.tachi.ac",
					"https://challenges.cloudflare.com",
					...(cdnOrigin ? [cdnOrigin] : [])
				],
				frameSrc: ["https://challenges.cloudflare.com"],
				objectSrc: ["'none'"],
				baseUri: ["'self'"],
				formAction: ["'self'"],
				frameAncestors: ["'none'"]
			}
		})
	)
	.use(logger())
	.onError((err, c) => {
		if (err instanceof HTTPException) {
			return c.json({ error: err.message }, err.status)
		}

		if (err instanceof ZodError) {
			return c.json({ error: err.issues[0]?.message ?? "Invalid request" }, 400)
		}

		return c.json({ error: isProduction ? "Internal server error" : err.message }, 500)
	})
	.use(nativeCompress())
	.use("/api/*", (c, next) =>
		SCORE_IMPORT_PATHS.has(c.req.path) ? scoreImportBodyLimit(c, next) : defaultApiBodyLimit(c, next)
	)

// Nginx overwrites X-Real-IP with the peer address; the leftmost X-Forwarded-For entry is client-controlled,
// so fall back to the rightmost entry (the one appended by the proxy)
const clientIpKey = (c: Context) =>
	c.req.header("x-real-ip")?.trim() || c.req.header("x-forwarded-for")?.split(",").pop()?.trim() || "unknown"

const clientIpAndUserKey = (c: Context) => `${clientIpKey(c)}:${c.payload?.userId ?? "anon"}`

const rateLimitingEnabled = isProduction || ENABLE_RATE_LIMIT === "true"

// Apply rate limiting to unprotected & general API routes (enabled in prod, or via ENABLE_RATE_LIMIT=true)
if (rateLimitingEnabled) {
	// Stricter limit for auth endpoints
	server.use(
		"/api/login",
		rateLimiter({
			windowMs: 15 * 60 * 1000, // 15 minutes
			limit: 10, // 10 attempts per 15 minutes
			standardHeaders: "draft-6",
			message: "Too many login attempts. Please try again later.",
			keyGenerator: clientIpKey
		})
	)

	server.use(
		"/api/signup",
		rateLimiter({
			windowMs: 60 * 60 * 1000, // 1 hour
			limit: 5, // 5 attempts per hour
			standardHeaders: "draft-6",
			message: "Too many signup attempts. Please try again later.",
			keyGenerator: clientIpKey
		})
	)

	// General API rate limit
	server.use(
		"/api/*",
		rateLimiter({
			windowMs: 1 * 60 * 1000, // 1 minute
			limit: 100, // 100 requests per minute
			standardHeaders: "draft-6",
			message: "Rate limit exceeded. Please slow down.",
			keyGenerator: clientIpKey
		})
	)
}

server
	.route("/api", UnprotectedRoutes)
	.use("/api/*", jwt({ secret: JWT_SECRET, cookie: "auth_token", alg: "HS256" }))
	.use("/api/*", jwtPayloadMiddleware())

if (rateLimitingEnabled) {
	server.use(
		"/api/common/profile/password",
		rateLimiter({
			windowMs: 15 * 60 * 1000, // 15 minutes
			limit: 10, // 10 attempts per 15 minutes per IP+user
			standardHeaders: "draft-6",
			message: "Too many password change attempts. Please try again later.",
			keyGenerator: clientIpAndUserKey
		})
	)

	const cardBindRateLimiter = rateLimiter({
		windowMs: 15 * 60 * 1000, // 15 minutes
		limit: 15, // 15 attempts per 15 minutes per IP+user
		standardHeaders: "draft-6",
		message: "Too many card bind attempts. Please try again later.",
		keyGenerator: clientIpAndUserKey
	})
	server.use("/api/users/cards/bind", cardBindRateLimiter)
	server.use("/api/common/users/cards/bind", cardBindRateLimiter)

	const scoreImportRateLimiter = rateLimiter({
		windowMs: 15 * 60 * 1000, // 15 minutes
		limit: 10, // 10 imports per 15 minutes per IP+user
		standardHeaders: "draft-6",
		message: "Too many score import attempts. Please try again later.",
		keyGenerator: clientIpAndUserKey
	})
	server.use("/api/chunithm/scoreExporter/import", scoreImportRateLimiter)
	server.use("/api/ongeki/scoreExporter/import", scoreImportRateLimiter)
}

server
	.route("/api", Routes)
	.use("/public/*", serveStatic({ root: "./public" }))
	.use("/assets/*", serveStatic({ root: "./public/assets" }))
	.get(
		"/*",
		jsxRenderer(() => (
			<html lang="en">
				<head>
					<meta charSet="utf-8" />
					<meta name="viewport" content="width=device-width, initial-scale=1" />
					<title>Thamyris</title>
				</head>
				<body>
					<div id="root"></div>
					<script type="module" src="/src/client.tsx"></script>
				</body>
			</html>
		))
	)

serve({
	fetch: server.fetch,
	// Default to 127.0.0.1 in production so only nginx can reach the API unless SERVER_HOST overrides it
	hostname: process.env.SERVER_HOST || (isProduction ? "127.0.0.1" : undefined),
	port: Number(SERVER_PORT) || 3000
})

export default server
