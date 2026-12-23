import { type ReactNode } from "react"

import { SidebarTrigger } from "@/app/shared/components/ui/sidebar"

import { Search, type SearchProps } from "./search"
import { ModeToggle } from "./theme-switcher"

type HeaderProps = {
	title: ReactNode
	description?: string
	searchProps?: SearchProps
	actions?: ReactNode
}

const Header = ({ title, description, searchProps, actions }: HeaderProps) => {
	return (
		<header className="bg-surface/90 md:bg-surface-container-lowest/90 sticky top-0 z-40 shrink-0 backdrop-blur-md lg:bg-surface-container-lowest lg:backdrop-blur-none">
			<div className="flex min-h-16 w-full flex-col justify-center gap-3 px-4 py-3 sm:h-16 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6 sm:py-0 md:px-3">
				<div className="flex min-w-0 items-center justify-between gap-2 sm:justify-start">
					<div className="flex min-w-0 items-center gap-3.5">
						<SidebarTrigger variant="tonal" className="size-10 shrink-0" />
						<div className="flex min-w-0 flex-col">
							<h1 className="font-display text-on-surface truncate text-lg font-bold sm:text-xl">
								{title}
							</h1>
							{description && (
								<p className="text-on-surface-variant hidden truncate text-xs sm:block">{description}</p>
							)}
						</div>
					</div>
					<div className="flex items-center gap-2 sm:hidden">
						<ModeToggle />
					</div>
				</div>

				<div className="flex w-full flex-col items-stretch gap-2.5 sm:w-auto sm:flex-row sm:items-center sm:gap-2.5">
					{actions && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
					{searchProps && (
						<div className="w-full sm:w-64 lg:w-72 2xl:w-80">
							<Search {...searchProps} />
						</div>
					)}
					<div className="hidden items-center gap-2 sm:flex">
						<ModeToggle />
					</div>
				</div>
			</div>
		</header>
	)
}

export default Header
