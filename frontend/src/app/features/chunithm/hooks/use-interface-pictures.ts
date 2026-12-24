import { useCallback, useMemo } from "react"

import { useQuery } from "@tanstack/react-query"

import { api } from "@/app/shared/utils"
import { ASSETS } from "@/app/shared/utils/constants"

type PictureKind = "logos" | "honorBackgrounds" | "badges" | "avatarStatic"

/**
 * Pictures of the game's interface. The importer stores their hashed names in
 * the database. Returns a lookup that gives null for pictures the game doesn't
 * have (and for all of them while the names are loading).
 */
export function useInterfacePictures() {
	const { data } = useQuery({
		queryKey: ["chunithm", "static", "interface"],
		staleTime: Infinity,
		queryFn: async () => {
			const response = await api.chunithm.static.interface.$get()

			if (!response.ok) {
				throw new Error("Failed to fetch interface pictures")
			}

			return await response.json()
		}
	})

	const urls = useMemo(
		() => new Map((data ?? []).map(p => [`${p.kind}/${p.key}`, `${ASSETS.chunithm}/${p.kind}/${p.imagePath}`])),
		[data]
	)

	return useCallback(
		(kind: PictureKind, key?: string | number | null): string | null => urls.get(`${kind}/${key}`) ?? null,
		[urls]
	)
}
