import { CheckIcon, MonitorIcon, MoonIcon, SunIcon } from "@phosphor-icons/react"

import { ACCENTS, THEMES, useTheme } from "@/app/shared/components/theme-provider"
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

const MODES = [
	{ value: "light", label: "Light", icon: SunIcon },
	{ value: "dark", label: "Dark", icon: MoonIcon },
	{ value: "system", label: "System", icon: MonitorIcon }
] as const

const LABEL_CLASS = "text-on-surface-variant px-2.5 py-1 text-xs font-semibold"

export function ModeToggle() {
	const { mode, setMode, theme, setTheme, accent, setAccent } = useTheme()

	// The default theme's own colour is violet, so it doesn't need a separate circle
	const ownColor = THEMES.find(item => item.id === theme)?.container
	const accents =
		theme === "default" ? ACCENTS : [{ id: null, label: "Theme color", swatch: ownColor }, ...ACCENTS]
	const activeAccent = accent ?? (theme === "default" ? "violet" : null)
	const activeMode = theme === "oled" ? "dark" : mode

	// Keep the menu open so choices can be compared
	const pick = (apply: () => void) => (event: Event) => {
		event.preventDefault()
		apply()
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="tonal" size="icon" className="size-10 shrink-0" aria-label="Appearance">
					<SunIcon className="size-5 scale-100 rotate-0 transition-transform duration-300 dark:scale-0 dark:-rotate-90" />
					<MoonIcon className="absolute size-5 scale-0 rotate-90 transition-transform duration-300 dark:scale-100 dark:rotate-0" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-64 p-2">
				<DropdownMenuLabel className={LABEL_CLASS}>Theme</DropdownMenuLabel>
				<div className="flex flex-col gap-1">
					{THEMES.map(item => {
						const selected = theme === item.id
						return (
							<DropdownMenuItem
								key={item.id}
								role="menuitemradio"
								aria-checked={selected}
								onSelect={pick(() => setTheme(item.id))}
								className={cn(
									"group/menu-item flex items-center justify-between gap-2 rounded-full px-3 py-2",
									selected && "bg-secondary-container text-on-secondary-container font-semibold"
								)}
							>
								<span className="flex items-center gap-2.5">
									<span
										aria-hidden="true"
										className="ring-outline-variant size-[18px] rounded-full ring-1"
										style={{ background: `linear-gradient(135deg, ${item.swatch} 50%, ${item.container} 50%)` }}
									/>
									{item.label}
								</span>
								<MenuRadioIndicator
									selected={selected}
									className={
										selected
											? "bg-on-secondary-container/15 ring-on-secondary-container [&>span]:bg-on-secondary-container"
											: undefined
									}
								/>
							</DropdownMenuItem>
						)
					})}
				</div>
				<DropdownMenuSeparator className="my-2" />
				<DropdownMenuLabel className={LABEL_CLASS}>Accent</DropdownMenuLabel>
				<div className="flex items-center justify-between px-2.5 py-1.5">
					{accents.map(item => {
						const selected = activeAccent === item.id
						return (
							<DropdownMenuItem
								key={item.label}
								role="menuitemradio"
								aria-checked={selected}
								aria-label={item.label}
								title={item.label}
								onSelect={pick(() => setAccent(item.id))}
								className="ring-offset-surface-container-high focus:ring-on-surface-variant flex size-7 cursor-pointer items-center justify-center rounded-full p-0 ring-offset-2 focus:ring-2"
								style={{ backgroundColor: item.swatch }}
							>
								{selected && (
									<CheckIcon className={cn("size-3.5", item.id === null ? "text-black/80" : "text-white")} />
								)}
							</DropdownMenuItem>
						)
					})}
				</div>
				<DropdownMenuSeparator className="my-2" />
				<DropdownMenuLabel className={LABEL_CLASS}>Brightness</DropdownMenuLabel>
				<div className="grid grid-cols-3 gap-1">
					{MODES.map(({ value, label, icon: Icon }) => {
						const selected = activeMode === value
						return (
							<DropdownMenuItem
								key={value}
								role="menuitemradio"
								aria-checked={selected}
								disabled={theme === "oled"}
								onSelect={pick(() => setMode(value))}
								className={cn(
									"flex flex-col items-center gap-1 rounded-2xl px-2 py-2 text-xs",
									selected && "bg-secondary-container text-on-secondary-container font-semibold"
								)}
							>
								<Icon className="size-[18px]" />
								{label}
							</DropdownMenuItem>
						)
					})}
				</div>
			</DropdownMenuContent>
		</DropdownMenu>
	)
}
