import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "@/app/shared/utils"
import type {
	PermissionGameKey,
	RetailTier,
	RomRegion,
	VersionCatalogData
} from "@/app/shared/utils/permissions"

export interface AdminFeedObservation {
	id: number
	source: string
	game: PermissionGameKey
	gameCode: string
	observedTitle: string
	observedRom: number
	observedPatch: string
	observedDate: string | null
	status: "pending" | "applied" | "ignored"
	firstSeenAt: string
	lastSeenAt: string
	resolvedBy: number | null
	resolvedByUsername: string | null
	resolvedAt: string | null
}

export interface AdminVersionCatalogResponse extends VersionCatalogData {
	observations: AdminFeedObservation[]
}

const parseErrorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
	return body?.message || body?.error || fallback
}

export function useAdminVersionCatalog() {
	return useQuery({
		queryKey: ["admin", "versions"],
		queryFn: async () => {
			const res = await api.admin.versions.$get()
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to load version catalog"))
			return (await res.json()) as AdminVersionCatalogResponse
		}
	})
}

export function useUpsertAdminVersion() {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (data: {
			game: PermissionGameKey
			internalVersion: number
			name: string
			retailTier: RetailTier
			primaryGameCode: string
			jpMinRom: number
			jpMaxRom: number
			releasedAt?: string | null
			isSupported: boolean
			syncPrimaryRomRange?: boolean
		}) => {
			const res = await api.admin.versions.$post({ json: data })
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to save game version"))
			return await res.json()
		},
		onSuccess: () => {
			toast.success("Version catalog updated")
			queryClient.invalidateQueries({ queryKey: ["admin", "versions"] })
			queryClient.invalidateQueries({ queryKey: ["common", "versions"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "policy"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to save game version")
		}
	})
}

export function usePromoteAdminRelease() {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (data: {
			game: PermissionGameKey
			internalVersion: number
			name: string
			primaryGameCode: string
			jpMinRom: number
			jpMaxRom: number
			releasedAt?: string | null
			isSupported: boolean
			syncPolicyToNewN1: boolean
		}) => {
			const res = await api.admin.versions.promote.$post({ json: data })
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to promote retail release"))
			return await res.json()
		},
		onSuccess: () => {
			toast.success("Promoted release to n-0 and updated n-1 baseline")
			queryClient.invalidateQueries({ queryKey: ["admin", "versions"] })
			queryClient.invalidateQueries({ queryKey: ["common", "versions"] })
			queryClient.invalidateQueries({ queryKey: ["admin", "policy"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to promote retail release")
		}
	})
}

export function useUpsertAdminRomRange() {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (data: {
			game: PermissionGameKey
			gameCode: string
			minRom: number
			maxRom: number
			internalVersion: number
			region: RomRegion
			label?: string | null
		}) => {
			const res = await api.admin.versions.ranges.$post({ json: data })
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to save ROM range"))
			return await res.json()
		},
		onSuccess: () => {
			toast.success("ROM range saved")
			queryClient.invalidateQueries({ queryKey: ["admin", "versions"] })
			queryClient.invalidateQueries({ queryKey: ["common", "versions"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to save ROM range")
		}
	})
}

export function useDeleteAdminRomRange() {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async ({ gameCode, minRom }: { gameCode: string; minRom: number }) => {
			const res = await api.admin.versions.ranges[":gameCode"][":minRom"].$delete({
				param: { gameCode, minRom: String(minRom) }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to delete ROM range"))
			return await res.json()
		},
		onSuccess: () => {
			toast.success("ROM range removed")
			queryClient.invalidateQueries({ queryKey: ["admin", "versions"] })
			queryClient.invalidateQueries({ queryKey: ["common", "versions"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to delete ROM range")
		}
	})
}

export function useSyncAllnetFeed() {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async () => {
			const res = await api.admin.versions["sync-allnet"].$post()
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to check ALL.Net retail version page"))
			return (await res.json()) as {
				fetchedAt: string
				matchedCount: number
				newPendingCount: number
				observations: AdminFeedObservation[]
			}
		},
		onSuccess: data => {
			if (data.newPendingCount > 0) {
				toast.info(`Found ${data.newPendingCount} new retail version update${data.newPendingCount === 1 ? "" : "s"}`)
			} else {
				toast.success(`Checked ${data.matchedCount} retail titles — catalog is up to date`)
			}
			queryClient.invalidateQueries({ queryKey: ["admin", "versions"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to check ALL.Net retail version page")
		}
	})
}

export function useUpdateFeedObservation() {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async ({ id, status }: { id: number; status: "pending" | "applied" | "ignored" }) => {
			const res = await api.admin.versions.observations[":id"].$patch({
				param: { id: String(id) },
				json: { status }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to update observation"))
			return await res.json()
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["admin", "versions"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to update observation")
		}
	})
}
