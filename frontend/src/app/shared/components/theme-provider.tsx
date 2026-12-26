import { createContext, useContext, useEffect, useMemo, useState } from "react"

export type ThemeMode = "dark" | "light" | "system"
type ResolvedTheme = "dark" | "light"

export const THEMES = [
	{ id: "default", label: "Default", swatch: "#5b46df", container: "#e4dfff" },
	{ id: "oled", label: "OLED black", swatch: "#000000", container: "#a8c7fa" },
	{ id: "rose-pine", label: "Rosé Pine", swatch: "#393552", container: "#ebbcba" },
	{ id: "gruvbox", label: "Gruvbox", swatch: "#3c3836", container: "#fe8019" },
	{ id: "cobalt2", label: "Cobalt2", swatch: "#193549", container: "#ffc600" }
] as const

export const ACCENTS = [
	{ id: "violet", label: "Violet", swatch: "#7565ea" },
	{ id: "rose", label: "Sakura", swatch: "#d6458a" },
	{ id: "amber", label: "Solar", swatch: "#d08327" },
	{ id: "emerald", label: "Jade", swatch: "#1b9e82" },
	{ id: "cobalt", label: "Cobalt", swatch: "#3b78ea" },
	{ id: "mono", label: "Mono", swatch: "#d4d4d4" }
] as const

export type ThemeId = (typeof THEMES)[number]["id"]
export type AccentId = (typeof ACCENTS)[number]["id"]

const MODE_KEY = "vite-ui-theme"
const THEME_KEY = "cozynet-theme"
const ACCENT_KEY = "cozynet-accent"
// Themes and accents used to be one setting. Read it until a new choice is saved.
const OLD_SCHEME_KEY = "cozynet-m3-scheme"

const findTheme = (value: string | null) => THEMES.find(item => item.id === value)?.id
const findAccent = (value: string | null) => ACCENTS.find(item => item.id === value)?.id

const readMode = (): ThemeMode => {
	const stored = localStorage.getItem(MODE_KEY)
	return stored === "dark" || stored === "light" ? stored : "system"
}

const readTheme = (): ThemeId =>
	findTheme(localStorage.getItem(THEME_KEY) ?? localStorage.getItem(OLD_SCHEME_KEY)) ?? "default"

/** null means the theme's own colour */
const readAccent = (): AccentId | null => {
	const stored = localStorage.getItem(ACCENT_KEY)
	if (stored !== null) return findAccent(stored) ?? null
	const old = findAccent(localStorage.getItem(OLD_SCHEME_KEY))
	// Violet was the default, so it isn't a choice worth carrying to other themes
	return old && old !== "violet" ? old : null
}

type ThemeContextValue = {
	mode: ThemeMode
	resolvedTheme: ResolvedTheme
	setMode: (mode: ThemeMode) => void
	theme: ThemeId
	setTheme: (theme: ThemeId) => void
	accent: AccentId | null
	setAccent: (accent: AccentId | null) => void
}

const ThemeProviderContext = createContext<ThemeContextValue | undefined>(undefined)

const getSystemTheme = (): ResolvedTheme =>
	window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"

export function ThemeProvider({ children }: { children: React.ReactNode }) {
	const [mode, setModeState] = useState(readMode)
	const [theme, setThemeState] = useState(readTheme)
	const [accent, setAccentState] = useState(readAccent)
	const [systemTheme, setSystemTheme] = useState(getSystemTheme)

	useEffect(() => {
		const media = window.matchMedia("(prefers-color-scheme: dark)")
		const handleChange = () => setSystemTheme(media.matches ? "dark" : "light")
		handleChange()
		media.addEventListener("change", handleChange)
		return () => media.removeEventListener("change", handleChange)
	}, [])

	// Follow changes made in other tabs
	useEffect(() => {
		const handleStorage = () => {
			setModeState(readMode())
			setThemeState(readTheme())
			setAccentState(readAccent())
		}
		window.addEventListener("storage", handleStorage)
		return () => window.removeEventListener("storage", handleStorage)
	}, [])

	// OLED black has no light version
	const resolvedTheme: ResolvedTheme = theme === "oled" ? "dark" : mode === "system" ? systemTheme : mode

	useEffect(() => {
		const root = document.documentElement
		root.classList.remove("light", "dark")
		root.classList.add(resolvedTheme)
		if (theme === "default") delete root.dataset.theme
		else root.dataset.theme = theme
		if (accent) root.dataset.accent = accent
		else delete root.dataset.accent
	}, [resolvedTheme, theme, accent])

	const value = useMemo(
		() => ({
			mode,
			resolvedTheme,
			setMode: (next: ThemeMode) => {
				localStorage.setItem(MODE_KEY, next)
				setModeState(next)
			},
			theme,
			setTheme: (next: ThemeId) => {
				// Save both, so the old combined setting is no longer read
				localStorage.setItem(THEME_KEY, next)
				localStorage.setItem(ACCENT_KEY, accent ?? "")
				setThemeState(next)
			},
			accent,
			setAccent: (next: AccentId | null) => {
				localStorage.setItem(THEME_KEY, theme)
				localStorage.setItem(ACCENT_KEY, next ?? "")
				setAccentState(next)
			}
		}),
		[mode, resolvedTheme, theme, accent]
	)

	return <ThemeProviderContext.Provider value={value}>{children}</ThemeProviderContext.Provider>
}

export const useTheme = () => {
	const context = useContext(ThemeProviderContext)

	if (context === undefined) throw new Error("useTheme must be used within a ThemeProvider")

	return context
}
