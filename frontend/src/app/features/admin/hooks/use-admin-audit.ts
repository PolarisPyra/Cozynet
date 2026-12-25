import { useQuery } from "@tanstack/react-query"

import { api } from "@/app/shared/utils"

export interface AdminAuditEntry {
	id: number
	actorUserId: number | null
	actorUsername: string | null
	targetUserId: number | null
	targetUsername: string | null
	action: string
	resourceType: string
	resourceId: string | null
	detail: string | null
	ipAddress: string | null
	createdAt: string
}

export interface AdminAuditQuery {
	limit?: number
	offset?: number
	action?: string
	targetUserId?: number
	actorUserId?: number
}

export function useAdminAuditLog(params: AdminAuditQuery) {
	return useQuery({
		queryKey: ["admin", "audit", params],
		queryFn: async () => {
			const query: Record<string, string> = {}
			if (params.limit !== undefined) query.limit = String(params.limit)
			if (params.offset !== undefined) query.offset = String(params.offset)
			if (params.action) query.action = params.action
			if (params.targetUserId) query.targetUserId = String(params.targetUserId)
			if (params.actorUserId) query.actorUserId = String(params.actorUserId)

			const res = await api.admin.audit.$get({ query })
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
				throw new Error(body?.message || body?.error || "Failed to load audit log")
			}
			return (await res.json()) as { entries: AdminAuditEntry[]; total: number }
		}
	})
}
