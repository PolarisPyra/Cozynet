import React, { Suspense } from "react"

import { IconContext } from "@phosphor-icons/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom"

import { useHasCapability, useIsAdmin } from "@/app/features/admin/hooks"
import type { DianaCapability } from "@/app/shared/utils/rbac"
import { PageLoader } from "@/app/shared/components/common/page-loader"
import { SiteUpdateToast } from "@/app/shared/components/common/site-update-toast"
import { Toaster } from "@/components/composed/toaster"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { startSession } from "@/app/shared/hooks/auth/remembered-session"
import {
	lazyPage,
	loadAccount,
	loadAccountAllnet,
	loadAccountBemani,
	loadAccountCabinets,
	loadAccountGeneral,
	loadAdminArcades,
	loadAdminAudit,
	loadAdminPolicy,
	loadAdminUsers,
	loadChunithmAllSongs,
	loadChunithmFavorites,
	loadChunithmLeaderboard,
	loadChunithmProfile,
	loadChunithmRating,
	loadChunithmRivals,
	loadChunithmScores,
	loadChunithmSettings,
	loadChunithmSongLeaderboard,
	loadChunithmUserbox,
	loadFsdecryptPage,
	loadIcfEditorPage,
	loadIdacCatalog,
	loadIdacGarage,
	loadIdacProfile,
	loadIdacSettings,
	loadIdacTimeTrials,
	loadIdacUserbox,
	loadLoginContent,
	loadNotFound,
	loadOngekiAllSongs,
	loadOngekiCards,
	loadOngekiLeaderboard,
	loadOngekiProfile,
	loadOngekiRating,
	loadOngekiRivals,
	loadOngekiScores,
	loadOngekiSettings,
	loadOngekiSongLeaderboard,
	loadOngekiUserbox,
	loadPatcherPage,
	loadPopnAllSongs,
	loadPopnScores,
	loadPopnSettings,
	loadProfilePage,
	loadServerNews,
	loadSignUpContent,
	loadWelcomeContent,
	loadWelcomePage,
	preloadRemainingRoutes,
	preloadRoute
} from "@/app/shared/utils/route-loaders"

import { SidebarComponent } from "./app/shared/components/common/sidebar"
import { ThemeProvider } from "./app/shared/components/theme-provider"
import { SidebarPanel, SidebarProvider } from "@/components/composed/sidebar"
import { AuthProvider } from "./app/shared/context/auth"
import { ProtectedRoute } from "./app/shared/utils/protected"
import "@fontsource-variable/figtree"
import "@fontsource-variable/jetbrains-mono"
import "./index.css"

// Lazy-load pages and feature components to minimize initial JS payload
const WelcomePage = lazyPage(loadWelcomePage)
const WelcomeContent = lazyPage(loadWelcomeContent)
const LoginContent = lazyPage(loadLoginContent)
const SignUpContent = lazyPage(loadSignUpContent)
const ServerNews = lazyPage(loadServerNews)
const NotFound = lazyPage(loadNotFound)
const Account = lazyPage(loadAccount)
const AccountAllnet = lazyPage(loadAccountAllnet)
const AccountBemani = lazyPage(loadAccountBemani)
const AccountCabinets = lazyPage(loadAccountCabinets)
const AccountGeneral = lazyPage(loadAccountGeneral)
const ProfilePage = lazyPage(loadProfilePage)
const AdminUsers = lazyPage(loadAdminUsers)
const AdminArcades = lazyPage(loadAdminArcades)
const AdminPolicy = lazyPage(loadAdminPolicy)
const AdminAudit = lazyPage(loadAdminAudit)
const IcfEditorPage = lazyPage(loadIcfEditorPage)
const ChunithmAllSongs = lazyPage(loadChunithmAllSongs)
const ChunithmFavorites = lazyPage(loadChunithmFavorites)
const ChunithmLeaderboard = lazyPage(loadChunithmLeaderboard)
const ChunithmProfile = lazyPage(loadChunithmProfile)
const ChunithmRatingBaseList = lazyPage(loadChunithmRating)
const ChunithmRivals = lazyPage(loadChunithmRivals)
const ChunithmScorePage = lazyPage(loadChunithmScores)
const ChunithmSettingsPage = lazyPage(loadChunithmSettings)
const ChunithmSongLeaderboard = lazyPage(loadChunithmSongLeaderboard)
const ChunithmUserbox = lazyPage(loadChunithmUserbox)
const OngekiAllSongs = lazyPage(loadOngekiAllSongs)
const OngekiCards = lazyPage(loadOngekiCards)
const OngekiLeaderboard = lazyPage(loadOngekiLeaderboard)
const OngekiProfile = lazyPage(loadOngekiProfile)
const OngekiRatingFrames = lazyPage(loadOngekiRating)
const OngekiRivals = lazyPage(loadOngekiRivals)
const OngekiScorePage = lazyPage(loadOngekiScores)
const OngekiSettingsPage = lazyPage(loadOngekiSettings)
const OngekiSongLeaderboard = lazyPage(loadOngekiSongLeaderboard)
const OngekiUserbox = lazyPage(loadOngekiUserbox)
const PopnAllSongs = lazyPage(loadPopnAllSongs)
const PopnScorePage = lazyPage(loadPopnScores)
const PopnSettingsPage = lazyPage(loadPopnSettings)
const IdacProfilePage = lazyPage(loadIdacProfile)
const IdacGaragePage = lazyPage(loadIdacGarage)
const IdacTimeTrialsPage = lazyPage(loadIdacTimeTrials)
const IdacCatalogPage = lazyPage(loadIdacCatalog)
const IdacUserboxPage = lazyPage(loadIdacUserbox)
const IdacSettingsPage = lazyPage(loadIdacSettings)
const FsdecryptPage = lazyPage(loadFsdecryptPage)
const PatcherPage = lazyPage(loadPatcherPage)

