import { useQuery } from "@tanstack/react-query"

import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { ChunithmPlaylog } from "@/app/shared/types"
import { api } from "@/app/shared/utils"

// Fetch Chunithm scores
export function useChunithmScores() {
	const { user } = useAuth()
	const version = user?.versions.chunithm_version

	return useQuery<ChunithmPlaylog[]>({
		queryKey: ["chunithm", "scores", version],
		queryFn: async () => {
			const response = await api.chunithm.profile.playlog.$get()

			if (!response.ok) {
				throw new Error()
			}

			return (await response.json()) as ChunithmPlaylog[]
		}
	})
}
