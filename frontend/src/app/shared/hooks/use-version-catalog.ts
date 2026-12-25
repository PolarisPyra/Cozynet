import { useMemo } from "react"

import { useQuery } from "@tanstack/react-query"

import { api } from "@/app/shared/utils"
import {
	buildRomHintFromCatalog,
	buildRomOptionsFromCatalog,
	type GameVersionCatalogEntry,
	getRetailTierFromList,
	getVersionCatalogEntryFromList,
	getVersionLabelFromCatalog,
	type PermissionGameKey,
	type VersionCatalogData
} from "@/app/shared/utils/permissions"

const EMPTY_BY_GAME: Record<PermissionGameKey, GameVersionCatalogEntry[]> = {
	chunithm: [],
	ongeki: [],
	maimaidx: [],
	idac: [],
	popn: []
}

export function useVersionCatalog(enabled = true) {
	const query = useQuery({
		queryKey: ["common", "versions"],
		enabled,
		staleTime: 5 * 60 * 1000,
		queryFn: async () => {
			const res = await api.common.versions.$get()
			if (!res.ok) throw new Error("Failed to load version catalog")
			return (await res.json()) as VersionCatalogData
		}
	})

	const byGame = query.data?.byGame ?? EMPTY_BY_GAME

	return useMemo(
		() => ({
			...query,
			versions: query.data?.versions ?? [],
			romRanges: query.data?.romRanges ?? [],
			byGame,
			getVersions: (game: PermissionGameKey) => byGame[game] ?? [],
			getRomOptions: (game: PermissionGameKey) => buildRomOptionsFromCatalog(game, byGame[game] ?? []),
			getVersionEntry: (game: PermissionGameKey, internalVersion: number) =>
				getVersionCatalogEntryFromList(byGame[game], internalVersion),
			getRetailTier: (game: PermissionGameKey, tier: "n-0" | "n-1") => getRetailTierFromList(byGame[game], tier),
			getVersionLabel: (game: string, version: number) => getVersionLabelFromCatalog(byGame, game, version),
			getRomHint: (game: PermissionGameKey) => buildRomHintFromCatalog(game, byGame[game])
		}),
		[query, byGame]
	)
}
