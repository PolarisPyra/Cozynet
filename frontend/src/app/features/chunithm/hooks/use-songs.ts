import { useQuery } from "@tanstack/react-query"

import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { api } from "@/app/shared/utils"

export function useChunithmSongs() {
	const { user } = useAuth()
	const version = user?.versions.chunithm_version

	return useQuery({
		queryKey: ["chunithm", "songs", version],
		staleTime: 10 * 60_000,
		queryFn: async () => {
			const response = await api.chunithm.static.chuni_static_music.$get()

			if (!response.ok) {
				throw new Error("Failed to fetch songs")
			}

			return await response.json()
		}
	})
}
