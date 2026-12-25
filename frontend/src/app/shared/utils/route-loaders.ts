import { type ComponentType, lazy } from "react"

export const loadWelcomePage = () => import("@/app/features/public/welcome-page")
export const loadWelcomeContent = () =>
	import("@/app/features/public/welcome-page").then(m => ({ default: m.WelcomeContent }))
export const loadLoginContent = () =>
	import("@/app/shared/components/common/login").then(m => ({ default: m.LoginContent }))
export const loadSignUpContent = () =>
	import("@/app/shared/components/common/signup").then(m => ({ default: m.SignUpContent }))

export const loadServerNews = () => import("@/app/shared/pages/home-page")
export const loadNotFound = () => import("@/app/shared/pages/not-found").then(m => ({ default: m.NotFound }))

export const loadAccount = () => import("@/app/features/account/pages/account")
export const loadAccountAllnet = () => import("@/app/features/account/pages/allnet")
export const loadAccountBemani = () => import("@/app/features/account/pages/bemani")
export const loadAccountCabinets = () => import("@/app/features/account/pages/cabinets")
export const loadAccountGeneral = () => import("@/app/features/account/pages/general")
export const loadProfilePage = () => import("@/app/features/account/pages/profile")

export const loadAdminUsers = () => import("@/app/features/admin/pages/admin-users")
export const loadAdminArcades = () => import("@/app/features/admin/pages/admin-arcades")
export const loadAdminPolicy = () => import("@/app/features/admin/pages/admin-policy")
export const loadAdminAudit = () => import("@/app/features/admin/pages/admin-audit")
export const loadIcfEditorPage = () => import("@/app/features/admin/pages/admin-icf-editor")
export const loadFsdecryptPage = () => import("@/app/features/fsdecrypt/pages/fsdecrypt")
export const loadPatcherPage = () => import("@/app/features/patcher/pages/patcher")

export const loadChunithmAllSongs = () => import("@/app/features/chunithm/pages/allsongs")
export const loadChunithmFavorites = () => import("@/app/features/chunithm/pages/favorites")
export const loadChunithmLeaderboard = () => import("@/app/features/chunithm/pages/leaderboard")
export const loadChunithmProfile = () => import("@/app/features/chunithm/pages/profile")
export const loadChunithmRating = () => import("@/app/features/chunithm/pages/rating")
export const loadChunithmRivals = () => import("@/app/features/chunithm/pages/rivals")
export const loadChunithmScores = () => import("@/app/features/chunithm/pages/scores")
export const loadChunithmSettings = () => import("@/app/features/chunithm/pages/settings")
export const loadChunithmSongLeaderboard = () => import("@/app/features/chunithm/pages/song-leaderboard")
export const loadChunithmUserbox = () => import("@/app/features/chunithm/pages/userbox")

export const loadOngekiAllSongs = () =>
	import("@/app/features/ongeki/pages/allsongs").then(m => ({ default: m.OngekiAllSongs }))
export const loadOngekiCards = () => import("@/app/features/ongeki/pages/cards")
export const loadOngekiLeaderboard = () => import("@/app/features/ongeki/pages/leaderboard")
export const loadOngekiProfile = () => import("@/app/features/ongeki/pages/profile")
export const loadOngekiRating = () =>
	import("@/app/features/ongeki/pages/rating").then(m => ({ default: m.OngekiRatingFrames }))
export const loadOngekiRivals = () =>
	import("@/app/features/ongeki/pages/rivals").then(m => ({ default: m.OngekiRivals }))
export const loadOngekiScores = () =>
	import("@/app/features/ongeki/pages/scores").then(m => ({ default: m.OngekiScorePage }))
export const loadOngekiSettings = () =>
	import("@/app/features/ongeki/pages/settings").then(m => ({ default: m.OngekiSettingsPage }))
export const loadOngekiSongLeaderboard = () => import("@/app/features/ongeki/pages/song-leaderboard")
export const loadOngekiUserbox = () => import("@/app/features/ongeki/pages/userbox")

export const loadPopnAllSongs = () => import("@/app/features/popn/pages/allsongs")
export const loadPopnScores = () => import("@/app/features/popn/pages/scores")
export const loadPopnSettings = () => import("@/app/features/popn/pages/settings")

export const loadIdacProfile = () => import("@/app/features/idac/pages/profile")
export const loadIdacGarage = () => import("@/app/features/idac/pages/garage")
export const loadIdacTimeTrials = () => import("@/app/features/idac/pages/timetrials")
export const loadIdacCatalog = () => import("@/app/features/idac/pages/catalog")
export const loadIdacUserbox = () => import("@/app/features/idac/pages/userbox")
export const loadIdacSettings = () => import("@/app/features/idac/pages/settings")

type RouteLoader = () => Promise<unknown>
type PageModule = { default: ComponentType }

const loadedPages = new Map<RouteLoader, unknown>()

async function loadPage(loader: RouteLoader): Promise<unknown> {
	const page = await loader()
	loadedPages.set(loader, page)
	return page
}

