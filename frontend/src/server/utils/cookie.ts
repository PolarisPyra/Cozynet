import { Context } from "hono"
import { setCookie } from "hono/cookie"
import { sign } from "hono/jwt"
import { createHash } from "node:crypto"

import { DB, UserRole } from "@/app/shared/types"
import { hasAnyAdminCapability } from "@/app/shared/utils/rbac"

import { JWTPayload } from "../types"
import { GameVersions, UserMeta } from "../types/jwt"
import { loadUserRbacState, type UserRbacState } from "./rbac"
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
	hideAimeCard?: boolean,
	rbacState?: UserRbacState
): Promise<UserMeta> => {
	const [resolvedHideAimeCard, rbac] = await Promise.all([
		hideAimeCard !== undefined ? Promise.resolve(hideAimeCard) : getUserHideAimeCard(user.id),
		rbacState ? Promise.resolve(rbacState) : loadUserRbacState(user.id)
	])
	const resolvedPermissions =
		rbac.maxRank >= 80 || hasAnyAdminCapability(rbac.capabilities) ? UserRole.Admin : UserRole.User
	const userMeta: UserMeta = {
		userId: user.id,
		username: user.username,
		permissions: resolvedPermissions,
		roles: rbac.roles,
		capabilities: rbac.capabilities,
		maxRank: rbac.maxRank,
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
