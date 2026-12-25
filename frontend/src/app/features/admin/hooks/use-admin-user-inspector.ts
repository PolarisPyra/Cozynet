import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "@/app/shared/utils"
import type { PermissionGameKey } from "@/app/shared/utils/permissions"
import type { DianaCapability, DianaRestrictionScope } from "@/app/shared/utils/rbac"

export interface AdminUserEffectiveAccess {
	game: PermissionGameKey
	webN0Allowed: boolean
	cabN0Allowed: boolean
	source: string
	publicMaxInternalVersion: number
	publicMaxRomVersion: number
	enforceWebGate: boolean
	enforceCabinetGate: boolean
}

export interface AdminUserCard {
	id: number
	user: number
	access_code: string
	created_date: string
	is_locked: boolean | number
	is_banned: boolean | number
	cardType: "aime" | "eamuse"
}

export interface AdminUserSummary {
	user: {
		id: number
		username: string | null
		email: string | null
		permissions: number
		created_date: string | null
		last_login_date: string | null
		suspend_expire_time: string | null
	}
	roles: string[]
	effectiveCapabilities: DianaCapability[]
	maxRank: number
	effectiveAccess: AdminUserEffectiveAccess[]
	restrictions: {
		id: number
		scope: DianaRestrictionScope
		game: PermissionGameKey | null
		reason: string
		note: string | null
		expiresAt: string | null
		createdAt: string
	}[]
	cards: AdminUserCard[]
	arcades: {
		id: number
		name: string | null
		nickname: string | null
		machineId: number | null
		serial: string | null
		pcbid: string | null
	}[]
	recentAudit: {
		id: number
		actorUser: number | null
		actorUsername: string | null
		action: string
		resourceType: string
		resourceId: string | null
		detail: string | null
		createdAt: string
	}[]
}

export interface AdminUserOptions {
	hideAimeCard: boolean
	chunithm: {
		unlockAllSongs: boolean
		maxTickets: boolean
	}
	popn: {
		musicPhase: number
		extraStagePhase: number
		tataitePonponPhase: number
		forceUnlockSongs: boolean
		forceUnlockDeco: boolean
		enableTimePlayMode: boolean
		enableLicenses: boolean
	}
}

const parseErrorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
	return body?.message || body?.error || fallback
}

export function useAdminUserSummary(userId: number | null) {
	return useQuery({
		queryKey: ["admin-user-summary", userId],
		enabled: !!userId,
		queryFn: async () => {
			if (!userId) return null
			const res = await api.admin.users[":id"].summary.$get({
				param: { id: userId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to load user summary"))
			return (await res.json()) as unknown as AdminUserSummary
		}
	})
}

export function useRevokeUserSessions() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async (userId: number) => {
			const res = await api.admin.users[":id"]["revoke-sessions"].$post({
				param: { id: userId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to revoke sessions"))
			return await res.json()
		},
		onSuccess: (_, userId) => {
			toast.success("Active sessions revoked")
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", userId] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to revoke sessions")
		}
	})
}

export function useLockUserCard() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			cardId,
			cardType,
			locked
		}: {
			userId: number
			cardId: number
			cardType: "aime" | "eamuse"
			locked: boolean
		}) => {
			const res = await api.admin.users[":id"].cards[":cardId"].lock.$post({
				param: { id: userId.toString(), cardId: cardId.toString() },
				json: { cardType, locked }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to update card lock"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success(variables.locked ? "Card locked" : "Card unlocked")
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to update card lock")
		}
	})
}

export function useUnbindUserCard() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			cardId,
			cardType
		}: {
			userId: number
			cardId: number
			cardType: "aime" | "eamuse"
		}) => {
			const res = await api.admin.users[":id"].cards[":cardId"].$delete({
				param: { id: userId.toString(), cardId: cardId.toString() },
				query: { cardType }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to unbind card"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Card unbound")
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to unbind card")
		}
	})
}

export function useAdminUserOptions(userId: number | null) {
	return useQuery({
		queryKey: ["admin-user-options", userId],
		enabled: !!userId,
		queryFn: async () => {
			if (!userId) return null
			const res = await api.admin.users[":id"].options.$get({
				param: { id: userId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to fetch user options"))
			return (await res.json()) as AdminUserOptions
		}
	})
}

export function useUpdateAdminUserOptions() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			data
		}: {
			userId: number
			data: {
				hideAimeCard?: boolean
				chunithm?: Partial<AdminUserOptions["chunithm"]>
				popn?: Partial<AdminUserOptions["popn"]>
			}
		}) => {
			const res = await api.admin.users[":id"].options.$put({
				param: { id: userId.toString() },
				json: data
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to update user options"))
			return (await res.json()) as AdminUserOptions
		},
		onSuccess: (_, variables) => {
			toast.success("User options saved")
			queryClient.invalidateQueries({ queryKey: ["admin-user-options", variables.userId] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to update user options")
		}
	})
}
