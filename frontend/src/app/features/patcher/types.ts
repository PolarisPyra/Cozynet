export type PatcherCategory = "chunithm" | "other"

export interface StandardPatchSegment {
	offset: number
	off: number[]
	on: number[]
}

export interface StandardModDef {
	type: "standard"
	name: string
	tooltip?: string
	danger?: string
	patches: StandardPatchSegment[]
}

export interface UnionPatchOption {
	name: string
	patch: number[]
	tooltip?: string
	danger?: string
}

export interface UnionModDef {
	type: "union"
	name: string
	tooltip?: string
	danger?: string
	offset: number
	patches: UnionPatchOption[]
}

export interface NumberModDef {
	type: "number"
	name: string
	tooltip?: string
	danger?: string
	offset: number
	size: 1 | 2 | 4
	min?: number
	max?: number
	littleEndian?: boolean
}

export interface MultiNumberSite {
	offset: number
	off: number[]
	onPrefix: number[]
	onSuffix: number[]
	multiplier?: number
}

export interface MultiNumberModDef {
	type: "multiNumber"
	name: string
	tooltip?: string
	danger?: string
	defaultValue: number
	size: 1 | 2 | 4
	min?: number
	max?: number
	signed?: boolean
	littleEndian?: boolean
	sites: MultiNumberSite[]
}

export interface HexModDef {
	type: "hex"
	name: string
	tooltip?: string
	danger?: string
	offset: number
	off: number[]
}

export type PatchModDef = StandardModDef | UnionModDef | NumberModDef | MultiNumberModDef | HexModDef

export interface PatcherVersionDef {
	filename: string
	description: string
	mods: PatchModDef[]
}

export interface PatcherContainerDef {
	filenames: string[]
	patchers: PatcherVersionDef[]
}

export interface PatcherGameNote {
	tone: "warning" | "info"
	title: string
	body: string
}

export interface PatcherGameDefinition {
	id: string
	title: string
	pageTitle: string
	category: PatcherCategory
	notes?: PatcherGameNote[]
	containers: PatcherContainerDef[]
}

export interface PatcherCatalogEntry {
	id: string
	title: string
	category: PatcherCategory
	tags: string[]
	image: string | null
	filenames: string[]
	containerCount: number
	versionCount: number
	patchCount: number
}

export type PatchModValue =
	| { type: "standard"; enabled: boolean }
	| { type: "union"; selectedIndex: number }
	| { type: "number"; value: string }
	| { type: "multiNumber"; value: string }
	| { type: "hex"; mode: "default" | "custom"; hex: string }

export interface ModValidationResult {
	valid: boolean
	state: "on" | "off" | "custom" | "invalid"
	error?: string
}

export interface PatcherValidationResult {
	isFullMatch: boolean
	validCount: number
	totalCount: number
	matchPercent: number
	modResults: ModValidationResult[]
	errors: string[]
}