/**
 * React.lazy for a page, without a spinner when the page is already downloaded. A promise always makes
 * React.lazy show the Suspense fallback first, and React then keeps that on screen for at least 300ms.
 */
export function lazyPage(loader: () => Promise<PageModule>) {
	return lazy(() => {
		const page = loadedPages.get(loader) as PageModule | undefined
		if (!page) return loadPage(loader) as Promise<PageModule>
		// React only calls then(), so one that answers right away lets it render in the same pass
		return { then: (resolve: (page: PageModule) => void) => resolve(page) } as unknown as Promise<PageModule>
	})
}

const EXACT_ROUTE_LOADERS: Record<string, RouteLoader[]> = {
	"/": [loadWelcomePage],
	"/login": [loadWelcomePage, loadLoginContent],
	"/signup": [loadWelcomePage, loadSignUpContent],
	"/home": [loadServerNews],
	"/profile": [loadProfilePage],
	"/admin": [loadAdminUsers],
	"/admin/users": [loadAdminUsers],
	"/admin/arcades": [loadAdminArcades],
	"/admin/policy": [loadAdminPolicy],
	"/admin/audit": [loadAdminAudit],
	"/admin/icf": [loadIcfEditorPage],
	"/account": [loadAccount],
	"/account/allnet": [loadAccountAllnet],
	"/account/bemani": [loadAccountBemani],
	"/account/cabinets": [loadAccountCabinets],
	"/account/general": [loadAccountGeneral],
	"/tools/fsdecrypt": [loadFsdecryptPage],
	"/tools/icf": [loadIcfEditorPage],
	"/tools/patcher": [loadPatcherPage],
	"/chunithm/settings": [loadChunithmSettings],
	"/chunithm/userbox": [loadChunithmUserbox],
	"/chunithm/scores": [loadChunithmScores],
	"/chunithm/favorites": [loadChunithmFavorites],
	"/chunithm/leaderboard": [loadChunithmLeaderboard],
	"/chunithm/allsongs": [loadChunithmAllSongs],
	"/chunithm/rivals": [loadChunithmRivals],
	"/chunithm/rating": [loadChunithmRating],
	"/chunithm/profile": [loadChunithmProfile],
	"/ongeki/settings": [loadOngekiSettings],
	"/ongeki/userbox": [loadOngekiUserbox],
	"/ongeki/allsongs": [loadOngekiAllSongs],
	"/ongeki/scores": [loadOngekiScores],
	"/ongeki/cards": [loadOngekiCards],
	"/ongeki/rating": [loadOngekiRating],
	"/ongeki/leaderboard": [loadOngekiLeaderboard],
	"/ongeki/rivals": [loadOngekiRivals],
	"/ongeki/profile": [loadOngekiProfile],
	"/konami/popn/settings": [loadPopnSettings],
	"/konami/popn/scores": [loadPopnScores],
	"/konami/popn/allsongs": [loadPopnAllSongs],
	"/idac/profile": [loadIdacProfile],
	"/idac/garage": [loadIdacGarage],
	"/idac/timetrials": [loadIdacTimeTrials],
	"/idac/catalog": [loadIdacCatalog],
	"/idac/userbox": [loadIdacUserbox],
	"/idac/settings": [loadIdacSettings]
}

const preloadedPaths = new Set<string>()

export async function preloadRoute(pathname: string): Promise<void> {
	const normalized = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname
	if (preloadedPaths.has(normalized)) return
	preloadedPaths.add(normalized)

	let loaders = EXACT_ROUTE_LOADERS[normalized]
	if (!loaders) {
		if (normalized.startsWith("/chunithm/favorites/")) {
			loaders = [loadChunithmFavorites]
		} else if (normalized.startsWith("/chunithm/song-leaderboard/")) {
			loaders = [loadChunithmSongLeaderboard]
		} else if (normalized.startsWith("/ongeki/song-leaderboard/")) {
			loaders = [loadOngekiSongLeaderboard]
		} else if (normalized.startsWith("/tools/patcher/")) {
			loaders = [loadPatcherPage]
		}
	}

	if (!loaders) return
	try {
		await Promise.all(loaders.map(loadPage))
	} catch {
		preloadedPaths.delete(normalized)
	}
}

/** Once the page has loaded and the browser is idle, fetches the other pages one at a time so opening them is instant. */
export function preloadRemainingRoutes(): void {
	const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
	if (connection?.saveData) return

	const loaders = [...new Set(Object.values(EXACT_ROUTE_LOADERS).flat())]
	const whenIdle = (task: () => void) =>
		"requestIdleCallback" in window ? window.requestIdleCallback(task) : setTimeout(task, 200)
	const loadNext = () => {
		const loader = loaders.shift()
		if (!loader) return
		void loadPage(loader)
			.then(() => whenIdle(loadNext))
			.catch(() => {
				// Offline or a new release: the page loads normally when it is opened
			})
	}

	const start = () => setTimeout(() => whenIdle(loadNext), 1500)
	if (document.readyState === "complete") start()
	else window.addEventListener("load", start, { once: true })
}
