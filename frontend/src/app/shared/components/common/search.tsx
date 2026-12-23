import * as React from "react"

import { type DialogProps } from "@radix-ui/react-dialog"
import { ArrowElbowDownLeftIcon, ArrowRightIcon, MagnifyingGlassIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList
} from "@/app/shared/components/ui/command"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger
} from "@/app/shared/components/ui/dialog"
import { cn } from "@/app/shared/utils"

export type SearchItem = {
	id: string | number
	title: string
}

export type SearchProps = Omit<DialogProps, "open" | "onOpenChange"> & {
	items?: SearchItem[]
	onSelect?: (value: string, item?: SearchItem) => void
	placeholder?: string
	emptyMessage?: string
	groupLabel?: string
	recentStorageKey?: string
}

const EMPTY_SEARCH_ITEMS: SearchItem[] = []

export const Search = ({
	items = EMPTY_SEARCH_ITEMS,
	onSelect,
	placeholder = "Search...",
	emptyMessage = "No results found.",
	groupLabel = "Results",
	recentStorageKey,
	...props
}: SearchProps) => {
	const [open, setOpen] = React.useState(false)
	const [search, setSearch] = React.useState("")
	const [debouncedSearch, setDebouncedSearch] = React.useState("")
	const storageKey = React.useMemo(
		() => recentStorageKey || `search-recent:${groupLabel.toLowerCase().replace(/\s+/g, "-")}`,
		[groupLabel, recentStorageKey]
	)

	const [recentItems, setRecentItems] = React.useState<SearchItem[]>(() => {
		try {
			const raw = localStorage.getItem(storageKey)
			if (!raw) return []
			const parsed = JSON.parse(raw) as SearchItem[]
			return Array.isArray(parsed) ? parsed.slice(0, 5) : []
		} catch {
			return []
		}
	})

	React.useEffect(() => {
		const id = window.setTimeout(() => setDebouncedSearch(search), 150)
		return () => window.clearTimeout(id)
	}, [search])

	const uniqueItems = React.useMemo(() => {
		if (!open) return EMPTY_SEARCH_ITEMS
		const seen = new Set<string>()
		return items.filter(item => {
			const title = item.title || ""
			if (seen.has(title)) return false
			seen.add(title)
			return true
		})
	}, [items, open])

	const filteredItems = React.useMemo(() => {
		if (!open) return EMPTY_SEARCH_ITEMS
		if (!debouncedSearch) return uniqueItems
		const searchLower = debouncedSearch.toLowerCase()
		return uniqueItems.filter(item => (item.title || "").toLowerCase().includes(searchLower))
	}, [uniqueItems, debouncedSearch, open])

	const displayedItems = filteredItems.slice(0, 12)
	const remainingCount = filteredItems.length - displayedItems.length

	const handleSelect = React.useCallback(
		(item: SearchItem) => {
			setOpen(false)
			setSearch("")
			setRecentItems(prev => {
				const next = [item, ...prev.filter(it => `${it.id}` !== `${item.id}`)].slice(0, 5)
				try {
					localStorage.setItem(storageKey, JSON.stringify(next))
				} catch {
					// Ignore storage errors
				}
				return next
			})
			onSelect?.(item.title, item)
		},
		[onSelect, storageKey]
	)

	React.useEffect(() => {
		if (!open) setSearch("")
	}, [open])

	React.useEffect(() => {
		const down = (e: KeyboardEvent) => {
			if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || e.key === "/") {
				if (
					(e.target instanceof HTMLElement && e.target.isContentEditable) ||
					e.target instanceof HTMLInputElement ||
					e.target instanceof HTMLTextAreaElement ||
					e.target instanceof HTMLSelectElement
				) {
					return
				}
				e.preventDefault()
				setOpen(prev => !prev)
			}
		}
		document.addEventListener("keydown", down)
		return () => document.removeEventListener("keydown", down)
	}, [])

	return (
		<Dialog open={open} onOpenChange={setOpen} {...props}>
			<DialogTrigger asChild>
				<Button
					variant="ghost"
					className="bg-surface-container-high text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface relative h-10 w-full justify-start gap-2.5 rounded-full pr-16 pl-4 text-sm font-normal"
				>
					<MagnifyingGlassIcon className="size-[18px] shrink-0" />
					<span className="truncate">{placeholder}</span>
					<span className="pointer-events-none absolute right-2.5 hidden items-center gap-1 sm:flex">
						<CommandMenuKbd>Ctrl</CommandMenuKbd>
						<CommandMenuKbd>K</CommandMenuKbd>
					</span>
				</Button>
			</DialogTrigger>
			<DialogContent showCloseButton={false} className="gap-0 overflow-hidden p-0 sm:max-w-lg">
				<DialogHeader className="sr-only">
					<DialogTitle>{placeholder}</DialogTitle>
					<DialogDescription>{placeholder}</DialogDescription>
				</DialogHeader>
				<Command className="rounded-none bg-transparent" shouldFilter={false}>
					<CommandInput
						placeholder={placeholder}
						value={search}
						onValueChange={setSearch}
						onKeyDown={e => {
							if (e.key === "Escape") {
								if (search.trim().length > 0) {
									e.preventDefault()
									e.stopPropagation()
									setSearch("")
								} else {
									setOpen(false)
								}
							}
						}}
					/>
					<CommandList className="max-h-80 min-h-56 p-2">
						{filteredItems.length === 0 && (
							<CommandEmpty className="text-on-surface-variant py-10 text-center text-sm">{emptyMessage}</CommandEmpty>
						)}
						{!debouncedSearch && recentItems.length > 0 && (
							<CommandGroup heading="Recent">
								{recentItems.map(item => (
									<CommandMenuItem key={`recent-${item.id}`} value={item.title || ""} onSelect={() => handleSelect(item)}>
										<ArrowRightIcon className="text-on-surface-variant size-4" />
										<span className="truncate">{item.title}</span>
									</CommandMenuItem>
								))}
							</CommandGroup>
						)}
						{displayedItems.length > 0 && (
							<CommandGroup heading={groupLabel}>
								{displayedItems.map(item => (
									<CommandMenuItem key={item.id} value={item.title || ""} onSelect={() => handleSelect(item)}>
										<ArrowRightIcon className="text-on-surface-variant size-4" />
										<span className="truncate">
											<HighlightedText text={item.title} query={debouncedSearch} />
										</span>
									</CommandMenuItem>
								))}
							</CommandGroup>
						)}
						{remainingCount > 0 && (
							<div className="text-on-surface-variant px-3 py-2 text-xs tabular-nums">
								+{remainingCount} more results
							</div>
						)}
					</CommandList>
				</Command>
				<div className="bg-surface-container text-on-surface-variant mt-2 flex h-12 items-center justify-between rounded-full px-3 text-xs font-medium">
					<div className="flex items-center gap-2">
						<CommandMenuKbd className="text-on-surface h-7 min-w-9 px-2.5">
							<ArrowElbowDownLeftIcon weight="bold" className="size-4" />
						</CommandMenuKbd>
						<span>Select</span>
					</div>
					<div className="flex items-center gap-2">
						<span>Close</span>
						<CommandMenuKbd className="text-on-surface h-7 min-w-10 px-3 text-xs">Esc</CommandMenuKbd>
					</div>
				</div>
			</DialogContent>
		</Dialog>
	)
}

