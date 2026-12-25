import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "@/app/shared/utils"
import type { DianaCapability } from "@/app/shared/utils/rbac"

export interface AdminRoleDefinition {
	id: number
	slug: string
	name: string
	description: string
	rank: number
	isSystem: boolean
	capabilities: string[]
}

export interface AdminUserAssignedRole {
	roleId: number
	slug: string
	name: string
	description: string
	rank: number
	isSystem: boolean
	expiresAt: string | null
	grantedBy: number | null
	grantedByUsername: string | null
	note: string | null
	createdAt: string
}

export interface AdminUserCapabilityOverride {
	capability: DianaCapability
	effect: "allow" | "deny"
	expiresAt: string | null
	grantedBy: number | null
	grantedByUsername: string | null
	note: string | null
	createdAt: string
	updatedAt: string
}

export interface AdminUserAccessState {
	roles: AdminUserAssignedRole[]
	overrides: AdminUserCapabilityOverride[]
	effectiveCapabilities: DianaCapability[]
	maxRank: number
}

const parseErrorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
	return body?.message || body?.error || fallback
}

export function useAdminRoles() {
	return useQuery({
		queryKey: ["admin", "roles"],
		queryFn: async () => {
			const res = await api.admin.users.roles.$get()
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to fetch roles"))
			const data = (await res.json()) as { roles: AdminRoleDefinition[] }
			return data.roles
		}
	})
}

export function useAdminUserAccess(userId: number | null) {
	return useQuery({
		queryKey: ["admin-user-access", userId],
		queryFn: async () => {
			if (!userId) return null
			const res = await api.admin.users[":id"].access.$get({
				param: { id: userId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to fetch user access"))
			return (await res.json()) as AdminUserAccessState
		},
		enabled: !!userId
	})
}

export function useAssignUserRole() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			roleSlug,
			expiresAt,
			note
		}: {
			userId: number
			roleSlug: string
			expiresAt?: string | null
			note?: string | null
		}) => {
			const res = await api.admin.users[":id"].roles.$post({
				param: { id: userId.toString() },
				json: {
					roleSlug,
					expiresAt: expiresAt ?? null,
					note: note ?? null
				}
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to assign role"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Role assigned")
			queryClient.invalidateQueries({ queryKey: ["admin-user-access", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to assign role")
		}
	})
}

export function useRevokeUserRole() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({ userId, roleId }: { userId: number; roleId: number }) => {
			const res = await api.admin.users[":id"].roles[":roleId"].$delete({
				param: { id: userId.toString(), roleId: roleId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to revoke role"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Role revoked")
			queryClient.invalidateQueries({ queryKey: ["admin-user-access", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to revoke role")
		}
	})
}

export function useUpsertCapabilityOverride() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			capability,
			effect,
			expiresAt,
			note
		}: {
			userId: number
			capability: DianaCapability
			effect: "allow" | "deny"
			expiresAt?: string | null
			note?: string | null
		}) => {
			const res = await api.admin.users[":id"].capabilities.$put({
				param: { id: userId.toString() },
				json: {
					capability,
					effect,
					expiresAt: expiresAt ?? null,
					note: note ?? null
				}
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to save capability override"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Capability override saved")
			queryClient.invalidateQueries({ queryKey: ["admin-user-access", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to save capability override")
		}
	})
}

export function useDeleteCapabilityOverride() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({ userId, capability }: { userId: number; capability: DianaCapability }) => {
			const res = await api.admin.users[":id"].capabilities[":capability"].$delete({
				param: { id: userId.toString(), capability }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to delete capability override"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Capability override removed")
			queryClient.invalidateQueries({ queryKey: ["admin-user-access", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to delete capability override")
		}
	})
}
