import { useQuery } from "@tanstack/react-query"

import { api } from "@/app/shared/utils"

export function useChunithmSongs() {
	return useQuery({
		queryKey: ["chunithm", "songs"],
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
