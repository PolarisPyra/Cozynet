import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"

export type M3ColorScheme =
	| "violet"
	| "rose"
	| "amber"
	| "emerald"
	| "cobalt"
	| "rose-pine"
	| "gruvbox"
	| "cobalt2"

export const M3_SCHEMES: ReadonlyArray<{
	id: M3ColorScheme
	label: string
	swatch: string
	container: string
}> = [
	{ id: "violet", label: "Violet", swatch: "#5b46df", container: "#e4dfff" },
	{ id: "rose", label: "Sakura", swatch: "#b52367", container: "#ffd8e6" },
	{ id: "amber", label: "Solar", swatch: "#935300", container: "#ffdcbb" },
	{ id: "emerald", label: "Jade", swatch: "#006b58", container: "#9bf3db" },
	{ id: "cobalt", label: "Cobalt", swatch: "#1a5ed8", container: "#d9e2ff" },
	{ id: "rose-pine", label: "Rosé Pine", swatch: "#393552", container: "#ebbcba" },
	{ id: "gruvbox", label: "Gruvbox", swatch: "#3c3836", container: "#fe8019" },
	{ id: "cobalt2", label: "Cobalt2", swatch: "#193549", container: "#ffc600" }
] as const

const DEFAULT_ACCENT_COLOR = "#5b46df"
const ACCENT_COLOR_KEY = "profile-banner-color"
const M3_SCHEME_KEY = "cozynet-m3-scheme"

const isValidHex = (value: string): boolean => /^#[0-9A-Fa-f]{6}$/.test(value)
const isValidScheme = (value: string): value is M3ColorScheme =>
	M3_SCHEMES.some(scheme => scheme.id === value)

type AccentColorProviderProps = {
	children: React.ReactNode
	defaultColor?: string
	storageKey?: string
}

type AccentColorProviderState = {
	accentColor: string
	setAccentColor: (color: string) => void
	scheme: M3ColorScheme
	setScheme: (scheme: M3ColorScheme) => void
}

const initialState: AccentColorProviderState = {
	accentColor: DEFAULT_ACCENT_COLOR,
	setAccentColor: () => null,
	scheme: "violet",
	setScheme: () => null
}

const AccentColorProviderContext = createContext<AccentColorProviderState>(initialState)

export function AccentColorProvider({
	children,
	defaultColor = DEFAULT_ACCENT_COLOR,
	storageKey = ACCENT_COLOR_KEY,
	...props
}: AccentColorProviderProps) {
	const [accentColor, setAccentColorState] = useState<string>(() => {
		if (typeof window === "undefined") return defaultColor
		const stored = localStorage.getItem(storageKey)
		return stored && isValidHex(stored) ? stored : defaultColor
	})

	const [scheme, setSchemeState] = useState<M3ColorScheme>(() => {
		if (typeof window === "undefined") return "violet"
		const stored = localStorage.getItem(M3_SCHEME_KEY)
		return stored && isValidScheme(stored) ? stored : "violet"
	})

	useEffect(() => {
		const root = document.documentElement
		if (scheme === "violet") {
			delete root.dataset.m3Scheme
		} else {
			root.dataset.m3Scheme = scheme
		}
	}, [scheme])

	useEffect(() => {
		const handleStorageChange = () => {
			const stored = localStorage.getItem(storageKey)
			if (stored && isValidHex(stored) && stored !== accentColor) {
				setAccentColorState(stored)
			}
			const storedScheme = localStorage.getItem(M3_SCHEME_KEY)
			if (storedScheme && isValidScheme(storedScheme) && storedScheme !== scheme) {
				setSchemeState(storedScheme)
			}
		}

		window.addEventListener("storage", handleStorageChange)
		window.addEventListener("bannerColorChange", handleStorageChange)

		return () => {
			window.removeEventListener("storage", handleStorageChange)
			window.removeEventListener("bannerColorChange", handleStorageChange)
		}
	}, [accentColor, scheme, storageKey])

	const setAccentColor = useCallback(
		(color: string) => {
			if (isValidHex(color)) {
				localStorage.setItem(storageKey, color)
				setAccentColorState(color)
				window.dispatchEvent(new Event("bannerColorChange"))
			}
		},
		[storageKey]
	)

	const setScheme = useCallback((next: M3ColorScheme) => {
		localStorage.setItem(M3_SCHEME_KEY, next)
		setSchemeState(next)
	}, [])

	const value = useMemo(
		() => ({
			accentColor,
			setAccentColor,
			scheme,
			setScheme
		}),
		[accentColor, setAccentColor, scheme, setScheme]
	)

	return (
		<AccentColorProviderContext.Provider {...props} value={value}>
			{children}
		</AccentColorProviderContext.Provider>
	)
}

export const useAccentColor = () => {
	const context = useContext(AccentColorProviderContext)

	if (context === undefined) throw new Error("useAccentColor must be used within an AccentColorProvider")

	return context.accentColor
}

export const useAccentColorContext = () => {
	const context = useContext(AccentColorProviderContext)

	if (context === undefined) throw new Error("useAccentColorContext must be used within an AccentColorProvider")

	return context
}
