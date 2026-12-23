import type { QueryClient } from "@tanstack/react-query"

import type { UserMeta } from "@/server/types/jwt"

import { SESSION_QUERY_KEY, verifySessionRequest } from "./use-verify-session"

const STORAGE_KEY = "cozynet-session-user"

function readRememberedUser(): UserMeta | null {
	try {
		const user = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as UserMeta | null
		const valid =
			typeof user?.userId === "number" &&
			typeof user.username === "string" &&
			typeof user.permissions === "number" &&
			typeof user.versions === "object" &&
			user.versions !== null
		return valid ? user : null
	} catch {
		return null
	}
}

function rememberUser(user: UserMeta | null) {
	try {
		if (!user) {
			localStorage.removeItem(STORAGE_KEY)
			return
		}
		// The card number stays out of storage; the session check brings it back
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...user, aimeCardId: undefined }))
	} catch {
		// Storage can be blocked or full. The next load then waits for the session check.
	}
}

/**
 * Starts the session check, and shows the last signed-in user until it answers so a refresh doesn't
 * wait on it. This only decides what the UI shows first: the API checks the session cookie on every
 * request, and a rejected session signs the user out here too.
 */
export function startSession(queryClient: QueryClient) {
	const remembered = readRememberedUser()
	if (remembered) {
		// updatedAt 0 marks it stale, so the check below still runs
		queryClient.setQueryData<UserMeta | null>(SESSION_QUERY_KEY, remembered, { updatedAt: 0 })
	}

	queryClient.getQueryCache().subscribe(event => {
		if (event.type !== "updated" || event.action.type !== "success") return
		if (event.query.queryKey[0] !== SESSION_QUERY_KEY[0] || event.query.queryKey[1] !== SESSION_QUERY_KEY[1]) return
		rememberUser((event.query.state.data as UserMeta | null | undefined) ?? null)
	})

	void queryClient.prefetchQuery({
		queryKey: SESSION_QUERY_KEY,
		queryFn: verifySessionRequest,
		staleTime: 5 * 60 * 1000
	})
}
