import { useQuery } from "@tanstack/react-query"

import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { OngekiPlaylog } from "@/app/shared/types"
import { api } from "@/app/shared/utils"

// Fetch Ongeki scores
export function useOngekiScores() {
	const { user } = useAuth()
	const version = user?.versions.ongeki_version

	return useQuery<OngekiPlaylog[]>({
		queryKey: ["ongeki", "scores", version],
		queryFn: async () => {
			const response = await api.ongeki.profile.playlog.$get()
			if (!response.ok) {
				throw new Error()
			}

			return (await response.json()) as OngekiPlaylog[]
		}
	})
}
