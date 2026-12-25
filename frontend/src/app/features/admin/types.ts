import type { PermissionGameKey } from "@/app/shared/utils/permissions"
import type { DianaRestrictionScope } from "@/app/shared/utils/rbac"

export interface AdminUserListCard {
	id: number
	user: number
	access_code: string
	created_date: string
	is_locked: boolean | number
	is_banned: boolean | number
	cardType?: "aime" | "eamuse"
}

export interface AdminUserListArcade {
	user: number
	id: number
	name: string | null
	nickname: string | null
	machineId: number | null
	serial: string | null
	pcbid: string | null
}

export interface AdminUserActiveRestrictionSummary {
	id: number
	scope: DianaRestrictionScope
	game: PermissionGameKey | null
	reason: string
	expiresAt: string | null
}

export interface UserWithDetails {
	id: number
	username: string | null
	email: string | null
	permissions: number
	isBanned?: boolean
	isRestricted?: boolean
	activeRestrictions?: AdminUserActiveRestrictionSummary[]
	roles?: string[]
	maxRank?: number
	created_date: string | null
	last_login_date: string | null
	suspend_expire_time: string | null
	cards: AdminUserListCard[]
	arcades: AdminUserListArcade[]
	gameUsernames: {
		chunithm: string | null
		ongeki: string | null
		maimaidx: string | null
		idac?: string | null
		popn?: string | null
	}
	versionPermissionCount?: number
}

export type UserQuickFilter = "all" | "restricted" | "locked" | "staff" | "version_rules" | "inactive"

export const formatDateTimeLocal = (date: Date): string => {
	const pad = (n: number) => String(n).padStart(2, "0")
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export const getExpiryInputFromHours = (hours: number | null): string => {
	if (hours === null) return ""
	return formatDateTimeLocal(new Date(Date.now() + hours * 3600 * 1000))
}

export const getUserLabel = (username: string | null, id: number) => username || `User #${id}`

export const getArcadeLabel = (arcade: { id: number; name: string | null; nickname: string | null }) =>
	arcade.nickname || arcade.name || `Arcade #${arcade.id}`

export const isUserInactive = (user: UserWithDetails): boolean => {
	const g = user.gameUsernames
	return !g.chunithm && !g.ongeki && !g.maimaidx && !g.idac && !g.popn
}
