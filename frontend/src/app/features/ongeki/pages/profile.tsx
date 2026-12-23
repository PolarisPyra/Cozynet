import { useMemo } from "react"

import { UserCircleIcon } from "@phosphor-icons/react"

import { OngekiRatingColors } from "@/app/features/ongeki/components/rating-colors"
import { useOngekiProfile, useOngekiRatingColor, useOngekiVersion } from "@/app/features/ongeki/hooks"
import Header from "@/app/shared/components/common/header"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/shared/components/ui/card"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { formatOngekiProfileDate } from "@/app/shared/utils/ongeki"
import { convertOngekiRating } from "@/app/shared/utils/profile-rating-utils"
import { getOngekiLogo } from "@/app/shared/utils/version-logos"

interface StatRowProps {
	label: string
	children: React.ReactNode
}

const StatRow = ({ label, children }: StatRowProps) => (
	<div className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
		<span className="text-on-surface-variant text-sm">{label}</span>
		<div className="flex items-center gap-2 text-sm font-medium">{children}</div>
	</div>
)

const DateBadges = ({ dateString }: { dateString: string | null }) => {
	const { date, time } = formatOngekiProfileDate(dateString)
	return (
		<div className="flex items-center gap-1.5 tabular-nums">
			<Badge variant="secondary">{date}</Badge>
			<Badge variant="outline">{time}</Badge>
		</div>
	)
}

interface PlayerRatingDisplayProps {
	rating: number
	version: number
	isRefreshOrAbove: boolean
	colorName: string | null
}

const PlayerRatingDisplay = ({ rating, version, isRefreshOrAbove, colorName }: PlayerRatingDisplayProps) => (
	<div className="flex items-center gap-2.5 tabular-nums">
		{rating > 0 && version ? (
			<span className="font-display text-lg font-bold">
				<OngekiRatingColors rating={rating} version={version} decimals={isRefreshOrAbove ? 3 : 2} />
			</span>
		) : (
			<span className="text-on-surface text-sm font-semibold">-</span>
		)}
		{colorName && <Badge variant="secondary">{colorName}</Badge>}
	</div>
)

const VersionLogoBadge = ({ version }: { version: number | null }) => {
	if (!version) return null
	const logo = getOngekiLogo.getLogo(version)
	if (!logo) return null

	return (
		<div className="bg-surface-container inline-flex items-center rounded-full px-3 py-1.5">
			<img src={logo} alt="Version Logo" className="max-h-5 w-auto object-contain" />
		</div>
	)
}

const OngekiProfile = () => {
	const { user } = useAuth()
	const version = useOngekiVersion()
	const { data: profile, isLoading } = useOngekiProfile()

	const isRefreshOrAbove = version >= 8

	const playerRating = useMemo(() => {
		if (!profile) return 0
		const { rating } = convertOngekiRating(profile.playerRating, profile.newPlayerRating, version)
		return rating ?? 0
	}, [profile, version])

	const ratingColor = useOngekiRatingColor(playerRating)

	if (isLoading) {
		return (
			<Container>
				<Header title="Profile" />
				<Body size="narrow">
					<div className="flex flex-1 items-center justify-center">
						<Spinner size={28} />
					</div>
				</Body>
			</Container>
		)
	}

	if (!profile) {
		return (
			<Container>
				<Header title="Profile" />
				<Body size="narrow">
					<EmptyState
						icon={<UserCircleIcon className="h-5 w-5" />}
						title="No profile data available"
						description="Play O.N.G.E.K.I. on a connected cabinet to initialize your player profile."
						className="flex-1"
					/>
				</Body>
			</Container>
		)
	}

	const displayName = (profile.userName || user?.username || "Player").trim()

	return (
		<Container>
			<Header
				title={
					<span className="flex min-w-0 items-baseline gap-2">
						<span className="truncate">{`${displayName}'s`}</span>
						<span className="shrink-0">Profile</span>
					</span>
				}
			/>
			<Body size="narrow">
				<Card>
					<CardHeader className="flex flex-row items-center justify-between gap-4">
						<CardTitle>Player Stats</CardTitle>
						<VersionLogoBadge version={version} />
					</CardHeader>
					<CardContent>
						<div className="bg-surface-container space-y-1 rounded-[20px] px-4 py-3">
							<StatRow label="Player Rating">
								<PlayerRatingDisplay
									rating={playerRating}
									version={version}
									isRefreshOrAbove={isRefreshOrAbove}
									colorName={ratingColor?.colorName ?? null}
								/>
							</StatRow>
							<StatRow label="First Play">
								<DateBadges dateString={profile.firstPlayDate} />
							</StatRow>
							<StatRow label="Last Played">
								<DateBadges dateString={profile.lastPlayDate} />
							</StatRow>
						</div>
					</CardContent>
				</Card>
			</Body>
		</Container>
	)
}

export default OngekiProfile
