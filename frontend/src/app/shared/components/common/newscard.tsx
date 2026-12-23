interface NewsCardProps {
	title: string
	date: string
	time: string
}

const NewsCard = ({ title, date, time }: NewsCardProps) => {
	return (
		<div className="bg-surface-container-low rounded-[24px] p-5 sm:p-6">
			<div className="flex items-start gap-4">
				<div className="flex-1">
					<h2 className="font-display text-on-surface text-lg font-semibold">{title}</h2>
					<div className="text-on-surface-variant mt-2.5 flex flex-col text-sm tabular-nums">
						<span>
							{date}&nbsp;{time}
						</span>
					</div>
				</div>
			</div>
		</div>
	)
}

export default NewsCard
