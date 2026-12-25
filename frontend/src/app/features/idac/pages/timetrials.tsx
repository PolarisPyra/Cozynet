import { useMemo, useRef, useState } from "react"

import { CarProfileIcon, FlagCheckeredIcon, MedalIcon, RoadHorizonIcon, TimerIcon } from "@phosphor-icons/react"

import { IdacImage } from "@/app/features/idac/components/idac-image"
import { IdacSearchInput } from "@/app/features/idac/components/idac-search-input"
import {
	useIdacCourseLeaderboard,
	useIdacCourses,
	useIdacMyTimeTrials
} from "@/app/features/idac/hooks"
import Header from "@/app/shared/components/common/header"
import { PageLoader } from "@/app/shared/components/common/page-loader"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle
} from "@/app/shared/components/ui/dialog"
import { SlidingIndicator } from "@/app/shared/components/ui/sliding-indicator"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn, formatCourseLayout, formatIdacSplit, formatIdacTime } from "@/app/shared/utils"

type TimeTrialTab = "records" | "courses"

export default function IdacTimeTrialsPage() {
	const { data: myData, isLoading: myLoading } = useIdacMyTimeTrials()
	const { data: coursesData, isLoading: coursesLoading } = useIdacCourses()

	const [selectedTab, setSelectedTab] = useState<TimeTrialTab | null>(null)
	const [searchQuery, setSearchQuery] = useState("")
	const [selectedCourseId, setSelectedCourseId] = useState<number | null>(null)
	const tabContainerRef = useRef<HTMLDivElement>(null)

	const records = useMemo(() => myData?.records ?? [], [myData?.records])
	const courses = useMemo(() => coursesData?.courses ?? [], [coursesData?.courses])
	const tab: TimeTrialTab = selectedTab ?? (records.length > 0 ? "records" : "courses")

	const filteredRecords = useMemo(() => {
		const q = searchQuery.trim().toLowerCase()
		if (!q) return records
		return records.filter(
			r =>
				(r.courseName ?? "").toLowerCase().includes(q) ||
				(r.courseShortName ?? "").toLowerCase().includes(q) ||
				(r.direction ?? "").toLowerCase().includes(q) ||
				(r.carName ?? "").toLowerCase().includes(q) ||
				(r.makerName ?? "").toLowerCase().includes(q)
		)
	}, [records, searchQuery])

	const filteredCourses = useMemo(() => {
		const q = searchQuery.trim().toLowerCase()
		if (!q) return courses
		return courses.filter(
			c =>
				c.name.toLowerCase().includes(q) ||
				c.shortName.toLowerCase().includes(q) ||
				c.direction.toLowerCase().includes(q) ||
				c.layout.toLowerCase().includes(q)
		)
	}, [courses, searchQuery])

	const { data: leaderboard, isLoading: leaderboardLoading } = useIdacCourseLeaderboard(selectedCourseId)

	const isLoading = (tab === "records" && myLoading) || (tab === "courses" && coursesLoading)

	return (
		<Container>
			<Header
				title="Time Trials & Courses"
				description={`${courses.length} course layouts`}
				actions={
					<IdacSearchInput
						value={searchQuery}
						onChange={setSearchQuery}
						placeholder="Search courses, directions, or cars..."
					/>
				}
			/>

			<Body className="gap-4 overflow-y-auto pb-6">
				<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
					<div
						ref={tabContainerRef}
						className="bg-surface-container-low relative inline-flex w-fit items-center rounded-full p-1"
					>
						<SlidingIndicator containerRef={tabContainerRef} activeKey={tab} />
						<button
							type="button"
							data-active={tab === "records"}
							onClick={() => setSelectedTab("records")}
							className={cn(
								"relative z-10 cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition-colors",
								tab === "records" ? "text-on-primary" : "text-on-surface-variant hover:text-on-surface"
							)}
						>
							My Records ({records.length})
						</button>
						<button
							type="button"
							data-active={tab === "courses"}
							onClick={() => setSelectedTab("courses")}
							className={cn(
								"relative z-10 cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition-colors",
								tab === "courses" ? "text-on-primary" : "text-on-surface-variant hover:text-on-surface"
							)}
						>
							Courses & Leaderboards ({courses.length})
						</button>
					</div>

					<span className="text-on-surface-variant text-xs font-medium tabular-nums">
						{tab === "records"
							? `${filteredRecords.length} personal ${filteredRecords.length === 1 ? "record" : "records"}`
							: `${filteredCourses.length} ${filteredCourses.length === 1 ? "course" : "courses"}`}
					</span>
				</div>

				{isLoading ? (
					<PageLoader />
				) : tab === "records" ? (
					filteredRecords.length === 0 ? (
						<EmptyState
							icon={<TimerIcon weight="duotone" />}
							title={records.length === 0 ? "No Time Trial records yet" : "No matching records"}
							description={
								records.length === 0
									? "Complete a Time Trial run on a cabinet to record your best times and sector splits here."
									: "Try a different search query."
							}
							action={
								records.length === 0 ? (
									<Button onClick={() => setSelectedTab("courses")}>Browse Courses</Button>
								) : undefined
							}
						/>
					) : (
						<div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
							{filteredRecords.map(rec => (
								<div
									key={rec.id}
									className="bg-surface-container-low flex flex-col gap-3 rounded-[24px] p-4"
								>
									<div className="flex flex-col gap-3 sm:flex-row sm:items-center">
										<IdacImage
											folder="course"
											imagePath={rec.courseImagePath}
											alt={rec.courseName ?? `Course #${rec.course_id}`}
											className="bg-surface-container h-24 w-full shrink-0 rounded-[18px] sm:w-40"
											imgClassName="object-cover"
											fallback={<RoadHorizonIcon weight="duotone" className="size-8" />}
										/>

										<div className="flex min-w-0 flex-1 flex-col gap-1.5">
											<div className="flex items-start justify-between gap-2">
												<div className="min-w-0">
													<div className="font-display text-on-surface truncate text-base font-bold">
														{rec.courseName ?? `Course #${rec.course_id}`}
													</div>
													<div className="text-on-surface-variant flex flex-wrap items-center gap-1.5 text-xs">
														{rec.direction && <span>{rec.direction}</span>}
														{rec.distance && <span>· {rec.distance}</span>}
														{rec.layout && <span>· {formatCourseLayout(rec.layout)}</span>}
													</div>
												</div>

												{rec.evalImagePath ? (
													<IdacImage
														folder="eval"
														imagePath={rec.evalImagePath}
														alt={rec.evalName ?? "Eval"}
														className="h-8 w-16 shrink-0 bg-transparent"
													/>
												) : (
													rec.evalName && <Badge variant="secondary">{rec.evalName}</Badge>
												)}
											</div>

											<div className="flex flex-wrap items-baseline justify-between gap-2 pt-1">
												<span className="font-display text-primary text-2xl font-bold tracking-tight tabular-nums">
													{formatIdacTime(rec.goal_time)}
												</span>
												<Button
													size="sm"
													variant="ghost"
													onClick={() => setSelectedCourseId(rec.baseCourseId)}
												>
													Leaderboard
												</Button>
											</div>
										</div>
									</div>

									{/* Sector splits */}
									<div className="grid grid-cols-4 gap-2 text-center text-xs tabular-nums">
										{[rec.section_time_1, rec.section_time_2, rec.section_time_3, rec.section_time_4].map(
											(split, idx) => (
												<div key={idx} className="bg-surface-container rounded-xl px-2 py-1.5">
													<div className="text-on-surface-variant text-[10px] font-semibold uppercase">
														Sec {idx + 1}
													</div>
													<div className="text-on-surface font-mono font-semibold">
														{formatIdacSplit(split)}
													</div>
												</div>
											)
										)}
									</div>

									{/* Car + Course Skill footer */}
									<div className="bg-surface-container flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 text-xs">
										<div className="flex min-w-0 items-center gap-2">
											<IdacImage
												folder="car"
												imagePath={rec.carImagePath}
												alt={rec.carName ?? "Car"}
												className="bg-surface-container-low h-8 w-14 shrink-0 rounded-lg p-0.5"
												fallback={<CarProfileIcon weight="duotone" className="size-4" />}
											/>
											<span className="text-on-surface truncate font-semibold">
												{rec.carName ?? `Car #${rec.style_car_id & 65535}`}
											</span>
										</div>

										<div className="flex items-center gap-2">
											{rec.skillLevelName && (
												<Badge variant="outline" className="gap-1">
													<MedalIcon className="size-3" />
													{rec.skillLevelName}
												</Badge>
											)}
											{rec.runCounts !== null && rec.runCounts > 0 && (
												<span className="text-on-surface-variant tabular-nums">
													{rec.runCounts} runs
												</span>
											)}
										</div>
									</div>
								</div>
							))}
						</div>
					)
				) : filteredCourses.length === 0 ? (
					<EmptyState
						icon={<RoadHorizonIcon weight="duotone" />}
						title="No courses found"
						description={
							courses.length === 0
								? "No Initial D courses have been imported yet."
								: "Try a different search query."
						}
					/>
				) : (
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
						{filteredCourses.map(course => (
							<button
								key={course.courseId}
								type="button"
								onClick={() => setSelectedCourseId(course.courseId)}
								className="bg-surface-container-low hover:bg-surface-container group flex cursor-pointer flex-col gap-3 rounded-[24px] p-4 text-left transition-colors"
							>
								<div className="relative">
									<IdacImage
										folder="course"
										imagePath={course.imagePath}
										alt={course.name}
										className="bg-surface-container h-32 w-full rounded-[18px] transition-transform duration-200 group-hover:scale-[1.01]"
										imgClassName="object-cover"
										fallback={<RoadHorizonIcon weight="duotone" className="size-10" />}
									/>
									<div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
										{course.layout && (
											<Badge variant="secondary">{formatCourseLayout(course.layout)}</Badge>
										)}
									</div>
								</div>

								<div className="min-w-0">
									<div className="font-display text-on-surface truncate text-base font-bold">
										{course.name}
									</div>
									<div className="text-on-surface-variant mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
										<span>{course.direction}</span>
										{course.distance && <span>· {course.distance}</span>}
									</div>
								</div>

								<div className="bg-surface-container mt-auto flex flex-col gap-1.5 rounded-2xl p-3 text-xs">
									<div className="flex items-center justify-between gap-2">
										<span className="text-on-surface-variant">Server Record</span>
										<span className="text-on-surface font-mono font-bold tabular-nums">
											{formatIdacTime(course.bestGoalTime)}
										</span>
									</div>
									{course.bestUsername && (
										<div className="text-on-surface-variant truncate text-[11px]">
											{course.bestUsername}
											{course.bestCarName ? ` · ${course.bestCarName}` : ""}
										</div>
									)}
									{course.myBestGoalTime !== null && (
										<div className="border-outline-variant/25 mt-1 flex items-center justify-between gap-2 border-t pt-1.5">
											<span className="text-primary font-semibold">My Best</span>
											<span className="text-primary font-mono font-bold tabular-nums">
												{formatIdacTime(course.myBestGoalTime)}
											</span>
										</div>
									)}
									<div className="text-on-surface-variant/80 text-[11px] tabular-nums">
										{course.entryCount} {course.entryCount === 1 ? "entry" : "entries"}
									</div>
								</div>
							</button>
						))}
					</div>
				)}
			</Body>

			{/* Course Leaderboard Dialog */}
			<Dialog open={selectedCourseId !== null} onOpenChange={open => !open && setSelectedCourseId(null)}>
				<DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-3xl">
					<DialogHeader>
						<DialogTitle>{leaderboard?.course?.name ?? "Course Leaderboard"}</DialogTitle>
						<DialogDescription>
							{leaderboard?.course
								? `${leaderboard.course.direction} · ${leaderboard.course.distance} · ${formatCourseLayout(leaderboard.course.layout)}`
								: "Top 100 fastest runs"}
						</DialogDescription>
					</DialogHeader>

					{leaderboardLoading || !leaderboard ? (
						<div className="py-10">
							<PageLoader />
						</div>
					) : leaderboard.entries.length === 0 ? (
						<EmptyState
							icon={<FlagCheckeredIcon weight="duotone" />}
							title="No times posted yet"
							description="Be the first driver to post a Time Trial record on this course."
						/>
					) : (
						<div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
							{leaderboard.entries.map((entry, idx) => (
								<div
									key={`${entry.userId}-${entry.style_car_id}-${idx}`}
									className="bg-surface-container flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3"
								>
									<div className="flex min-w-0 items-center gap-3">
										<span className="bg-surface-container-high font-display text-on-surface flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums">
											{idx + 1}
										</span>
										<IdacImage
											folder="car"
											imagePath={entry.carImagePath}
											alt={entry.carName ?? "Car"}
											className="bg-surface-container-low h-10 w-16 shrink-0 rounded-xl p-1"
											fallback={<CarProfileIcon weight="duotone" className="size-5" />}
										/>
										<div className="min-w-0">
											<div className="text-on-surface truncate text-sm font-bold">
												{entry.username || `Driver #${entry.userId}`}
											</div>
											<div className="text-on-surface-variant truncate text-xs">
												{entry.carName ?? `Car #${entry.style_car_id & 65535}`}
											</div>
										</div>
									</div>

									<div className="flex items-center gap-3">
										{entry.evalImagePath && (
											<IdacImage
												folder="eval"
												imagePath={entry.evalImagePath}
												alt={entry.evalName ?? "Eval"}
												className="h-7 w-14 shrink-0 bg-transparent"
											/>
										)}
										<div className="text-right">
											<div className="font-display text-primary text-lg font-bold tabular-nums">
												{formatIdacTime(entry.goal_time)}
											</div>
											<div className="text-on-surface-variant font-mono text-[10px] tabular-nums">
												{[
													entry.section_time_1,
													entry.section_time_2,
													entry.section_time_3,
													entry.section_time_4
												]
													.filter(Boolean)
													.map(s => formatIdacSplit(s))
													.join(" / ")}
											</div>
										</div>
									</div>
								</div>
							))}
						</div>
					)}
				</DialogContent>
			</Dialog>
		</Container>
	)
}
