import { useMemo, useRef, useState } from "react"

import { CarProfileIcon, CheckCircleIcon, PaletteIcon, WrenchIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { IdacImage } from "@/app/features/idac/components/idac-image"
import { IdacSearchInput } from "@/app/features/idac/components/idac-search-input"
import {
	useIdacCarCatalog,
	useIdacCarDetails,
	useIdacGarage,
	useSelectIdacCar
} from "@/app/features/idac/hooks"
import Header from "@/app/shared/components/common/header"
import { PageLoader } from "@/app/shared/components/common/page-loader"
import { Pagination } from "@/app/shared/components/common/pagination"
import { Badge } from "@/components/primitives/badge"
import { Button } from "@/components/primitives/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle
} from "@/components/composed/dialog"
import { SlidingIndicator } from "@/components/primitives/sliding-indicator"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"
import { cn, getCarTuningStyle, getStyleCarBaseId, parseCsvIds } from "@/app/shared/utils"

type GarageTab = "garage" | "catalog"

const PAGE_SIZE = 24

export default function IdacGaragePage() {
	const { data: garageData, isLoading: garageLoading } = useIdacGarage()
	const { data: catalogData, isLoading: catalogLoading } = useIdacCarCatalog()
	const selectCar = useSelectIdacCar()

	const [selectedTab, setSelectedTab] = useState<GarageTab | null>(null)
	const [searchQuery, setSearchQuery] = useState("")
	const [selectedMaker, setSelectedMaker] = useState<string>("all")
	const [page, setPage] = useState(1)
	const [detailCarId, setDetailCarId] = useState<number | null>(null)
	const [detailOwnedStyleId, setDetailOwnedStyleId] = useState<number | null>(null)

	const tabContainerRef = useRef<HTMLDivElement>(null)

	const ownedCars = useMemo(() => garageData?.cars ?? [], [garageData?.cars])
	const catalogCars = useMemo(() => catalogData?.cars ?? [], [catalogData?.cars])
	const tab: GarageTab = selectedTab ?? (ownedCars.length > 0 ? "garage" : "catalog")
	const ownedCarIds = useMemo(
		() => new Set(ownedCars.map(c => getStyleCarBaseId(c.style_car_id) || c.car_id || 0)),
		[ownedCars]
	)

	const makers = useMemo(() => {
		const map = new Map<string, number>()
		const source = tab === "garage" ? ownedCars : catalogCars
		for (const car of source) {
			const maker = car.makerName || "Other"
			map.set(maker, (map.get(maker) ?? 0) + 1)
		}
		return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]))
	}, [tab, ownedCars, catalogCars])

	const filteredOwned = useMemo(() => {
		const q = searchQuery.trim().toLowerCase()
		return ownedCars.filter(car => {
			if (selectedMaker !== "all" && (car.makerName || "Other") !== selectedMaker) return false
			if (!q) return true
			return (
				(car.carName ?? "").toLowerCase().includes(q) ||
				(car.shortName ?? "").toLowerCase().includes(q) ||
				(car.makerName ?? "").toLowerCase().includes(q) ||
				(car.colorName ?? "").toLowerCase().includes(q)
			)
		})
	}, [ownedCars, searchQuery, selectedMaker])

	const filteredCatalog = useMemo(() => {
		const q = searchQuery.trim().toLowerCase()
		return catalogCars.filter(car => {
			if (selectedMaker !== "all" && (car.makerName || "Other") !== selectedMaker) return false
			if (!q) return true
			return (
				car.name.toLowerCase().includes(q) ||
				car.shortName.toLowerCase().includes(q) ||
				(car.makerName ?? "").toLowerCase().includes(q)
			)
		})
	}, [catalogCars, searchQuery, selectedMaker])

	const totalItems = tab === "garage" ? filteredOwned.length : filteredCatalog.length
	const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE))
	const safePage = Math.min(page, totalPages)

	const pageOwned = useMemo(
		() => filteredOwned.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
		[filteredOwned, safePage]
	)
	const pageCatalog = useMemo(
		() => filteredCatalog.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
		[filteredCatalog, safePage]
	)

	const { data: carDetails, isLoading: detailsLoading } = useIdacCarDetails(detailCarId)
	const selectedOwnedCar = useMemo(
		() => ownedCars.find(c => c.style_car_id === detailOwnedStyleId) ?? null,
		[ownedCars, detailOwnedStyleId]
	)
	const ownedColorSet = useMemo(() => parseCsvIds(selectedOwnedCar?.color_stock_list), [selectedOwnedCar])
	const ownedPartsSet = useMemo(() => parseCsvIds(selectedOwnedCar?.parts_stock_list), [selectedOwnedCar])

	const handleSelectActiveCar = async (styleCarId: number) => {
		try {
			await selectCar.mutateAsync(styleCarId)
			toast.success("Active car updated")
		} catch {
			toast.error("Failed to select active car")
		}
	}

	const isLoading = (tab === "garage" && garageLoading) || (tab === "catalog" && catalogLoading)

	return (
		<Container>
			<Header
				title="Garage & Cars"
				description={`${catalogCars.length} models imported`}
				actions={
					<IdacSearchInput
						value={searchQuery}
						onChange={value => {
							setSearchQuery(value)
							setPage(1)
						}}
						placeholder="Search cars or makers..."
					/>
				}
			/>

			<Body className="gap-4 overflow-y-auto pb-6">
				{/* Tabs + Maker Filters */}
				<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
					<div
						ref={tabContainerRef}
						className="bg-surface-container-low relative inline-flex w-fit items-center rounded-full p-1"
					>
						<SlidingIndicator containerRef={tabContainerRef} activeKey={tab} />
						<button
							type="button"
							data-active={tab === "garage"}
							onClick={() => {
								setSelectedTab("garage")
								setSelectedMaker("all")
								setPage(1)
							}}
							className={cn(
								"relative z-10 cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition-colors",
								tab === "garage" ? "text-on-primary" : "text-on-surface-variant hover:text-on-surface"
							)}
						>
							My Garage ({ownedCars.length})
						</button>
						<button
							type="button"
							data-active={tab === "catalog"}
							onClick={() => {
								setSelectedTab("catalog")
								setSelectedMaker("all")
								setPage(1)
							}}
							className={cn(
								"relative z-10 cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition-colors",
								tab === "catalog" ? "text-on-primary" : "text-on-surface-variant hover:text-on-surface"
							)}
						>
							All Cars ({catalogCars.length})
						</button>
					</div>

					<span className="text-on-surface-variant text-xs font-medium tabular-nums">
						Showing {totalItems} {totalItems === 1 ? "car" : "cars"}
					</span>
				</div>

				{makers.length > 1 && (
					<div className="flex flex-wrap items-center gap-1.5">
						<button
							type="button"
							onClick={() => {
								setSelectedMaker("all")
								setPage(1)
							}}
							className={cn(
								"cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
								selectedMaker === "all"
									? "bg-secondary-container text-on-secondary-container"
									: "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"
							)}
						>
							All Makers
						</button>
						{makers.map(([maker, count]) => (
							<button
								key={maker}
								type="button"
								onClick={() => {
									setSelectedMaker(maker)
									setPage(1)
								}}
								className={cn(
									"cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
									selectedMaker === maker
										? "bg-secondary-container text-on-secondary-container"
										: "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"
								)}
							>
								{maker} <span className="opacity-70">({count})</span>
							</button>
						))}
					</div>
				)}

				{isLoading ? (
					<PageLoader />
				) : tab === "garage" ? (
					pageOwned.length === 0 ? (
						<EmptyState
							icon={<CarProfileIcon weight="duotone" />}
							title={ownedCars.length === 0 ? "Your garage is empty" : "No matching cars"}
							description={
								ownedCars.length === 0
									? "Purchase your first car on an Initial D THE ARCADE cabinet, or browse all imported cars and dress-up parts."
									: "Try clearing your search or maker filter."
							}
							action={
								ownedCars.length === 0 ? (
									<Button
										onClick={() => {
											setSelectedTab("catalog")
											setPage(1)
										}}
									>
										Browse All Cars
									</Button>
								) : undefined
							}
						/>
					) : (
						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
							{pageOwned.map(car => {
								const baseCarId = getStyleCarBaseId(car.style_car_id) || car.car_id || 0
								const styleIndex = getCarTuningStyle(car.style_car_id)
								const isActive = garageData?.activeStyleCarId === car.style_car_id

								return (
									<div
										key={car.id}
										className={cn(
											"bg-surface-container-low flex flex-col gap-3 rounded-[24px] p-4 transition-colors",
											isActive && "ring-primary/60 ring-2"
										)}
									>
										<button
											type="button"
											onClick={() => {
												setDetailCarId(baseCarId)
												setDetailOwnedStyleId(car.style_car_id)
											}}
											className="group flex flex-col gap-3 text-left"
										>
											<div className="relative">
												<IdacImage
													folder="car"
													imagePath={car.imagePath}
													alt={car.carName ?? `Car #${baseCarId}`}
													className="bg-surface-container h-36 w-full rounded-[18px] p-2.5 transition-transform duration-200 group-hover:scale-[1.01]"
													fallback={<CarProfileIcon weight="duotone" className="size-10" />}
												/>
												<div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
													{isActive && (
														<Badge className="gap-1">
															<CheckCircleIcon weight="fill" className="size-3.5" />
															Active
														</Badge>
													)}
													<Badge variant="secondary" className="tabular-nums">
														Spec {car.tune_level}
													</Badge>
												</div>
											</div>

											<div className="min-w-0">
												<div className="text-on-surface-variant flex items-center justify-between gap-2 text-xs font-semibold">
													<span className="truncate">{car.makerName ?? "Manufacturer"}</span>
													{styleIndex > 0 && <span>Style {styleIndex}</span>}
												</div>
												<div className="font-display text-on-surface mt-0.5 truncate text-base font-bold">
													{car.carName ?? `Car #${baseCarId}`}
												</div>
												{car.colorName && (
													<div className="text-on-surface-variant truncate text-xs">{car.colorName}</div>
												)}
											</div>

											<div className="text-on-surface-variant grid grid-cols-3 gap-2 text-center text-[11px] tabular-nums">
												<div className="bg-surface-container rounded-xl py-1.5">
													<div className="text-on-surface font-bold">
														{car.car_mileage.toLocaleString()}
													</div>
													<div>km</div>
												</div>
												<div className="bg-surface-container rounded-xl py-1.5">
													<div className="text-on-surface font-bold">{car.use_count}</div>
													<div>runs</div>
												</div>
												<div className="bg-surface-container rounded-xl py-1.5">
													<div className="text-on-surface font-bold">{car.online_vs_win}</div>
													<div>VS wins</div>
												</div>
											</div>
										</button>

										<div className="mt-auto flex items-center gap-2 pt-1">
											<Button
												size="sm"
												variant={isActive ? "secondary" : "default"}
												disabled={isActive || !car.style_car_id || selectCar.isPending}
												onClick={() => car.style_car_id && handleSelectActiveCar(car.style_car_id)}
												className="flex-1"
											>
												{isActive ? "Equipped" : "Set Active"}
											</Button>
											<Button
												size="sm"
												variant="tonal"
												onClick={() => {
													setDetailCarId(baseCarId)
													setDetailOwnedStyleId(car.style_car_id)
												}}
											>
												Parts & Colors
											</Button>
										</div>
									</div>
								)
							})}
						</div>
					)
				) : pageCatalog.length === 0 ? (
					<EmptyState
						icon={<CarProfileIcon weight="duotone" />}
						title="No cars found"
						description={
							catalogCars.length === 0
								? "No Initial D car catalog data has been imported yet."
								: "Try a different search term or maker filter."
						}
					/>
				) : (
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
						{pageCatalog.map(car => {
							const isOwned = ownedCarIds.has(car.carId)
							return (
								<button
									key={car.carId}
									type="button"
									onClick={() => {
										setDetailCarId(car.carId)
										setDetailOwnedStyleId(null)
									}}
									className="bg-surface-container-low hover:bg-surface-container group flex cursor-pointer flex-col gap-3 rounded-[24px] p-4 text-left transition-colors"
								>
									<div className="relative">
										<IdacImage
											folder="car"
											imagePath={car.imagePath}
											alt={car.name}
											className="bg-surface-container h-36 w-full rounded-[18px] p-2.5 transition-transform duration-200 group-hover:scale-[1.01]"
											fallback={<CarProfileIcon weight="duotone" className="size-10" />}
										/>
										{isOwned && (
											<Badge className="absolute top-2.5 right-2.5">Owned</Badge>
										)}
									</div>

									<div className="min-w-0">
										<div className="text-on-surface-variant text-xs font-semibold">
											{car.makerName ?? `Maker #${car.makerId}`}
										</div>
										<div className="font-display text-on-surface mt-0.5 truncate text-base font-bold">
											{car.name}
										</div>
										{car.shortName && car.shortName !== car.name && (
											<div className="text-on-surface-variant truncate text-xs">{car.shortName}</div>
										)}
									</div>

									<div className="mt-auto flex flex-wrap items-center gap-2 pt-1 text-xs">
										<Badge variant="secondary" className="gap-1 tabular-nums">
											<PaletteIcon className="size-3.5" />
											{car.colorCount} colors
										</Badge>
										<Badge variant="outline" className="gap-1 tabular-nums">
											<WrenchIcon className="size-3.5" />
											{car.partCount} parts
										</Badge>
									</div>
								</button>
							)
						})}
					</div>
				)}

				<div className="shrink-0">
					<Pagination page={safePage} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>

			{/* Car Details Dialog (Paint Colors & Dress-Up Parts) */}
			<Dialog
				open={detailCarId !== null}
				onOpenChange={open => {
					if (!open) {
						setDetailCarId(null)
						setDetailOwnedStyleId(null)
					}
				}}
			>
				<DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-3xl">
					<DialogHeader>
						<DialogTitle>{carDetails?.car?.name ?? "Car Details"}</DialogTitle>
						<DialogDescription>
							{carDetails?.car?.makerName ?? "Manufacturer"}
							{carDetails ? ` · ${carDetails.colors.length} paint colors · ${carDetails.parts.length} dress-up parts` : ""}
						</DialogDescription>
					</DialogHeader>

					{detailsLoading || !carDetails ? (
						<div className="py-10">
							<PageLoader />
						</div>
					) : (
						<div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-1">
							<IdacImage
								folder="car"
								imagePath={carDetails.car?.imagePath}
								alt={carDetails.car?.name ?? "Car"}
								className="bg-surface-container h-44 w-full shrink-0 rounded-[20px] p-3"
								fallback={<CarProfileIcon weight="duotone" className="size-12" />}
							/>

							{/* Paint Colors */}
							<div className="flex flex-col gap-2.5">
								<div className="flex items-center gap-2">
									<PaletteIcon weight="duotone" className="text-primary size-4" />
									<h4 className="font-display text-on-surface text-sm font-bold">
										Paint Colors ({carDetails.colors.length})
									</h4>
								</div>
								{carDetails.colors.length === 0 ? (
									<p className="text-on-surface-variant text-xs">No colors recorded for this model.</p>
								) : (
									<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
										{carDetails.colors.map(col => {
											const isUnlocked = ownedColorSet.has(col.colorNumber)
											const isEquipped = selectedOwnedCar?.color === col.colorNumber
											return (
												<div
													key={col.colorNumber}
													className={cn(
														"bg-surface-container flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs",
														isEquipped && "ring-primary ring-1"
													)}
												>
													<div className="min-w-0">
														<div className="text-on-surface truncate font-semibold">{col.name}</div>
														<div className="text-on-surface-variant font-mono text-[11px]">
															#{col.colorNumber} · {col.category}
														</div>
													</div>
													<div className="flex shrink-0 items-center gap-1">
														{isEquipped && <Badge>Equipped</Badge>}
														{!isEquipped && isUnlocked && <Badge variant="secondary">Owned</Badge>}
													</div>
												</div>
											)
										})}
									</div>
								)}
							</div>

							{/* Dress-Up Parts */}
							<div className="flex flex-col gap-2.5">
								<div className="flex items-center gap-2">
									<WrenchIcon weight="duotone" className="text-primary size-4" />
									<h4 className="font-display text-on-surface text-sm font-bold">
										Dress-Up Parts & Sets ({carDetails.parts.length})
									</h4>
								</div>
								{carDetails.parts.length === 0 ? (
									<p className="text-on-surface-variant text-xs">No dress-up parts recorded for this model.</p>
								) : (
									<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
										{carDetails.parts.map(part => {
											const isUnlocked = ownedPartsSet.has(part.partId)
											return (
												<div
													key={part.partId}
													className="bg-surface-container flex items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs"
												>
													<div className="flex min-w-0 items-center gap-2.5">
														{part.makerImagePath && (
															<IdacImage
																folder="parts_maker"
																imagePath={part.makerImagePath}
																alt={part.makerName ?? "Maker"}
																className="bg-surface-container-low size-8 shrink-0 rounded-lg p-1"
															/>
														)}
														<div className="min-w-0">
															<div className="text-on-surface truncate font-semibold">{part.name}</div>
															<div className="text-on-surface-variant truncate text-[11px]">
																{part.isSet ? "Aero Set" : part.categoryName ?? "Part"}
																{part.makerName ? ` · ${part.makerName}` : ""}
															</div>
														</div>
													</div>
													<div className="flex shrink-0 items-center gap-1">
														{part.isSet && <Badge variant="outline">Set</Badge>}
														{isUnlocked && <Badge variant="secondary">Owned</Badge>}
													</div>
												</div>
											)
										})}
									</div>
								)}
							</div>
						</div>
					)}
				</DialogContent>
			</Dialog>
		</Container>
	)
}
