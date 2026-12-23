import { ReactNode, useEffect, useMemo, useState } from "react"

import { CheckIcon, LockSimpleIcon, LockSimpleOpenIcon, MagnifyingGlassIcon } from "@phosphor-icons/react"

import { Pagination } from "@/app/shared/components/common/pagination"
import { Button } from "@/app/shared/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/app/shared/components/ui/dialog"
import { Input } from "@/app/shared/components/ui/input"
import { STANDARD_PAGE_SIZE } from "@/app/shared/constants/pagination"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { cn } from "@/app/shared/utils"

interface Item {
	id: number
	name: string
	imageUrl: string
	locked: boolean
}

interface ItemSelectionDialogProps {
	title: string
	isOpen: boolean
	onClose: () => void
	items: Item[]
	currentItemId?: number
	onSelect: (id: number) => void
	onUnlock?: (id: number) => void
	imageClassName?: string
	headerControls?: ReactNode
}

export function ItemSelectionDialog({
	title,
	isOpen,
	onClose,
	items,
	currentItemId,
	onSelect,
	onUnlock,
	imageClassName = "h-20 w-20",
	headerControls
}: ItemSelectionDialogProps) {
	const [selectedId, setSelectedId] = useState<number | null>(currentItemId ?? null)
	const [searchQuery, setSearchQuery] = useState("")
	const itemsPerPage = STANDARD_PAGE_SIZE

	const filteredItems = useMemo(() => {
		if (!searchQuery.trim()) return items
		return items.filter(item => item.name.toLowerCase().includes(searchQuery.toLowerCase()))
	}, [items, searchQuery])

	const { page, setPage, totalPages, paged: paginatedItems } = usePagination(filteredItems, itemsPerPage, [
		searchQuery,
		isOpen
	])

	useEffect(() => {
		if (isOpen) {
			setSearchQuery("")
			setSelectedId(currentItemId ?? null)
			if (currentItemId) {
				const itemIndex = items.findIndex(item => item.id === currentItemId)
				if (itemIndex >= 0) {
					setPage(Math.floor(itemIndex / itemsPerPage) + 1)
				}
			}
		}
	}, [isOpen, currentItemId, items, itemsPerPage, setPage])

	const handleSelect = (id: number) => {
		setSelectedId(id)
	}

	const handleConfirm = () => {
		if (selectedId !== null) {
			onSelect(selectedId)
		}
	}

	const handleUnlock = (id: number, e: React.MouseEvent) => {
		e.stopPropagation()
		onUnlock?.(id)
	}

	return (
		<Dialog open={isOpen} onOpenChange={onClose}>
			<DialogContent className="flex max-h-[88vh] max-w-[calc(100%-2rem)] flex-col gap-4 overflow-hidden p-6 sm:max-w-4xl sm:p-7">
				<DialogHeader>
					<DialogTitle className="pr-8">{title}</DialogTitle>
				</DialogHeader>

				<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
					<div className="relative w-full sm:max-w-xs">
						<MagnifyingGlassIcon className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2" />
						<Input
							type="text"
							placeholder="Filter items..."
							value={searchQuery}
							onChange={e => setSearchQuery(e.target.value)}
							className="bg-surface-container-lowest h-10 rounded-full border-0 pl-10 text-sm"
						/>
					</div>

					{headerControls && (
						<div className="flex w-full items-center gap-2 overflow-x-auto pb-1 sm:w-auto sm:pb-0">
							{headerControls}
						</div>
					)}
				</div>

				<div className="min-h-0 flex-1 overflow-y-auto pr-1">
					{paginatedItems.length === 0 ? (
						<div className="bg-surface-container-low text-on-surface-variant rounded-[24px] py-12 text-center text-sm">
							No matching items found.
						</div>
					) : (
						<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
							{paginatedItems.map(item => {
								const isSelected = selectedId === item.id
								return (
									<div
										key={item.id}
										role="button"
										tabIndex={item.locked && !onUnlock ? -1 : 0}
										onKeyDown={e => {
											if ((e.key === "Enter" || e.key === " ") && !item.locked) {
												e.preventDefault()
												handleSelect(item.id)
											}
										}}
										className={cn(
											"m3-spring-fast relative flex min-h-[164px] flex-col rounded-[22px] p-3.5 text-center focus-visible:outline-none",
											isSelected
												? "bg-secondary-container text-on-secondary-container"
												: "bg-surface-container-low hover:bg-surface-container",
											item.locked && !onUnlock ? "cursor-not-allowed opacity-60" : "cursor-pointer"
										)}
										onClick={() => !item.locked && handleSelect(item.id)}
									>
										{isSelected && (
											<span className="bg-primary text-on-primary absolute top-2.5 right-2.5 flex size-5 items-center justify-center rounded-full">
												<CheckIcon weight="bold" className="size-3.5" />
											</span>
										)}
										<p className="mb-2 line-clamp-2 min-h-8 pr-5 text-left text-xs font-semibold leading-snug">
											{item.name}
										</p>
										<div className="bg-surface-container-lowest/75 relative flex h-20 w-full items-center justify-center overflow-hidden rounded-[14px] p-1.5">
											<img
												src={item.imageUrl}
												alt={item.name}
												className={cn("max-h-full max-w-full object-contain", imageClassName)}
												loading="lazy"
												decoding="async"
											/>
											{item.locked && !onUnlock && (
												<div className="bg-surface-container-high text-on-surface-variant absolute top-1.5 right-1.5 rounded-full p-1">
													<LockSimpleIcon className="size-3.5" />
												</div>
											)}
										</div>
										{item.locked && onUnlock && (
											<div className="mt-2.5">
												<Button
													type="button"
													size="sm"
													variant="tonal"
													onClick={e => handleUnlock(item.id, e)}
													className="h-8 w-full text-xs"
													title="Click to unlock item"
												>
													<LockSimpleOpenIcon className="size-3.5" />
													Unlock
												</Button>
											</div>
										)}
									</div>
								)
							})}
						</div>
					)}
				</div>

				<div className="flex flex-col gap-3 pt-2">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
					<DialogFooter>
						<Button type="button" variant="tonal" onClick={onClose}>
							Cancel
						</Button>
						<Button type="button" onClick={handleConfirm} disabled={selectedId === null}>
							Apply Selection
						</Button>
					</DialogFooter>
				</div>
			</DialogContent>
		</Dialog>
	)
}
