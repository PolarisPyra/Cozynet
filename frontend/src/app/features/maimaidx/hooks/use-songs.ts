import { useQuery } from "@tanstack/react-query"

import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { Mai2StaticMusic } from "@/app/shared/types"
import { api } from "@/app/shared/utils"

export function useMaimaiDxSongs() {
	const { user } = useAuth()
	const version = user?.versions.maimaidx_version

	return useQuery<Mai2StaticMusic[]>({
		queryKey: ["maimaidx", "songs", version],
		queryFn: async () => {
			const response = await api.maimaidx.static.music.$get()

			if (!response.ok) {
				throw new Error("Failed to fetch songs")
			}

			return await response.json()
		}
	})
}
