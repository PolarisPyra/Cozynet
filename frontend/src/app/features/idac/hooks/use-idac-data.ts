import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { api } from "@/app/shared/utils"

export const useIdacProfile = () =>
	useQuery({
		queryKey: ["idac", "profile"],
		queryFn: async () => {
			const response = await api.idac.profile.$get()
			if (!response.ok) throw new Error("Failed to load Initial D profile")
			return response.json()
		}
	})

export const useIdacGarage = () =>
	useQuery({
		queryKey: ["idac", "cars", "garage"],
		queryFn: async () => {
			const response = await api.idac.cars.garage.$get()
			if (!response.ok) throw new Error("Failed to load Initial D garage")
			return response.json()
		}
	})

export const useIdacCarCatalog = () =>
	useQuery({
		queryKey: ["idac", "cars", "catalog"],
		queryFn: async () => {
			const response = await api.idac.cars.catalog.$get()
			if (!response.ok) throw new Error("Failed to load Initial D car catalog")
			return response.json()
		},
		staleTime: 5 * 60 * 1000
	})

export const useIdacCarDetails = (carId: number | null) =>
	useQuery({
		queryKey: ["idac", "cars", "details", carId],
		enabled: carId !== null && carId > 0,
		queryFn: async () => {
			const response = await api.idac.cars[":carId"].details.$get({
				param: { carId: String(carId) }
			})
			if (!response.ok) throw new Error("Failed to load car details")
			return response.json()
		},
		staleTime: 5 * 60 * 1000
	})

export const useSelectIdacCar = () => {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (styleCarId: number) => {
			const response = await api.idac.cars.select.$post({
				json: { styleCarId }
			})
			if (!response.ok) throw new Error("Failed to select active car")
			return response.json()
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["idac", "cars", "garage"] })
			queryClient.invalidateQueries({ queryKey: ["idac", "profile"] })
		}
	})
}

export const useIdacMyTimeTrials = () =>
	useQuery({
		queryKey: ["idac", "timetrials", "my"],
		queryFn: async () => {
			const response = await api.idac.timetrials.my.$get()
			if (!response.ok) throw new Error("Failed to load time trial records")
			return response.json()
		}
	})

export const useIdacCourses = () =>
	useQuery({
		queryKey: ["idac", "timetrials", "courses"],
		queryFn: async () => {
			const response = await api.idac.timetrials.courses.$get()
			if (!response.ok) throw new Error("Failed to load courses")
			return response.json()
		}
	})

export const useIdacCourseLeaderboard = (courseId: number | null) =>
	useQuery({
		queryKey: ["idac", "timetrials", "leaderboard", courseId],
		enabled: courseId !== null && courseId >= 0,
		queryFn: async () => {
			const response = await api.idac.timetrials.leaderboard[":courseId"].$get({
				param: { courseId: String(courseId) }
			})
			if (!response.ok) throw new Error("Failed to load course leaderboard")
			return response.json()
		}
	})

export const useIdacMusicCatalog = () =>
	useQuery({
		queryKey: ["idac", "catalog", "music"],
		queryFn: async () => {
			const response = await api.idac.catalog.music.$get()
			if (!response.ok) throw new Error("Failed to load music catalog")
			return response.json()
		},
		staleTime: 5 * 60 * 1000
	})

export const useIdacStoryCatalog = () =>
	useQuery({
		queryKey: ["idac", "catalog", "story"],
		queryFn: async () => {
			const response = await api.idac.catalog.story.$get()
			if (!response.ok) throw new Error("Failed to load story catalog")
			return response.json()
		}
	})

export const useIdacTitlesCatalog = () =>
	useQuery({
		queryKey: ["idac", "catalog", "titles"],
		queryFn: async () => {
			const response = await api.idac.catalog.titles.$get()
			if (!response.ok) throw new Error("Failed to load titles")
			return response.json()
		},
		staleTime: 5 * 60 * 1000
	})

export const useIdacItemCategories = () =>
	useQuery({
		queryKey: ["idac", "catalog", "categories"],
		queryFn: async () => {
			const response = await api.idac.catalog.categories.$get()
			if (!response.ok) throw new Error("Failed to load item categories")
			return response.json()
		},
		staleTime: 5 * 60 * 1000
	})

export const useIdacItemsCatalog = (category: string) =>
	useQuery({
		queryKey: ["idac", "catalog", "items", category],
		enabled: Boolean(category),
		queryFn: async () => {
			const response = await api.idac.catalog.items.$get({
				query: { category }
			})
			if (!response.ok) throw new Error("Failed to load items")
			return response.json()
		},
		staleTime: 5 * 60 * 1000
	})

export const useIdacUserbox = () =>
	useQuery({
		queryKey: ["idac", "userbox"],
		queryFn: async () => {
			const response = await api.idac.userbox.$get()
			if (!response.ok) throw new Error("Failed to load userbox")
			return response.json()
		}
	})

export type IdacEquipPayload = Parameters<typeof api.idac.userbox.equip.$post>[0]["json"]

export const useEquipIdacUserbox = () => {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (json: IdacEquipPayload) => {
			const response = await api.idac.userbox.equip.$post({ json })
			if (!response.ok) throw new Error("Failed to save customization")
			return response.json()
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["idac", "userbox"] })
			queryClient.invalidateQueries({ queryKey: ["idac", "profile"] })
		}
	})
}

export const useIdacConfig = () =>
	useQuery({
		queryKey: ["idac", "settings", "config"],
		queryFn: async () => {
			const response = await api.idac.settings.config.$get()
			if (!response.ok) throw new Error("Failed to load Initial D settings")
			return response.json()
		}
	})

export const useUpdateIdacUsername = () => {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (username: string) => {
			const response = await api.idac.settings.username.$post({
				json: { username }
			})
			if (!response.ok) throw new Error("Failed to update driver name")
			return response.json()
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["idac", "settings", "config"] })
			queryClient.invalidateQueries({ queryKey: ["idac", "profile"] })
		}
	})
}

export type IdacConfigPayload = Parameters<typeof api.idac.settings.config.$post>[0]["json"]

export const useUpdateIdacConfig = () => {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (json: IdacConfigPayload) => {
			const response = await api.idac.settings.config.$post({ json })
			if (!response.ok) throw new Error("Failed to save driving options")
			return response.json()
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["idac", "settings", "config"] })
		}
	})
}
