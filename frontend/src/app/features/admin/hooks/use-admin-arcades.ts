import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "@/app/shared/utils"
import type { PermissionGameKey } from "@/app/shared/utils/permissions"

export interface AdminArcadeVersionRule {
	id: number
	arcade: number
	game: PermissionGameKey
	version: number
	maxRomVersion: number | null
	effect: "allow" | "deny" | "cap"
	expiresAt: string | null
	grantedBy: number | null
	grantedByUsername: string | null
	note: string | null
	createdAt: string
	updatedAt: string
}

export interface AdminMachineRestriction {
	machine: number
	isDisabled: boolean
	game: PermissionGameKey | null
	maxRomVersion: number | null
	reason: string | null
	expiresAt: string | null
	updatedBy: number | null
	updatedByUsername: string | null
	updatedAt: string
}

export interface AdminArcadeRecord {
	id: number
	name: string | null
	nickname: string | null
	machineId: number
	serial: string
	pcbid: string | null
	game: string | null
	ownerUser: number | null
	ownerUsername: string | null
	machineRestriction: AdminMachineRestriction | null
	versionRules: AdminArcadeVersionRule[]
}

const parseErrorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null
	return body?.message || body?.error || fallback
}

export function useAdminArcades(enabled = true) {
	return useQuery({
		queryKey: ["admin", "arcades"],
		enabled,
		queryFn: async () => {
			const res = await api.admin.arcades.$get()
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to fetch arcades"))
			const data = (await res.json()) as { arcades?: AdminArcadeRecord[] }
			return data.arcades ?? []
		}
	})
}

export function useUpsertArcadeVersionRule() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			arcadeId,
			game,
			version,
			maxRomVersion,
			effect,
			expiresAt,
			note
		}: {
			arcadeId: number
			game: PermissionGameKey
			version: number
			maxRomVersion?: number | null
			effect: "allow" | "deny" | "cap"
			expiresAt?: string | null
			note?: string | null
		}) => {
			const res = await api.admin.arcades[":id"]["version-rules"].$post({
				param: { id: arcadeId.toString() },
				json: {
					game,
					version,
					maxRomVersion: maxRomVersion ?? null,
					effect,
					expiresAt: expiresAt ?? null,
					note: note ?? null
				}
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to save arcade version rule"))
			return await res.json()
		},
		onSuccess: () => {
			toast.success("Arcade version rule saved")
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to save arcade version rule")
		}
	})
}

export function useDeleteArcadeVersionRule() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({ arcadeId, ruleId }: { arcadeId: number; ruleId: number }) => {
			const res = await api.admin.arcades[":id"]["version-rules"][":ruleId"].$delete({
				param: { id: arcadeId.toString(), ruleId: ruleId.toString() }
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to delete arcade version rule"))
			return await res.json()
		},
		onSuccess: () => {
			toast.success("Arcade version rule removed")
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to delete arcade version rule")
		}
	})
}

export function useApplyArcadePreset() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			arcadeId,
			presetId,
			expiresAt,
			note
		}: {
			arcadeId: number
			presetId: number
			expiresAt?: string | null
			note?: string | null
		}) => {
			const res = await api.admin.arcades[":id"]["apply-preset"].$post({
				param: { id: arcadeId.toString() },
				json: {
					presetId,
					expiresAt: expiresAt ?? null,
					note: note ?? null
				}
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to apply access preset to arcade"))
			return (await res.json()) as { success: boolean; presetName: string; appliedRules: number }
		},
		onSuccess: result => {
			toast.success(
				`Applied "${result.presetName}" (${result.appliedRules} arcade rule${result.appliedRules === 1 ? "" : "s"})`
			)
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to apply access preset to arcade")
		}
	})
}

export function useUpdateMachineRestriction() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async ({
			machineId,
			isDisabled,
			game,
			maxRomVersion,
			reason,
			expiresAt
		}: {
			machineId: number
			isDisabled: boolean
			game?: PermissionGameKey | null
			maxRomVersion?: number | null
			reason?: string | null
			expiresAt?: string | null
		}) => {
			const res = await api.admin.arcades.machines[":machineId"].restriction.$put({
				param: { machineId: machineId.toString() },
				json: {
					isDisabled,
					game: game ?? null,
					maxRomVersion: maxRomVersion ?? null,
					reason: reason ?? null,
					expiresAt: expiresAt ?? null
				}
			})
			if (!res.ok) throw new Error(await parseErrorMessage(res, "Failed to update machine restriction"))
			return await res.json()
		},
		onSuccess: result => {
			toast.success(result.cleared ? "Machine restriction cleared" : "Machine restriction saved")
			queryClient.invalidateQueries({ queryKey: ["admin", "arcades"] })
		},
		onError: error => {
			toast.error(error instanceof Error ? error.message : "Failed to update machine restriction")
		}
	})
}
