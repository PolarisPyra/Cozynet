import { CaretUpDownIcon, EyeIcon, EyeSlashIcon, GearSixIcon, SignOutIcon, UserIcon } from "@/components/icons"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/primitives/avatar"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from "@/components/composed/dropdown-menu"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/composed/sidebar"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { useUpdateAimeCardVisibility } from "@/app/shared/hooks/users"
import { cn } from "@/app/shared/utils"

export function NavUser({
	user
}: {
	user: {
		username: string
		aimeCardId: string
		hideAimeCard: boolean
		avatar: string
	}
}) {
	const { isMobile, setOpenMobile, contentScrolled } = useSidebar()
	const { logout } = useAuth()
	const { mutate: updateAimeCardVisibility, isPending: isUpdatingVisibility } = useUpdateAimeCardVisibility()
	const navigate = useNavigate()

	const showAimeCard = Boolean(user.aimeCardId) && !user.hideAimeCard

	const goTo = (path: string) => {
		if (isMobile) setOpenMobile(false)
		navigate(path)
	}

	const toggleAimeCardVisibility = () => {
		const nextHidden = !user.hideAimeCard
		updateAimeCardVisibility(
			{ hideAimeCard: nextHidden },
			{
				onError: (err: Error) => toast.error(err.message || "Failed to update Aime card visibility")
			}
		)
	}

	return (
		<SidebarMenu>
			<SidebarMenuItem>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<SidebarMenuButton
							size="lg"
							motion="emphasized"
							className={cn(
								"group/user bg-surface-container-high text-on-surface data-[state=open]:bg-secondary-container data-[state=open]:text-on-secondary-container data-[state=open]:hover:text-on-secondary-container rounded-[16px]",
								contentScrolled ? "shadow-m3-2 h-11 gap-2.5 px-2" : "shadow-m3-1 h-14 gap-3 px-2.5"
							)}
						>
							<Avatar
								className={cn(
									"shrink-0 rounded-full transition-[width,height] duration-[280ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
									contentScrolled ? "size-7" : "size-9"
								)}
							>
								<AvatarImage src={user.avatar} alt={user.username} />
								<AvatarFallback
									className={cn(
										"bg-primary-container text-on-primary-container font-display rounded-full font-bold transition-[font-size] duration-[280ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
										contentScrolled ? "text-[11px]" : "text-xs"
									)}
								>
									{user.username.substring(0, 2).toUpperCase()}
								</AvatarFallback>
							</Avatar>
							<div className="grid min-w-0 flex-1 text-left">
								<span
									className={cn(
										"font-display text-on-surface group-data-[state=open]/user:text-on-secondary-container truncate leading-snug font-semibold transition-[font-size] duration-[280ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
										contentScrolled ? "text-[13px]" : "text-sm"
									)}
								>
									{user.username}
								</span>
								{showAimeCard && (
									<div
										aria-hidden={contentScrolled}
										className={cn(
											"grid transition-[grid-template-rows,opacity] duration-[280ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
											contentScrolled ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"
										)}
									>
										<span className="text-on-surface-variant group-data-[state=open]/user:text-on-secondary-container/80 min-h-0 overflow-hidden truncate font-mono text-[11px] leading-snug tabular-nums">
											{user.aimeCardId}
										</span>
									</div>
								)}
							</div>
							<CaretUpDownIcon
								weight="bold"
								className="text-on-surface-variant group-data-[state=open]/user:text-on-secondary-container mr-0.5 ml-auto size-4! shrink-0"
							/>
						</SidebarMenuButton>
					</DropdownMenuTrigger>
					<DropdownMenuContent
						className="w-[var(--trigger-width)] min-w-60"
						side={isMobile ? "top" : "right"}
						align="end"
						sideOffset={10}
					>
						<DropdownMenuLabel className="p-2.5 font-normal">
							<div className="flex items-center gap-3 text-left">
								<Avatar className="size-9 shrink-0 rounded-full">
									<AvatarImage src={user.avatar} alt={user.username} />
									<AvatarFallback className="bg-primary-container text-on-primary-container font-display rounded-full text-xs font-bold">
										{user.username.substring(0, 2).toUpperCase()}
									</AvatarFallback>
								</Avatar>
								<div className="grid min-w-0 flex-1 leading-tight">
									<span className="font-display text-on-surface truncate text-sm font-bold">{user.username}</span>
									{showAimeCard && (
										<span className="text-on-surface-variant truncate font-mono text-xs tabular-nums">
											{user.aimeCardId}
										</span>
									)}
								</div>
							</div>
						</DropdownMenuLabel>

						<DropdownMenuSeparator />

						<DropdownMenuGroup>
							<DropdownMenuItem onClick={() => goTo("/profile")}>
								<UserIcon weight="regular" className="size-[18px] shrink-0" />
								<span className="leading-none">Profile</span>
							</DropdownMenuItem>
							<DropdownMenuItem onClick={() => goTo("/account/general")}>
								<GearSixIcon weight="regular" className="size-[18px] shrink-0" />
								<span className="leading-none">Account Settings</span>
							</DropdownMenuItem>
							{user.aimeCardId && (
								<DropdownMenuItem
									disabled={isUpdatingVisibility}
									onSelect={event => {
										event.preventDefault()
										toggleAimeCardVisibility()
									}}
								>
									{user.hideAimeCard ? (
										<EyeIcon weight="regular" className="size-[18px] shrink-0" />
									) : (
										<EyeSlashIcon weight="regular" className="size-[18px] shrink-0" />
									)}
									<span className="leading-none">{user.hideAimeCard ? "Show Aime Card" : "Hide Aime Card"}</span>
								</DropdownMenuItem>
							)}
						</DropdownMenuGroup>

						<DropdownMenuSeparator />

						<DropdownMenuItem variant="destructive" onClick={logout}>
							<SignOutIcon weight="regular" className="size-[18px] shrink-0" />
							<span className="leading-none">Log out</span>
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</SidebarMenuItem>
		</SidebarMenu>
	)
}
