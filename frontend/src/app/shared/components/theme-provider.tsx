import { createContext, useContext, useEffect, useMemo, useState } from "react"

type Theme = "dark" | "light" | "system"
type ResolvedTheme = "dark" | "light"

type ThemeProviderProps = {
	children: React.ReactNode
	defaultTheme?: Theme
	storageKey?: string
}

type ThemeProviderState = {
	theme: Theme
	resolvedTheme: ResolvedTheme
	setTheme: (theme: Theme) => void
}

const initialState: ThemeProviderState = {
	theme: "system",
	resolvedTheme: "dark",
	setTheme: () => null
}

const ThemeProviderContext = createContext<ThemeProviderState>(initialState)

const getSystemTheme = (): ResolvedTheme => {
	if (typeof window === "undefined") return "dark"
	return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

export function ThemeProvider({
	children,
	defaultTheme = "system",
	storageKey = "vite-ui-theme",
	...props
}: ThemeProviderProps) {
	const [theme, setThemeState] = useState<Theme>(() => {
		if (typeof window === "undefined") return defaultTheme
		return (localStorage.getItem(storageKey) as Theme) || defaultTheme
	})
	const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getSystemTheme)

	useEffect(() => {
		const media = window.matchMedia("(prefers-color-scheme: dark)")
		const handleChange = () => setSystemTheme(media.matches ? "dark" : "light")
		handleChange()
		media.addEventListener("change", handleChange)
		return () => media.removeEventListener("change", handleChange)
	}, [])

	const resolvedTheme: ResolvedTheme = theme === "system" ? systemTheme : theme

	useEffect(() => {
		const root = window.document.documentElement
		root.classList.remove("light", "dark")
		root.classList.add(resolvedTheme)
	}, [resolvedTheme])

	const value = useMemo(
		() => ({
			theme,
			resolvedTheme,
			setTheme: (next: Theme) => {
				localStorage.setItem(storageKey, next)
				setThemeState(next)
			}
		}),
		[theme, resolvedTheme, storageKey]
	)

	return (
		<ThemeProviderContext.Provider {...props} value={value}>
			{children}
		</ThemeProviderContext.Provider>
	)
}

export const useTheme = () => {
	const context = useContext(ThemeProviderContext)

	if (context === undefined) throw new Error("useTheme must be used within a ThemeProvider")

	return context
}
