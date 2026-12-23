import { CaretUpDownIcon, EyeIcon, EyeSlashIcon, GearSixIcon, SignOutIcon, UserIcon } from "@phosphor-icons/react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { Avatar, AvatarFallback, AvatarImage } from "@/app/shared/components/ui/avatar"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from "@/app/shared/components/ui/dropdown-menu"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/app/shared/components/ui/sidebar"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { useUpdateAimeCardVisibility } from "@/app/shared/hooks/users"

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
	const { isMobile, setOpenMobile } = useSidebar()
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
							className="bg-surface-container-high/80 hover:bg-secondary-container/75 data-[state=open]:bg-secondary-container data-[state=open]:text-on-secondary-container h-13 cursor-pointer rounded-full px-2.5"
						>
							<Avatar className="size-9 rounded-full">
								<AvatarImage src={user.avatar} alt={user.username} />
								<AvatarFallback className="bg-primary-container text-on-primary-container font-display rounded-full text-xs font-bold">
									{user.username.substring(0, 2).toUpperCase()}
								</AvatarFallback>
							</Avatar>
							<div className="grid min-w-0 flex-1 text-left leading-tight">
								<span className="font-display text-on-surface truncate text-sm font-semibold">{user.username}</span>
								{showAimeCard && (
									<span className="text-on-surface-variant truncate font-mono text-[11px] tabular-nums">
										{user.aimeCardId}
									</span>
								)}
							</div>
							<CaretUpDownIcon weight="bold" className="text-on-surface-variant mr-1 ml-auto size-4! shrink-0" />
						</SidebarMenuButton>
					</DropdownMenuTrigger>
					<DropdownMenuContent
						className="w-[--radix-dropdown-menu-trigger-width] min-w-60"
						side={isMobile ? "top" : "right"}
						align="end"
						sideOffset={8}
					>
						<DropdownMenuLabel className="p-2.5 font-normal">
							<div className="flex items-center gap-3 text-left">
								<Avatar className="size-9 rounded-full">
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
								<UserIcon className="size-[18px]" />
								Profile
							</DropdownMenuItem>
							<DropdownMenuItem onClick={() => goTo("/account/general")}>
								<GearSixIcon className="size-[18px]" />
								Account Settings
							</DropdownMenuItem>
							{user.aimeCardId && (
								<DropdownMenuItem
									disabled={isUpdatingVisibility}
									onSelect={event => {
										event.preventDefault()
										toggleAimeCardVisibility()
									}}
								>
									{user.hideAimeCard ? <EyeIcon className="size-[18px]" /> : <EyeSlashIcon className="size-[18px]" />}
									{user.hideAimeCard ? "Show Aime Card" : "Hide Aime Card"}
								</DropdownMenuItem>
							)}
						</DropdownMenuGroup>

						<DropdownMenuSeparator />

						<DropdownMenuItem variant="destructive" onClick={logout}>
							<SignOutIcon className="size-[18px]" />
							Log out
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</SidebarMenuItem>
		</SidebarMenu>
	)
}
