import React, { Suspense } from "react"

import { IconContext } from "@phosphor-icons/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom"

import { useIsAdmin } from "@/app/features/admin/hooks"
import Spinner from "@/app/shared/components/common/spinner"
import { Toaster } from "@/app/shared/components/ui/sonner"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { verifySessionRequest } from "@/app/shared/hooks/auth/use-verify-session"
import {
	loadAccount,
	loadAccountAllnet,
	loadAccountBemani,
	loadAccountCabinets,
	loadAccountGeneral,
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
	preloadRoute
} from "@/app/shared/utils/route-loaders"

import { AccentColorProvider } from "./app/shared/components/accent-color-provider"
import { SidebarComponent } from "./app/shared/components/common/sidebar"
import { ThemeProvider } from "./app/shared/components/theme-provider"
import { SidebarProvider } from "./app/shared/components/ui/sidebar"
import { AuthProvider } from "./app/shared/context/auth"
import { ProtectedRoute } from "./app/shared/utils/protected"
import "@fontsource-variable/figtree"
import "@fontsource-variable/jetbrains-mono"
import "./index.css"

// Lazy-load pages and feature components to minimize initial JS payload
const WelcomePage = React.lazy(loadWelcomePage)
const WelcomeContent = React.lazy(loadWelcomeContent)
const LoginContent = React.lazy(loadLoginContent)
const SignUpContent = React.lazy(loadSignUpContent)
const ServerNews = React.lazy(loadServerNews)
const NotFound = React.lazy(loadNotFound)
const Account = React.lazy(loadAccount)
const AccountAllnet = React.lazy(loadAccountAllnet)
const AccountBemani = React.lazy(loadAccountBemani)
const AccountCabinets = React.lazy(loadAccountCabinets)
const AccountGeneral = React.lazy(loadAccountGeneral)
const ProfilePage = React.lazy(loadProfilePage)
const AdminUsers = React.lazy(loadAdminUsers)
const IcfEditorPage = React.lazy(loadIcfEditorPage)
const ChunithmAllSongs = React.lazy(loadChunithmAllSongs)
const ChunithmFavorites = React.lazy(loadChunithmFavorites)
const ChunithmLeaderboard = React.lazy(loadChunithmLeaderboard)
const ChunithmProfile = React.lazy(loadChunithmProfile)
const ChunithmRatingBaseList = React.lazy(loadChunithmRating)
const ChunithmRivals = React.lazy(loadChunithmRivals)
const ChunithmScorePage = React.lazy(loadChunithmScores)
const ChunithmSettingsPage = React.lazy(loadChunithmSettings)
const ChunithmSongLeaderboard = React.lazy(loadChunithmSongLeaderboard)
const ChunithmUserbox = React.lazy(loadChunithmUserbox)
const OngekiAllSongs = React.lazy(loadOngekiAllSongs)
const OngekiCards = React.lazy(loadOngekiCards)
const OngekiLeaderboard = React.lazy(loadOngekiLeaderboard)
const OngekiProfile = React.lazy(loadOngekiProfile)
const OngekiRatingFrames = React.lazy(loadOngekiRating)
const OngekiRivals = React.lazy(loadOngekiRivals)
const OngekiScorePage = React.lazy(loadOngekiScores)
const OngekiSettingsPage = React.lazy(loadOngekiSettings)
const OngekiSongLeaderboard = React.lazy(loadOngekiSongLeaderboard)
const OngekiUserbox = React.lazy(loadOngekiUserbox)
const PopnAllSongs = React.lazy(loadPopnAllSongs)
const PopnScorePage = React.lazy(loadPopnScores)
const PopnSettingsPage = React.lazy(loadPopnSettings)
const FsdecryptPage = React.lazy(loadFsdecryptPage)
const PatcherPage = React.lazy(loadPatcherPage)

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
preloadRoute(window.location.pathname)
void queryClient.prefetchQuery({
	queryKey: ["auth", "verify"],
	queryFn: verifySessionRequest,
	staleTime: 5 * 60 * 1000
})

function AdminRoute() {
	const { isLoading } = useAuth()
	const isAdmin = useIsAdmin()

	if (isLoading) {
		return (
			<div className="flex flex-1 items-center justify-center">
				<Spinner size={44} />
			</div>
		)
	}

	return isAdmin ? <Outlet /> : <Navigate to="/home" replace />
}

function VisualViewportHeightUpdater() {
	React.useEffect(() => {
		const updateViewportHeight = () => {
			const height = window.visualViewport?.height ?? window.innerHeight
			document.documentElement.style.setProperty("--visual-viewport-height", `${height}px`)
		}

		updateViewportHeight()

		window.visualViewport?.addEventListener("resize", updateViewportHeight)
		window.visualViewport?.addEventListener("scroll", updateViewportHeight)
		window.addEventListener("resize", updateViewportHeight)
		window.addEventListener("orientationchange", updateViewportHeight)

		return () => {
			window.visualViewport?.removeEventListener("resize", updateViewportHeight)
			window.visualViewport?.removeEventListener("scroll", updateViewportHeight)
			window.removeEventListener("resize", updateViewportHeight)
			window.removeEventListener("orientationchange", updateViewportHeight)
		}
	}, [])

	return null
}

const app = (
	<IconContext.Provider value={{ size: 20, weight: "duotone" }}>
		<QueryClientProvider client={queryClient}>
		<BrowserRouter useTransitions={false}>
			<AuthProvider>
				<ThemeProvider>
					<AccentColorProvider>
						<VisualViewportHeightUpdater />
						<Toaster />
						<Suspense
							fallback={
								<div className="bg-surface flex min-h-screen items-center justify-center">
									<Spinner size={48} />
								</div>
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
											<div className="bg-surface-container text-on-surface flex h-[var(--visual-viewport-height,100dvh)] overflow-hidden">
												<SidebarProvider>
													<SidebarComponent />
													<div className="bg-surface md:bg-surface-container-lowest flex min-h-0 flex-1 flex-col overflow-hidden md:my-2.5 md:mr-2.5 md:rounded-[2rem]">
														<Suspense
															fallback={
																<div className="flex flex-1 items-center justify-center">
																	<Spinner size={44} />
																</div>
															}
														>
															<Outlet />
														</Suspense>
													</div>
												</SidebarProvider>
											</div>
										}
									>
										<Route path="/home" element={<ServerNews />} />
										<Route path="/profile" element={<ProfilePage />} />
										<Route element={<AdminRoute />}>
											<Route path="/admin" element={<Navigate to="/admin/users" replace />} />
											<Route path="/admin/users" element={<AdminUsers />} />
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
									</Route>
								</Route>

								<Route path="*" element={<NotFound />} />
							</Routes>
						</Suspense>
					</AccentColorProvider>
				</ThemeProvider>
			</AuthProvider>
		</BrowserRouter>
	</QueryClientProvider>
	</IconContext.Provider>
)

const root = createRoot(document.getElementById("root") as HTMLElement)
root.render(env.USE_REACT_STRICT ? <React.StrictMode>{app}</React.StrictMode> : app)
