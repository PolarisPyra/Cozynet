import { UserCircleIcon } from "@phosphor-icons/react"

import { ChunithmRatingColors } from "@/app/features/chunithm/components/rating-colors"
import { useChunithmProfile, useChunithmRatingColor, useChunithmVersion } from "@/app/features/chunithm/hooks"
import Header from "@/app/shared/components/common/header"
import Spinner from "@/app/shared/components/common/spinner"
import { Badge } from "@/app/shared/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/shared/components/ui/card"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { formatSqlDateToLocalParts } from "@/app/shared/utils/chunithm"
import { convertChunithmRating } from "@/app/shared/utils/profile-rating-utils"
import { getChunithmLogo } from "@/app/shared/utils/version-logos"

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

const DateBadges = ({ dateString }: { dateString: string | null | undefined }) => {
	const { date, time } = formatSqlDateToLocalParts(dateString ?? undefined)
	return (
		<div className="flex items-center gap-1.5 tabular-nums">
			<Badge variant="secondary">{date}</Badge>
			<Badge variant="outline">{time}</Badge>
		</div>
	)
}

const DAN_NUMERALS = ["", "I", "II", "III", "IV", "V", "INFINITE"] as const

const danToRoman = (dan: number | null): string | null => {
	if (dan === null || dan === 0) return null
	return dan < DAN_NUMERALS.length ? DAN_NUMERALS[dan] : dan.toString()
}

const PlayerRatingDisplay = ({
	rating,
	version,
	colorName
}: {
	rating: number
	version: number
	colorName: string | null
}) => (
	<div className="flex items-center gap-2.5 tabular-nums">
		{rating > 0 && version ? (
			<span className="font-display text-lg font-bold">
				<ChunithmRatingColors rating={rating} version={version} />
			</span>
		) : (
			<span className="text-on-surface text-sm font-semibold">-</span>
		)}
		{colorName && <Badge variant="secondary">{colorName}</Badge>}
	</div>
)

const VersionLogoBadge = ({ version }: { version: number | null }) => {
	if (!version) return null
	const logo = getChunithmLogo.getLogo(version)
	if (!logo) return null

	return (
		<div className="bg-surface-container inline-flex items-center rounded-full px-3 py-1.5">
			<img src={logo} alt="Version Logo" className="max-h-5 w-auto object-contain" />
		</div>
	)
}

const ChunithmProfile = () => {
	const { user } = useAuth()
	const version = useChunithmVersion()
	const { data: profile, isLoading } = useChunithmProfile()

	const playerRating = convertChunithmRating(profile?.playerRating ?? null) ?? 0
	const ratingColor = useChunithmRatingColor(playerRating)

	if (isLoading) {
		return (
			<Container>
				<Header title="Profile" />
				<Body>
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
				<Body>
					<EmptyState
						icon={<UserCircleIcon className="h-5 w-5" />}
						title="No profile data available"
						description="Play CHUNITHM on a connected cabinet to initialize your player profile."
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
									colorName={ratingColor?.colorName ?? null}
								/>
							</StatRow>
							<StatRow label="First Play">
								<DateBadges dateString={profile.firstPlayDate} />
							</StatRow>
							<StatRow label="Last Played">
								<DateBadges dateString={profile.lastPlayDate} />
							</StatRow>
							<StatRow label="Dan">
								<Badge variant="secondary">{danToRoman(profile.classEmblemMedal) ?? "None"}</Badge>
							</StatRow>
							<StatRow label="Emblem">
								<Badge variant="secondary">{danToRoman(profile.classEmblemBase) ?? "None"}</Badge>
							</StatRow>
						</div>
					</CardContent>
				</Card>
			</Body>
		</Container>
	)
}

export default ChunithmProfile
