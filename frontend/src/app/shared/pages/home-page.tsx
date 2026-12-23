import { useMemo } from "react"

import {
	ArrowUpRightIcon,
	CalendarBlankIcon,
	ClockIcon,
	GitCommitIcon,
	GridFourIcon,
	TrophyIcon,
	VinylRecordIcon
} from "@phosphor-icons/react"
import { Link } from "react-router-dom"

import Header from "@/app/shared/components/common/header"
import { Badge } from "@/app/shared/components/ui/badge"
import { M3SoftBurstShape } from "@/app/shared/components/ui/m3-shapes"
import { Body, Container } from "@/app/shared/pages/layout/layout"
import { formatUtcBuildDateTime } from "@/app/shared/utils/datetime"
import { preloadRoute } from "@/app/shared/utils/route-loaders"

const QUICK_LINKS = [
	{
		name: "Chunithm",
		icon: TrophyIcon,
		badgeClass: "bg-primary-container text-on-primary-container",
		href: "/chunithm/scores"
	},
	{
		name: "Ongeki",
		icon: GridFourIcon,
		badgeClass: "bg-secondary-container text-on-secondary-container",
		href: "/ongeki/scores"
	},
	{
		name: "Pop'n Music",
		icon: VinylRecordIcon,
		badgeClass: "bg-tertiary-container text-on-tertiary-container",
		href: "/konami/popn/scores"
	}
] as const

const ServerNews = () => {
	const buildInfo = useMemo(() => {
		const { date, time } = formatUtcBuildDateTime(env.BUILD_DATE_YEAR_MONTH_DAY, env.BUILD_TIME_12_HOUR)
		return {
			date,
			time,
			hash: env.BUILD_HASH
		}
	}, [])

	return (
		<Container>
			<Header title="Announcements" />
			<Body className="gap-5">
				<section className="bg-primary-container/80 text-on-primary-container relative shrink-0 overflow-hidden rounded-[28px] p-6 sm:p-7">
					<M3SoftBurstShape className="text-primary/12 pointer-events-none absolute -top-12 -right-12 size-52" />

					<div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
						<div>
							<span className="text-xs font-semibold tracking-wider uppercase opacity-75">Active Deployment</span>
							<h2 className="m3-headline-small mt-1">Latest Cozynet Build</h2>
						</div>
						<Badge className="bg-surface-container-lowest/85 text-primary gap-1.5 px-3 py-1 font-mono text-xs font-bold tabular-nums">
							<GitCommitIcon className="size-4" />
							{buildInfo.hash}
						</Badge>
					</div>

					<div className="relative z-10 mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="bg-surface-container-lowest/85 text-on-surface flex items-center gap-3.5 rounded-[20px] px-4 py-3.5">
							<div className="bg-secondary-container text-on-secondary-container flex size-10 shrink-0 items-center justify-center rounded-[14px]">
								<CalendarBlankIcon className="size-[18px]" />
							</div>
							<div>
								<p className="text-on-surface-variant text-xs font-medium">Deployed Date</p>
								<p className="font-display mt-0.5 text-sm font-bold tabular-nums">{buildInfo.date}</p>
							</div>
						</div>
						<div className="bg-surface-container-lowest/85 text-on-surface flex items-center gap-3.5 rounded-[20px] px-4 py-3.5">
							<div className="bg-tertiary-container text-on-tertiary-container flex size-10 shrink-0 items-center justify-center rounded-[14px]">
								<ClockIcon className="size-[18px]" />
							</div>
							<div>
								<p className="text-on-surface-variant text-xs font-medium">Local Time</p>
								<p className="font-display mt-0.5 text-sm font-bold tabular-nums">{buildInfo.time}</p>
							</div>
						</div>
					</div>
				</section>

				<section className="flex min-h-0 flex-1 flex-col gap-3">
					<h2 className="font-display text-on-surface-variant shrink-0 px-1 text-xs font-semibold tracking-wider uppercase">
						Jump into a game
					</h2>
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
						{QUICK_LINKS.map(game => {
							const Icon = game.icon
							return (
								<Link
									key={game.name}
									to={game.href}
									onMouseEnter={() => preloadRoute(game.href)}
									onFocus={() => preloadRoute(game.href)}
									className="bg-surface-container-low hover:bg-secondary-container/60 m3-spring-fast group flex flex-col justify-between rounded-[28px] p-5"
								>
									<div className="flex items-center justify-between gap-2">
										<div className={`flex size-11 items-center justify-center rounded-[16px] ${game.badgeClass}`}>
											<Icon className="size-5" />
										</div>
										<span className="bg-surface-container-high text-on-surface-variant group-hover:bg-primary group-hover:text-on-primary m3-spring-fast flex size-9 items-center justify-center rounded-full">
											<ArrowUpRightIcon className="size-[18px]" />
										</span>
									</div>
									<h3 className="font-display text-on-surface mt-5 text-lg font-bold tracking-tight">
										{game.name}
									</h3>
								</Link>
							)
						})}
					</div>
				</section>
			</Body>
		</Container>
	)
}

export default ServerNews
