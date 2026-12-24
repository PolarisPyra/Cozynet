import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { InferResponseType } from "hono"

import { api } from "@/app/shared/utils"
import { updateCachedSearchResponse } from "@/app/shared/utils/query-cache"

// Infer types from API routes
type AvatarSearchResponse = InferResponseType<typeof api.chunithm.userbox.avatar.search.$post>

// Avatar slot enum - matches backend
export enum AvatarSlot {
	BACK = "back",
	FACE = "face",
	FRONT = "front",
	HEAD = "head",
	ITEM = "item",
	SKIN = "skin",
	WEAR = "wear"
}

export interface AvatarAccessoryItem {
	avatarAccessoryId: number
	imagePath: string
	label: string
	slot: AvatarSlot
	locked: boolean
}

export function useCurrentAvatar() {
	return useQuery({
		queryKey: ["userbox", "avatar", "current"],
		queryFn: async () => {
			const response = await api.chunithm.userbox.avatar.$get()
			if (!response.ok) {
				throw new Error("Failed to fetch current avatar")
			}
			const items = await response.json()
			// Convert array to object with slots as keys
			const avatarObj: Record<string, AvatarAccessoryItem> = {}
			items.forEach(item => {
				avatarObj[item.slot] = item
			})
			return avatarObj
		}
	})
}

// Category ID to slot mapping (from chuni_static_avatar)
const CATEGORY_TO_SLOT: Record<number, AvatarSlot> = {
	1: AvatarSlot.WEAR,
	2: AvatarSlot.HEAD,
	3: AvatarSlot.FACE,
	4: AvatarSlot.SKIN,
	5: AvatarSlot.ITEM,
	6: AvatarSlot.FRONT,
	7: AvatarSlot.BACK
} as const

const ALL_SEARCHABLE_SLOTS: AvatarSlot[] = [
	AvatarSlot.BACK,
	AvatarSlot.WEAR,
	AvatarSlot.HEAD,
	AvatarSlot.FACE,
	AvatarSlot.ITEM,
	AvatarSlot.SKIN,
	AvatarSlot.FRONT
] as const

export function useSearchAvatarItems(filters: { category: number | null; locked: boolean | null }) {
	const slots: AvatarSlot[] = filters.category === null ? ALL_SEARCHABLE_SLOTS : [CATEGORY_TO_SLOT[filters.category]]

	return useQuery({
		queryKey: ["userbox", "avatar", "search", filters.category, filters.locked],
		queryFn: async () => {
			const response = await api.chunithm.userbox.avatar.search.$post({
				json: {
					filter: {
						slot: slots,
						locked: filters.locked
					}
				}
			})

			if (!response.ok) {
				throw new Error("Failed to search avatar items")
			}

			const data: AvatarSearchResponse = await response.json()
			return data
		}
	})
}

export function useEquipAvatarItem() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async (params: { avatarAccessoryId: number; slot: AvatarSlot }) => {
			const response = await api.chunithm.userbox.avatar.$post({
				json: {
					[params.slot]: params.avatarAccessoryId
				}
			})

			if (!response.ok) {
				throw new Error("Failed to equip avatar item")
			}

			return await response.json()
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["userbox", "avatar", "current"] })
		}
	})
}

export function useUnlockAvatarItem() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async (avatarAccessoryId: number) => {
			const response = await api.chunithm.userbox.avatar.unlock[":id"].$patch({
				param: { id: avatarAccessoryId.toString() }
			})

			if (!response.ok) {
				throw new Error("Failed to unlock avatar item")
			}

			return await response.json()
		},
		onSuccess: (_, avatarAccessoryId) => {
			// Update search results to mark item as unlocked
			queryClient.setQueriesData({ queryKey: ["userbox", "avatar", "search"] }, old =>
				updateCachedSearchResponse<AvatarAccessoryItem>(old, items =>
					items.map(item => (item.avatarAccessoryId === avatarAccessoryId ? { ...item, locked: false } : item))
				)
			)
		}
	})
}
