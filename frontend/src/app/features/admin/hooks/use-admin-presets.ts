import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "@/app/shared/utils"
import type { PermissionGameKey } from "@/app/shared/utils/permissions"

export interface AdminAccessPresetRole {
	roleId: number
	slug: string
	name: string
	rank: number
}

export interface AdminAccessPresetVersion {
	id: number
	game: PermissionGameKey
	version: number
	maxRomVersion: number | null
	effect: "allow" | "deny"
	webAccess: boolean
	gameAccess: boolean
}

export interface AdminAccessPreset {
	id: number
	slug: string
	name: string
	description: string
	defaultDurationDays: number | null
	createdBy: number | null
	createdByUsername: string | null
	createdAt: string
	updatedAt: string
	roles: AdminAccessPresetRole[]
	versions: AdminAccessPresetVersion[]
}

const parseErrorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
	return body?.message || body?.error || fallback
}

export function useAdminPresets(enabled = true) {
	return useQuery({
		queryKey: ["admin", "presets"],
		enabled,
		queryFn: async () => {
			const res = await api.admin.presets.$get()
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to fetch access presets"))
			const data = (await res.json()) as { presets: AdminAccessPreset[] }
			return data.presets
		}
	})
}

export function useUpsertAdminPreset() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async (payload: {
			slug: string
			name: string
			description?: string
			defaultDurationDays?: number | null
			roleSlugs: string[]
			versions: {
				game: PermissionGameKey
				version: number
				maxRomVersion?: number | null
				effect: "allow" | "deny"
				webAccess: boolean
				gameAccess: boolean
			}[]
		}) => {
			const res = await api.admin.presets.$post({ json: payload })
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to save access preset"))
			return await res.json()
		},
		onSuccess: () => {
			toast.success("Access preset saved")
			queryClient.invalidateQueries({ queryKey: ["admin", "presets"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to save access preset")
		}
	})
}

export function useDeleteAdminPreset() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async (presetId: number) => {
			const res = await api.admin.presets[":id"].$delete({
				param: { id: presetId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to delete access preset"))
			return await res.json()
		},
		onSuccess: () => {
			toast.success("Access preset deleted")
			queryClient.invalidateQueries({ queryKey: ["admin", "presets"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to delete access preset")
		}
	})
}

export function useApplyPresetToUser() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			userId,
			presetId,
			expiresAt,
			note
		}: {
			userId: number
			presetId: number
			expiresAt?: string | null
			note?: string | null
		}) => {
			const res = await api.admin.users[":id"]["apply-preset"].$post({
				param: { id: userId.toString() },
				json: {
					presetId,
					...(expiresAt !== undefined ? { expiresAt } : {}),
					...(note !== undefined ? { note } : {})
				}
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to apply preset"))
			return await res.json()
		},
		onSuccess: (_, variables) => {
			toast.success("Access preset applied")
			queryClient.invalidateQueries({ queryKey: ["admin-user-access", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-version-permissions", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin-user-summary", variables.userId] })
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to apply preset")
		}
	})
}
