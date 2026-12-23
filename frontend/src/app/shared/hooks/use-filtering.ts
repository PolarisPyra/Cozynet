import { useMemo } from "react"

import type { FilterValues } from "@/app/shared/types"

export interface Filter<T = unknown> {
	identifier: string
	label: string
	options: { label: string; value: string }[]
	isRequired?: boolean
	predicate: (item: T, value: string, values?: FilterValues) => boolean
}

const EMPTY_ARRAY: never[] = []

export function useFiltering<T extends Record<string, unknown>>(
	data: T[] | undefined,
	filters: Filter<T>[],
	searchQuery: string,
	filterValues: FilterValues,
	searchField: keyof T = "title" as keyof T
): T[] {
	return useMemo(() => {
		if (!data || data.length === 0) return EMPTY_ARRAY as T[]
		const q = searchQuery.trim().toLowerCase()
		const activeFilters: Array<[Filter<T>, string]> = []
		for (let i = 0; i < filters.length; i++) {
			const f = filters[i]
			const v = filterValues?.[f.identifier]
			if (v !== undefined && v !== "all") activeFilters.push([f, v])
		}
		if (!q && activeFilters.length === 0) return data

		return data.filter(item => {
			if (q && !String(item[searchField] ?? "").toLowerCase().includes(q)) return false
			for (let i = 0; i < activeFilters.length; i++) {
				const [f, v] = activeFilters[i]
				if (!f.predicate(item, v, filterValues)) return false
			}
			return true
		})
	}, [data, filters, searchQuery, filterValues, searchField])
}

export function getDefaults<T = unknown>(filters: Filter<T>[]): FilterValues {
	const values: FilterValues = {}
	filters.forEach(f => (values[f.identifier] = f.options[0]?.value ?? "all"))
	return values
}
