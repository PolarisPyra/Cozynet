import { useMemo } from "react"

import { CalendarBlankIcon, ClockIcon, GitCommitIcon } from "@phosphor-icons/react"

import Header from "@/app/shared/components/common/header"
import { Badge } from "@/app/shared/components/ui/badge"
import { M3SoftBurstShape } from "@/app/shared/components/ui/m3-shapes"
import { Body, Container } from "@/app/shared/pages/layout/layout"
import { formatUtcBuildDateTime } from "@/app/shared/utils/datetime"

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
			<Body>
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
			</Body>
		</Container>
	)
}

export default ServerNews
