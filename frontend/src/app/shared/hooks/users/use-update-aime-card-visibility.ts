import { useMutation, useQueryClient } from "@tanstack/react-query"

import { api } from "@/app/shared/utils"
import type { UserMeta } from "@/server/types/jwt"

import { useAuth } from "../auth/use-auth"

interface UpdateAimeCardVisibilityVariables {
	hideAimeCard: boolean
}

export function useUpdateAimeCardVisibility() {
	const { setUser } = useAuth()
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({ hideAimeCard }: UpdateAimeCardVisibilityVariables) => {
			const response = await api.common.profile["aime-card-visibility"].$post({
				json: { hideAimeCard }
			})
			if (!response.ok) {
				const errorData = await response.json().catch(() => ({}))
				const errorMessage =
					(errorData as { message?: string; error?: string }).message ||
					(errorData as { message?: string; error?: string }).error ||
					"Failed to update Aime card visibility"
				throw new Error(errorMessage)
			}
			return (await response.json()) as UserMeta
		},
		onMutate: async ({ hideAimeCard }) => {
			await queryClient.cancelQueries({ queryKey: ["auth", "verify"] })
			const previousUser = queryClient.getQueryData<UserMeta>(["auth", "verify"])

			if (previousUser) {
				const optimisticUser: UserMeta = { ...previousUser, hideAimeCard }
				queryClient.setQueryData<UserMeta>(["auth", "verify"], optimisticUser)
				setUser(optimisticUser)
			}

			return { previousUser }
		},
		onError: (_error, _variables, context) => {
			if (context?.previousUser) {
				queryClient.setQueryData<UserMeta>(["auth", "verify"], context.previousUser)
				setUser(context.previousUser)
			}
		},
		onSuccess: data => {
			queryClient.setQueryData<UserMeta>(["auth", "verify"], data)
			setUser(data)
		}
	})
}