const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 60_000,
			gcTime: 15 * 60_000,
			refetchOnWindowFocus: false,
			retry: 1
		}
	}
})

// Kick off route chunk download and session verification immediately in parallel before React mounts
const firstPage = preloadRoute(window.location.pathname)
startSession(queryClient)
preloadRemainingRoutes()

function AdminRoute() {
	const { isLoading } = useAuth()
	const isAdmin = useIsAdmin()

	if (isLoading) {
		return <PageLoader />
	}

	return isAdmin ? <Outlet /> : <Navigate to="/home" replace />
}

function CapabilityRoute({ capability }: { capability: DianaCapability }) {
	const { isLoading } = useAuth()
	const hasCapability = useHasCapability(capability)

	if (isLoading) {
		return <PageLoader />
	}

	return hasCapability ? <Outlet /> : <Navigate to="/home" replace />
}

function VisualViewportHeightUpdater() {
	React.useEffect(() => {
		let rafId = 0
		let lastApplied: string | null = null

		const applyViewportHeight = () => {
			rafId = 0
			const vv = window.visualViewport
			// On desktop, CSS 100dvh tracks window resizing natively without triggering root style recalcs.
			// Only set the custom property when visualViewport diverges from innerHeight (e.g. mobile keyboards).
			const needsOverride = vv != null && Math.abs(vv.height - window.innerHeight) > 1
			const next = needsOverride ? `${Math.round(vv.height)}px` : ""
			if (next === lastApplied) return
			lastApplied = next
			if (next) {
				document.documentElement.style.setProperty("--visual-viewport-height", next)
			} else {
				document.documentElement.style.removeProperty("--visual-viewport-height")
			}
		}

		const scheduleUpdate = () => {
			if (rafId) return
			rafId = requestAnimationFrame(applyViewportHeight)
		}

		applyViewportHeight()

		window.visualViewport?.addEventListener("resize", scheduleUpdate)
		window.addEventListener("orientationchange", scheduleUpdate)

		return () => {
			if (rafId) cancelAnimationFrame(rafId)
			window.visualViewport?.removeEventListener("resize", scheduleUpdate)
			window.removeEventListener("orientationchange", scheduleUpdate)
		}
	}, [])

	return null
}

// Inner shadow along the top edge of every icon stroke, used by the icon rule in index.css.
const IconInsetFilter = () => (
	<svg aria-hidden="true" width="0" height="0" className="pointer-events-none absolute">
		<filter id="icon-inset" x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
			<feOffset in="SourceAlpha" dy="0.6" result="offset" />
			<feGaussianBlur in="offset" stdDeviation="0.35" result="blurred" />
			<feComposite in="SourceAlpha" in2="blurred" operator="out" result="edge" />
			<feFlood floodColor="#000" floodOpacity="0.28" />
			<feComposite in2="edge" operator="in" result="shade" />
			<feMerge>
				<feMergeNode in="SourceGraphic" />
				<feMergeNode in="shade" />
			</feMerge>
		</filter>
	</svg>
)

