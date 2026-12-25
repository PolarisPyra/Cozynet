import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "@/app/shared/utils"
import type { PermissionGameKey } from "@/app/shared/utils/permissions"
import type { DianaRestrictionScope } from "@/app/shared/utils/rbac"

export type BulkUserActionPayload =
	| {
			action: "assign_role"
			userIds: number[]
			roleSlug: string
			expiresAt?: string | null
			note?: string | null
	  }
	| {
			action: "revoke_role"
			userIds: number[]
			roleSlug: string
	  }
	| {
			action: "apply_preset"
			userIds: number[]
			presetId: number
			expiresAt?: string | null
			note?: string | null
	  }
	| {
			action: "upsert_version_rule"
			userIds: number[]
			game: PermissionGameKey
			version: number
			effect: "allow" | "deny"
			maxRomVersion?: number | null
			webAccess: boolean
			gameAccess: boolean
			expiresAt?: string | null
			note?: string | null
	  }
	| {
			action: "restrict"
			userIds: number[]
			scope: DianaRestrictionScope
			game?: PermissionGameKey | null
			reason: string
			note?: string | null
			expiresAt?: string | null
	  }
	| {
			action: "revoke_sessions"
			userIds: number[]
	  }

const parseErrorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
	return body?.message || body?.error || fallback
}

export function useAdminBulkAction() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async (payload: BulkUserActionPayload) => {
			const res = await api.admin.users.bulk.$post({ json: payload })
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Bulk action failed"))
			return (await res.json()) as { success: boolean; affectedCount: number }
		},
		onSuccess: (result, variables) => {
			toast.success(`Updated ${result.affectedCount} user${result.affectedCount === 1 ? "" : "s"}`)
			queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
			for (const uid of variables.userIds) {
				queryClient.invalidateQueries({ queryKey: ["admin-user-summary", uid] })
				queryClient.invalidateQueries({ queryKey: ["admin-user-access", uid] })
				queryClient.invalidateQueries({ queryKey: ["admin-user-restrictions", uid] })
				queryClient.invalidateQueries({ queryKey: ["admin-user-version-permissions", uid] })
			}
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Bulk action failed")
		}
	})
}