const HighlightedText = ({ text, query }: { text: string; query: string }) => {
	if (!query.trim()) return <>{text}</>
	const lower = text.toLowerCase()
	const q = query.toLowerCase()
	const index = lower.indexOf(q)
	if (index < 0) return <>{text}</>

	const before = text.slice(0, index)
	const match = text.slice(index, index + query.length)
	const after = text.slice(index + query.length)

	return (
		<>
			{before}
			<mark className="bg-primary-container text-on-primary-container rounded-[4px] px-0.5 font-medium">{match}</mark>
			{after}
		</>
	)
}

const CommandMenuItem = ({ children, className, ...props }: React.ComponentProps<typeof CommandItem>) => {
	return (
		<CommandItem
			className={cn(
				"data-[selected=true]:bg-secondary-container data-[selected=true]:text-on-secondary-container m3-effects-fast h-10 cursor-pointer rounded-full px-3 text-sm font-medium",
				className
			)}
			{...props}
		>
			{children}
		</CommandItem>
	)
}

const CommandMenuKbd = ({ className, ...props }: React.ComponentProps<"kbd">) => {
	return (
		<kbd
			className={cn(
				"bg-surface-container-lowest text-on-surface-variant pointer-events-none inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-semibold select-none",
				className
			)}
			{...props}
		/>
	)
}
