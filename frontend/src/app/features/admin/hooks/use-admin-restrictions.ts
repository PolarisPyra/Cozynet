import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "@/app/shared/utils"
import type { PermissionGameKey } from "@/app/shared/utils/permissions"
import type { DianaRestrictionScope } from "@/app/shared/utils/rbac"

export interface AdminUserRestriction {
	id: number
	user: number
	scope: DianaRestrictionScope
	game: PermissionGameKey | null
	reason: string
	note: string | null
	expiresAt: string | null
	createdBy: number | null
	createdByUsername: string | null
	createdAt: string
	revokedAt: string | null
	revokedBy: number | null
	revokedByUsername: string | null
	revokeReason: string | null
	isActive: boolean
}

const parseErrorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
	return body?.message || body?.error || fallback
}

export function useAdminUserRestrictions(userId: number | null) {
	return useQuery({
		queryKey: ["admin-user-restrictions", userId],
		queryFn: async () => {
			if (!userId) return [] as AdminUserRestriction[]
			const res = await api.admin.users[":id"].restrictions.$get({
				param: { id: userId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to fetch restrictions"))
			const data = (await res.json()) as { restrictions: AdminUserRestriction[] }
			return data.restrictions
		},
		enabled: !!userId
	})
}

export function useCreateUserRestriction() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			scope,
			game,
			reason,
			note,
			expiresAt
		}: {
			userId: number
			scope: DianaRestrictionScope
			game?: PermissionGameKey | null
			reason: string
			note?: string | null
			expiresAt?: string | null
		}) => {
			const res = await api.admin.users[":id"].restrictions.$post({
				param: { id: userId.toString() },
				json: {
					scope,
					game: game ?? null,
					reason,
					note: note ?? null,
					expiresAt: expiresAt ?? null
				}
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to create restriction"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Restriction applied")
			queryClient.invalidateQueries({ queryKey: ["admin-user-restrictions", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to create restriction")
		}
	})
}

export function useRevokeUserRestriction() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			restrictionId,
			revokeReason
		}: {
			userId: number
			restrictionId: number
			revokeReason?: string | null
		}) => {
			const res = await api.admin.users[":id"].restrictions[":restrictionId"].revoke.$post({
				param: { id: userId.toString(), restrictionId: restrictionId.toString() },
				json: { revokeReason: revokeReason ?? null }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to revoke restriction"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Restriction revoked")
			queryClient.invalidateQueries({ queryKey: ["admin-user-restrictions", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to revoke restriction")
		}
	})
}