const app = (
	<IconContext.Provider value={{ size: 20, weight: "bold" }}>
		<IconInsetFilter />
		<QueryClientProvider client={queryClient}>
		<BrowserRouter useTransitions={false}>
			<AuthProvider>
				<ThemeProvider>
					<VisualViewportHeightUpdater />
					<Toaster />
					<SiteUpdateToast />
					<Suspense
						fallback={
							<PageLoader fullScreen />
						}
					>
						<Routes>
							<Route path="/" element={<WelcomePage />}>
								<Route index element={<WelcomeContent />} />
								<Route path="/signup" element={<SignUpContent />} />
								<Route path="/login" element={<LoginContent />} />
							</Route>
							{/* Protected routes with Material 3 Expressive two-tone shell */}
							<Route element={<ProtectedRoute />}>
								<Route
									element={
										<div className="bg-shell text-on-surface flex h-[var(--visual-viewport-height,100dvh)] overflow-hidden">
											<SidebarProvider>
												<SidebarComponent />
												<SidebarPanel className="bg-surface md:bg-surface-container-lowest md:rounded-[2rem]">
													<Suspense
														fallback={
															<PageLoader />
														}
													>
														<Outlet />
													</Suspense>
												</SidebarPanel>
											</SidebarProvider>
										</div>
									}
								>
									<Route path="/home" element={<ServerNews />} />
									<Route path="/profile" element={<ProfilePage />} />
									<Route element={<AdminRoute />}>
										<Route path="/admin" element={<Navigate to="/admin/users" replace />} />
										<Route element={<CapabilityRoute capability="users.read" />}>
											<Route path="/admin/users" element={<AdminUsers />} />
										</Route>
										<Route element={<CapabilityRoute capability="arcades.read" />}>
											<Route path="/admin/arcades" element={<AdminArcades />} />
										</Route>
										<Route element={<CapabilityRoute capability="policy.manage" />}>
											<Route path="/admin/policy" element={<AdminPolicy />} />
										</Route>
										<Route element={<CapabilityRoute capability="audit.read" />}>
											<Route path="/admin/audit" element={<AdminAudit />} />
										</Route>
									</Route>
									<Route path="/admin/icf" element={<Navigate to="/tools/icf" replace />} />
									<Route path="/account" element={<Account />} />
									<Route path="/account/allnet" element={<AccountAllnet />} />
									<Route path="/account/bemani" element={<AccountBemani />} />
									<Route path="/account/cabinets" element={<AccountCabinets />} />
									<Route path="/account/general" element={<AccountGeneral />} />
									<Route path="/tools/fsdecrypt" element={<FsdecryptPage />} />
									<Route path="/tools/icf" element={<IcfEditorPage />} />
									<Route path="/tools/patcher" element={<PatcherPage />} />
									<Route path="/tools/patcher/:gameId" element={<PatcherPage />} />

									<Route path="/chunithm/settings" element={<ChunithmSettingsPage />} />
									<Route path="/chunithm/userbox" element={<ChunithmUserbox />} />
									<Route path="/chunithm/scores" element={<ChunithmScorePage />} />
									<Route path="/chunithm/favorites" element={<ChunithmFavorites />} />
									<Route path="/chunithm/favorites/:songId" element={<ChunithmFavorites />} />
									<Route path="/chunithm/leaderboard" element={<ChunithmLeaderboard />} />
									<Route path="/chunithm/song-leaderboard/:musicId/:chartId" element={<ChunithmSongLeaderboard />} />
									<Route path="/chunithm/allsongs" element={<ChunithmAllSongs />} />
									<Route path="/chunithm/rivals" element={<ChunithmRivals />} />
									<Route path="/chunithm/rating" element={<ChunithmRatingBaseList />} />
									<Route path="/chunithm/profile" element={<ChunithmProfile />} />

									<Route path="/ongeki/settings" element={<OngekiSettingsPage />} />
									<Route path="/ongeki/userbox" element={<OngekiUserbox />} />
									<Route path="/ongeki/allsongs" element={<OngekiAllSongs />} />
									<Route path="/ongeki/scores" element={<OngekiScorePage />} />
									<Route path="/ongeki/cards" element={<OngekiCards />} />
									<Route path="/ongeki/rating" element={<OngekiRatingFrames />} />
									<Route path="/ongeki/leaderboard" element={<OngekiLeaderboard />} />
									<Route path="/ongeki/song-leaderboard/:musicId/:chartId" element={<OngekiSongLeaderboard />} />
									<Route path="/ongeki/rivals" element={<OngekiRivals />} />
									<Route path="/ongeki/profile" element={<OngekiProfile />} />

									<Route path="/konami/popn/settings" element={<PopnSettingsPage />} />
									<Route path="/konami/popn/scores" element={<PopnScorePage />} />
									<Route path="/konami/popn/allsongs" element={<PopnAllSongs />} />

									<Route path="/idac/profile" element={<IdacProfilePage />} />
									<Route path="/idac/garage" element={<IdacGaragePage />} />
									<Route path="/idac/timetrials" element={<IdacTimeTrialsPage />} />
									<Route path="/idac/catalog" element={<IdacCatalogPage />} />
									<Route path="/idac/userbox" element={<IdacUserboxPage />} />
									<Route path="/idac/settings" element={<IdacSettingsPage />} />
								</Route>
							</Route>

							<Route path="*" element={<NotFound />} />
						</Routes>
					</Suspense>
				</ThemeProvider>
			</AuthProvider>
		</BrowserRouter>
	</QueryClientProvider>
	</IconContext.Provider>
)

const root = createRoot(document.getElementById("root") as HTMLElement)

// Rendering the app before the page's code arrives makes Suspense show its spinner, which React then holds
// for at least 300ms. Wait for the code, with a spinner of our own if it takes a moment.
const showLoader = setTimeout(() => {
	root.render(
		<ThemeProvider>
			<PageLoader fullScreen />
		</ThemeProvider>
	)
}, 250)
void firstPage.then(() => {
	clearTimeout(showLoader)
	root.render(env.USE_REACT_STRICT ? <React.StrictMode>{app}</React.StrictMode> : app)
})
