import { useQuery } from "@tanstack/react-query"

import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { api } from "@/app/shared/utils"

export function useOngekiSongs() {
	const { user } = useAuth()
	const version = user?.versions.ongeki_version

	return useQuery({
		queryKey: ["ongeki", "songs", version],
		queryFn: async () => {
			const response = await api.ongeki.static.music.$get()

			if (!response.ok) {
				throw new Error("Failed to fetch songs")
			}

			return await response.json()
		}
	})
}
