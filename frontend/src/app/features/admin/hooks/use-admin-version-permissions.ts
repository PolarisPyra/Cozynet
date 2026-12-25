import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "@/app/shared/utils"
import type { PermissionGameKey } from "@/app/shared/utils/permissions"

export interface AdminVersionPermission {
	id: number
	user: number
	game: string
	version: number
	maxRomVersion: number | null
	webAccess: boolean
	gameAccess: boolean
	expiresAt: string | null
	grantedBy: number | null
	grantedByUsername: string | null
	note: string | null
	createdAt: string
	updatedAt: string
}

const parseErrorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
	return body?.message || body?.error || fallback
}

export function useAdminVersionPermissions(userId: number | null) {
	return useQuery({
		queryKey: ["admin-user-version-permissions", userId],
		queryFn: async () => {
			if (!userId) return [] as AdminVersionPermission[]
			const res = await api.admin.users[":id"]["version-permissions"].$get({
				param: { id: userId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to fetch version permissions"))
			const data = (await res.json()) as { permissions: AdminVersionPermission[] }
			return data.permissions
		},
		enabled: !!userId
	})
}

export function useUpsertAdminVersionPermission() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			game,
			version,
			maxRomVersion,
			webAccess,
			gameAccess,
			expiresAt,
			note
		}: {
			userId: number
			game: PermissionGameKey
			version: number
			maxRomVersion: number | null
			webAccess: boolean
			gameAccess: boolean
			expiresAt: string | null
			note: string | null
		}) => {
			const res = await api.admin.users[":id"]["version-permissions"].$post({
				param: { id: userId.toString() },
				json: {
					game,
					version,
					maxRomVersion,
					webAccess,
					gameAccess,
					expiresAt,
					note
				}
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to save version permission"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Version permission saved")
			queryClient.invalidateQueries({ queryKey: ["admin-user-version-permissions", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to save version permission")
		}
	})
}

export function useUpdateAdminVersionPermission() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			permId,
			data
		}: {
			userId: number
			permId: number
			data: {
				maxRomVersion?: number | null
				webAccess?: boolean
				gameAccess?: boolean
				expiresAt?: string | null
				note?: string | null
			}
		}) => {
			const res = await api.admin.users[":id"]["version-permissions"][":permId"].$patch({
				param: { id: userId.toString(), permId: permId.toString() },
				json: data
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to update version permission"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			queryClient.invalidateQueries({ queryKey: ["admin-user-version-permissions", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to update version permission")
		}
	})
}

export function useDeleteAdminVersionPermission() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({ userId, permId }: { userId: number; permId: number }) => {
			const res = await api.admin.users[":id"]["version-permissions"][":permId"].$delete({
				param: { id: userId.toString(), permId: permId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to revoke version permission"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Version permission revoked")
			queryClient.invalidateQueries({ queryKey: ["admin-user-version-permissions", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to revoke version permission")
		}
	})
}
