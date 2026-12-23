import { CheckIcon, MonitorIcon, MoonIcon, PaletteIcon, SunIcon } from "@phosphor-icons/react"

import { M3_SCHEMES, useAccentColorContext } from "@/app/shared/components/accent-color-provider"
import { useTheme } from "@/app/shared/components/theme-provider"
import { Button } from "@/app/shared/components/ui/button"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from "@/app/shared/components/ui/dropdown-menu"
import { MenuRadioIndicator } from "@/app/shared/components/ui/selection-radio"
import { cn } from "@/app/shared/utils"

const THEME_OPTIONS = [
	{ value: "light", label: "Light", icon: SunIcon },
	{ value: "dark", label: "Dark", icon: MoonIcon },
	{ value: "system", label: "System", icon: MonitorIcon }
] as const

export function ModeToggle() {
	const { theme, setTheme } = useTheme()
	const { scheme, setScheme } = useAccentColorContext()
	const activeSchemeLabel = M3_SCHEMES.find(item => item.id === scheme)?.label ?? "Violet"

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="tonal"
					size="icon"
					className="size-10 shrink-0"
					aria-label="Appearance and dynamic color"
				>
					<SunIcon className="size-5 scale-100 rotate-0 transition-transform duration-300 dark:scale-0 dark:-rotate-90" />
					<MoonIcon className="absolute size-5 scale-0 rotate-90 transition-transform duration-300 dark:scale-100 dark:rotate-0" />
					<span className="sr-only">Toggle theme and dynamic color</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-60 p-2">
				<DropdownMenuLabel className="text-on-surface-variant flex items-center justify-between gap-2 px-2.5 py-1 text-xs font-semibold">
					<span className="flex items-center gap-1.5">
						<PaletteIcon className="size-4" />
						Theme
					</span>
					<span className="text-on-surface/80 font-medium">{activeSchemeLabel}</span>
				</DropdownMenuLabel>
				<div className="grid grid-cols-4 justify-items-center gap-2 px-2 py-1.5">
					{M3_SCHEMES.map(item => {
						const active = scheme === item.id
						return (
							<button
								key={item.id}
								type="button"
								title={item.label}
								aria-label={`${item.label} color theme`}
								aria-pressed={active}
								onClick={() => setScheme(item.id)}
								className={cn(
									"m3-spring-fast relative flex size-8 cursor-pointer items-center justify-center rounded-full active:scale-90",
									active ? "scale-110 shadow-md" : "opacity-85 hover:scale-105 hover:opacity-100"
								)}
								style={{
									background: `linear-gradient(135deg, ${item.swatch} 50%, ${item.container} 50%)`
								}}
							>
								{active && (
									<CheckIcon
										weight="bold"
										className="size-3.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
									/>
								)}
							</button>
						)
					})}
				</div>
				<DropdownMenuSeparator className="my-1" />
				<DropdownMenuLabel className="text-on-surface-variant px-2.5 py-1 text-xs font-semibold">
					Brightness
				</DropdownMenuLabel>
				<div className="flex flex-col gap-1">
					{THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
						const isSelected = theme === value
						return (
							<DropdownMenuItem
								key={value}
								onClick={() => setTheme(value)}
								className={cn(
									"group/menu-item flex items-center justify-between gap-2 rounded-full px-3 py-2",
									isSelected && "bg-secondary-container text-on-secondary-container font-semibold"
								)}
							>
								<span className="flex items-center gap-2.5">
									<Icon className="size-[18px]" />
									{label}
								</span>
								<MenuRadioIndicator
									selected={isSelected}
									className={
										isSelected
											? "bg-on-secondary-container/15 ring-on-secondary-container [&>span]:bg-on-secondary-container"
											: undefined
									}
								/>
							</DropdownMenuItem>
						)
					})}
				</div>
			</DropdownMenuContent>
		</DropdownMenu>
	)
}
