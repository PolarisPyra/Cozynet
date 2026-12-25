import {
	ArrowRightIcon,
	ArrowsLeftRightIcon,
	CardsThreeIcon,
	CreditCardIcon,
	PaletteIcon
} from "@phosphor-icons/react"
import { Link, Navigate, Outlet, useLocation } from "react-router-dom"

import { ModeToggle } from "@/app/shared/components/common/theme-switcher"
import { Button } from "@/app/shared/components/ui/button"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"

const SUPPORTED_GAMES = [
	{
		name: "Chunithm",
		detail: "Browse your play history, check your Best 30 rating, follow rivals, and swap out your avatar and userbox items.",
		tags: ["Playlog", "Best 30", "Rivals", "Userbox"]
	},
	{
		name: "Ongeki",
		detail: "Check your Re:Fresh P-Rating breakdown, look through your cards, and put together your decks before you play.",
		tags: ["P-Rating", "Cards", "Deck Builder", "Rivals"]
	},
	{
		name: "Initial D THE ARCADE",
		detail: "Explore your garage, inspect paint colors and dress-up parts, compare Time Trial splits, and customize your driver loadout.",
		tags: ["Garage", "Time Trials", "Catalog", "Userbox"]
	},
	{
		name: "Pop'n Music",
		detail: "Look back through your score history, search the song list, and manage your unlock settings across mixes.",
		tags: ["Score History", "Song List", "Unlocks"]
	}
] as const

const HIGHLIGHTS = [
	{
		icon: CardsThreeIcon,
		title: "Scores & ratings",
		detail: "Keep your playlogs, rating frames, and personal bests easy to look up."
	},
	{
		icon: PaletteIcon,
		title: "Userboxes & decks",
		detail: "Change trophies, nameplates, avatars, and Ongeki decks straight from your browser."
	},
	{
		icon: ArrowsLeftRightIcon,
		title: "Kamaitachi sync",
		detail: "Bring in your existing Kamaitachi scores or export new ones whenever you want."
	},
	{
		icon: CreditCardIcon,
		title: "Cards & cabinets",
		detail: "Manage your access codes, linked cabinets, and game settings from one account."
	}
] as const

export const WelcomeContent = () => (
	<div className="flex w-full flex-1 flex-col justify-between">
		<section className="relative flex flex-1 items-center px-6 py-12 sm:px-10 lg:px-14 lg:py-16">
			<div className="grid w-full grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-16">
				<div className="max-w-3xl">
					<h1 className="font-display text-on-surface text-4xl leading-[1.06] font-bold tracking-tight sm:text-5xl lg:text-6xl">
						A private server for your arcade games.
					</h1>

					<p className="text-on-surface-variant mt-5 max-w-xl text-base leading-relaxed sm:text-lg">
						Connect your cabinet and play like you normally would. When you want to change your userbox, build a deck, or manage your cards, you can do it here.
					</p>

					<div className="mt-8 flex flex-wrap items-center gap-3">
						<Button asChild size="lg" className="min-w-36 px-7">
							<Link to="/login">
								<span>Sign in</span>
								<ArrowRightIcon className="size-[18px]" />
							</Link>
						</Button>
						<Button asChild size="lg" variant="outline" className="min-w-40 px-7">
							<Link to="/signup">Create account</Link>
						</Button>
					</div>
				</div>

				<div className="border-outline-variant/45 bg-surface-container-low/70 divide-outline-variant/35 divide-y rounded-2xl border">
					{HIGHLIGHTS.map(item => {
						const Icon = item.icon
						return (
							<div key={item.title} className="flex items-start gap-4 px-5 py-4 sm:px-6">
								<div className="bg-surface-container-high text-on-surface-variant mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl">
									<Icon className="size-[18px]" />
								</div>
								<div className="min-w-0">
									<h2 className="font-display text-on-surface text-sm font-semibold">{item.title}</h2>
									<p className="text-on-surface-variant mt-0.5 text-sm leading-relaxed">{item.detail}</p>
								</div>
							</div>
						)
					})}
				</div>
			</div>
		</section>

		<section className="border-outline-variant/45 bg-surface-container-low/55 w-full shrink-0 border-t">
			<div className="divide-outline-variant/40 grid w-full grid-cols-1 divide-y md:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
				{SUPPORTED_GAMES.map(game => (
					<div key={game.name} className="flex flex-col justify-between gap-5 px-6 py-7 sm:px-10 lg:px-12 lg:py-9">
						<div>
							<h2 className="font-display text-on-surface text-xl font-bold tracking-tight">{game.name}</h2>
							<p className="text-on-surface-variant mt-2 text-sm leading-relaxed">{game.detail}</p>
						</div>

						<div className="flex flex-wrap gap-1.5">
							{game.tags.map(tag => (
								<span
									key={tag}
									className="bg-surface-container-high/80 text-on-surface-variant rounded-md px-2.5 py-1 text-xs font-medium"
								>
									{tag}
								</span>
							))}
						</div>
					</div>
				))}
			</div>
		</section>
	</div>
)

const WelcomePage = () => {
	const { user } = useAuth()
	const location = useLocation()
	const isLanding = location.pathname === "/"

	if (user && isLanding) {
		return <Navigate to="/home" replace />
	}

	return (
		<div className="bg-surface text-on-surface relative flex min-h-dvh w-full flex-col overflow-x-hidden">
			<div
				className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-primary/[0.06] to-transparent oled:hidden"
				aria-hidden="true"
			/>

			<header className="relative z-10 flex w-full shrink-0 items-center justify-between px-5 py-3.5 sm:px-8">
				<Link
					to="/"
					className="m3-spring-fast hover:bg-surface-container-high -ml-2.5 inline-flex items-center rounded-full px-2.5 py-1.5"
				>
					<span className="font-display text-on-surface text-lg font-bold tracking-tight">Cozynet</span>
				</Link>
				<ModeToggle />
			</header>

			<main
				className={
					isLanding
						? "relative z-10 flex min-h-0 w-full flex-1 flex-col"
						: "relative z-10 flex min-h-0 w-full flex-1 items-center justify-center px-4 py-8 sm:px-6"
				}
			>
				<Outlet />
			</main>
		</div>
	)
}

export default WelcomePage
