import { useQuery } from "@tanstack/react-query"

import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { Mai2Playlog } from "@/app/shared/types"
import { api } from "@/app/shared/utils"

// Fetch MaiMai DX scores from playlog
export function useMaimaiDxScores() {
	const { user } = useAuth()
	const version = user?.versions.maimaidx_version

	return useQuery<Mai2Playlog[]>({
		queryKey: ["maimaidx", "scores", version],
		queryFn: async () => {
			const response = await api.maimaidx.profile.playlog.$get()

			if (!response.ok) {
				throw new Error()
			}

			return await response.json()
		}
	})
}
