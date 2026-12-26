interface RankBadgeProps {
	rank: number
}

export function RankBadge({ rank }: RankBadgeProps) {
	const getRankClasses = () => {
		if (rank === 1) return "bg-tone-warning text-on-tone-warning"
		if (rank === 2) return "bg-secondary-container text-on-secondary-container"
		if (rank === 3) return "bg-tone-info text-on-tone-info"
		return "bg-surface-container-highest text-on-surface-variant"
	}

	return (
		<div
			className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-sm font-bold tabular-nums ${getRankClasses()}`}
		>
			{rank}
		</div>
	)
}
