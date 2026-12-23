import { useQuery } from "@tanstack/react-query"

import { api } from "@/app/shared/utils"
import type { UserMeta } from "@/server/types/jwt"

export const SESSION_QUERY_KEY = ["auth", "verify"] as const

/** The signed-in user, or null when the server rejects the session. Throws if the server can't be reached. */
export async function verifySessionRequest(): Promise<UserMeta | null> {
	const response = await api.users.verify.$post({})
	const status: number = response.status

	if (status === 401 || status === 403) return null

	if (!response.ok) {
		throw new Error("Session verification failed")
	}

	return (await response.json()) as UserMeta
}

export function useVerifySession(enabled = true) {
	return useQuery({
		queryKey: SESSION_QUERY_KEY,
		queryFn: verifySessionRequest,
		enabled,
		retry: false,
		staleTime: 5 * 60 * 1000, // 5 minutes
		refetchOnWindowFocus: false, // Prevent refetch on rapid tab switches
		refetchOnMount: false // Reuse bootstrap prefetch / fresh cache within staleTime
	})
}
