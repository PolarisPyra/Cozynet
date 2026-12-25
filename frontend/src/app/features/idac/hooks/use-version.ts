import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { useCurrentUser } from "@/app/shared/hooks/users"
import { api } from "@/app/shared/utils"

export const useIdacVersion = () => {
	const { versions } = useCurrentUser()
	const version = versions.idac_version
	return typeof version === "number" && version >= 0 ? version : undefined
}

export const useIdacVersions = () => {
	return useQuery({
		queryKey: ["idac", "versions"],
		queryFn: async () => {
			const response = await api.idac.settings.versions.$get()
			if (!response.ok) {
				throw new Error("Failed to fetch Initial D versions")
			}
			const data = await response.json()
			return data.versions
		}
	})
}

export const useUpdateIdacVersion = () => {
	const { setUser } = useAuth()
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async (version: number) => {
			const response = await api.idac.settings.version.$post({
				json: { version }
			})
			if (!response.ok) {
				throw new Error("Failed to update Initial D version")
			}
			const user = await response.json()
			setUser(user)
			queryClient.setQueryData(["auth", "verify"], user)
			queryClient.invalidateQueries({ queryKey: ["auth", "verify"] })
			queryClient.invalidateQueries({ queryKey: ["idac"] })
		}
	})
}
