import { useEffect, useMemo, useState } from "react"

import { STANDARD_PAGE_SIZE } from "@/app/shared/constants/pagination"
import { getDefaults, useFiltering } from "@/app/shared/hooks/use-filtering"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import type { FilterValues } from "@/app/shared/types"

export type Density = "list" | "grid"

interface UseScorePageStateOptions<T> {
	data: T[] | undefined
	filters: any // The filter definitions
	storageKey: string
	searchKey?: string
	defaultDensity?: Density
	listPageSize?: number
	gridPageSize?: number
}

/**
 * Shared hook to manage common state and logic for score pages.
 * Handles: density, search, filtering, and pagination.
 */
export function useScorePageState<T extends Record<string, unknown>>({
	data,
	filters,
	storageKey,
	defaultDensity = "list",
	listPageSize = STANDARD_PAGE_SIZE,
	gridPageSize = STANDARD_PAGE_SIZE
}: UseScorePageStateOptions<T>) {
	const [searchQuery, setSearchQuery] = useState("")
	const [filterValues, setFilterValues] = useState<FilterValues>(getDefaults(filters))
	const [density, setDensity] = useState<Density>(() => {
		try {
			const saved = localStorage.getItem(storageKey)
			if (saved === "grid" || saved === "comfortable") return "grid"
			if (saved === "list") return "list"
			return defaultDensity
		} catch {
			return defaultDensity
		}
	})

	useEffect(() => {
		try {
			localStorage.setItem(storageKey, density)
		} catch {
			// Ignore storage failures
		}
	}, [density, storageKey])

	const defaults = useMemo(() => getDefaults(filters), [filters])
	const filtered = useFiltering(data, filters, searchQuery, filterValues)
	const pageSize = density === "list" ? listPageSize : gridPageSize
	const { page, setPage, totalPages, paged } = usePagination(filtered, pageSize, [searchQuery, filterValues])

	const hasActiveFilters =
		Boolean(searchQuery) || Object.entries(filterValues).some(([key, value]) => value !== defaults[key])
	const showEmptyState = Boolean(data && data.length > 0 && filtered.length === 0)

	const resetFilters = () => {
		setFilterValues(defaults)
		setPage(1)
	}

	const handleFilterChange = (id: string, val: any) => {
		setFilterValues(prev => ({ ...prev, [id]: val }))
		setPage(1)
	}

	return {
		searchQuery,
		setSearchQuery,
		filterValues,
		setFilterValues,
		density,
		setDensity,
		page,
		setPage,
		totalPages,
		paged,
		filtered,
		defaults,
		hasActiveFilters,
		showEmptyState,
		resetFilters,
		handleFilterChange
	}
}
