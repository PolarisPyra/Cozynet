import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "@/app/shared/utils"
import type { PermissionGameKey } from "@/app/shared/utils/permissions"

export interface AdminVersionPolicy {
	game: PermissionGameKey
	publicMaxInternalVersion: number
	publicMaxRomVersion: number
	enforceWebGate: boolean
	enforceCabinetGate: boolean
	updatedBy: number | null
	updatedByUsername: string | null
	updatedAt: string | null
}

const parseErrorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
	return body?.message || body?.error || fallback
}

export function useAdminVersionPolicies() {
	return useQuery({
		queryKey: ["admin", "policy"],
		queryFn: async () => {
			const res = await api.admin.policy.$get()
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to load version policies"))
			const data = (await res.json()) as { policies: AdminVersionPolicy[] }
			return data.policies
		}
	})
}

export function useUpdateAdminVersionPolicy() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			game,
			data
		}: {
			game: PermissionGameKey
			data: {
				publicMaxInternalVersion?: number
				publicMaxRomVersion?: number
				enforceWebGate?: boolean
				enforceCabinetGate?: boolean
			}
		}) => {
			const res = await api.admin.policy[":game"].$patch({
				param: { game },
				json: data
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to update version policy"))
			return await res.json()
		},
		onSuccess: () => {
			toast.success("Version policy updated")
			queryClient.invalidateQueries({ queryKey: ["admin", "policy"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to update version policy")
		}
	})
}
