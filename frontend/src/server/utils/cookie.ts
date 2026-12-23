import { Context } from "hono"
import { setCookie } from "hono/cookie"
import { sign } from "hono/jwt"
import { createHash } from "node:crypto"

import { DB } from "@/app/shared/types"

import { JWTPayload } from "../types"
import { GameVersions, UserMeta } from "../types/jwt"
import { getUserHideAimeCard } from "./user-options"

/** Ties a session to the password it was issued under, so changing the password ends every older session. */
export const passwordFingerprint = (passwordHash: string | null | undefined) =>
	createHash("sha256")
		.update(passwordHash ?? "")
		.digest("hex")
		.slice(0, 16)

export const MASKED_AIME_CARD_ID = "•••• •••• •••• ••••"

export const formatUserMetaForClient = (userMeta: UserMeta, hideAimeCard: boolean): UserMeta => ({
	...userMeta,
	aimeCardId: userMeta.aimeCardId ? (hideAimeCard ? MASKED_AIME_CARD_ID : userMeta.aimeCardId) : undefined,
	hideAimeCard
})

export const signAndSetCookie = async (
	c: Context,
	user: DB.AimeUser,
	card: DB.AimeCard | undefined,
	versions: GameVersions,
	hideAimeCard?: boolean
): Promise<UserMeta> => {
	const resolvedHideAimeCard = hideAimeCard ?? (await getUserHideAimeCard(user.id))
	const userMeta: UserMeta = {
		userId: user.id,
		username: user.username,
		permissions: user.permissions || 0,
		aimeCardId: card?.access_code ?? undefined,
		hideAimeCard: resolvedHideAimeCard,
		versions
	}
	// Create JWT token
	const nowMs = Date.now()
	const payload: JWTPayload = {
		user: JSON.stringify(userMeta),
		pwf: passwordFingerprint(user.password),
		issuedAt: nowMs,
		exp: Math.floor(nowMs / 1000) + 60 * 60 * 24 * 7 // 7 days expiration
	}

	const { JWT_SECRET, NODE_ENV } = process.env

	const token = await sign(payload, JWT_SECRET!)

	// Set JWT token as a host-only cookie (omit domain to prevent subdomain exposure/cookie tossing)
	setCookie(c, "auth_token", token, {
		httpOnly: true,
		secure: NODE_ENV === "production",
		sameSite: "Strict",
		maxAge: 60 * 60 * 24 * 7, // 7 days
		path: "/"
	})

	return formatUserMetaForClient(userMeta, resolvedHideAimeCard)
}

export const clearCookie = (c: Context) => {
	const { NODE_ENV } = process.env

	setCookie(c, "auth_token", "", {
		httpOnly: true,
		secure: NODE_ENV === "production",
		sameSite: "Strict",
		maxAge: 0,
		path: "/"
	})
}
