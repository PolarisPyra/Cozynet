import { HandshakeIcon, SkullIcon, UserMinusIcon, UserPlusIcon } from "@phosphor-icons/react"

import { Avatar, AvatarFallback, AvatarImage } from "@/app/shared/components/ui/avatar"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"

interface RivalUser {
	id: number
	username: string
	isMutual: boolean
}

interface RivalInfoCardProps {
	user: RivalUser
	isRival: boolean
	onAddRival: (id: number) => void
	onRemoveRival: (id: number) => void
	rivalCount: number
}

export function RivalInfoCard({ user, isRival, onAddRival, onRemoveRival, rivalCount }: RivalInfoCardProps) {
	const handleAction = () => {
		if (isRival) {
			onRemoveRival(user.id)
		} else {
			onAddRival(user.id)
		}
	}

	return (
		<div className="bg-surface-container-low flex flex-col justify-between gap-4 rounded-[24px] p-5">
			<div className="flex items-start gap-3.5">
				<Avatar className="size-11 shrink-0 rounded-full">
					<AvatarImage src="" alt={user.username} />
					<AvatarFallback className="bg-primary-container text-on-primary-container font-display rounded-full text-sm font-bold">
						{user.username.charAt(0).toUpperCase()}
					</AvatarFallback>
				</Avatar>

				<div className="min-w-0 flex-1">
					<h3 className="font-display text-on-surface truncate text-base leading-tight font-bold">{user.username}</h3>
					<div className="mt-2 flex min-h-6 flex-wrap items-center gap-1.5">
						{user.isMutual && (
							<Badge variant="tertiary" className="gap-1">
								<HandshakeIcon className="size-3.5" />
								<span>Mutual</span>
							</Badge>
						)}
						{isRival && (
							<Badge variant="secondary" className="gap-1">
								<SkullIcon className="size-3.5" />
								<span>Rival</span>
							</Badge>
						)}
					</div>
				</div>
			</div>
			<div className="flex justify-end">
				<Button
					size="sm"
					variant={isRival ? "tonal" : "default"}
					onClick={handleAction}
					className={isRival ? "bg-error-container text-on-error-container hover:bg-error-container/85" : undefined}
					disabled={!isRival && rivalCount >= 3}
				>
					{isRival ? (
						<>
							<UserMinusIcon className="size-4" />
							<span>Remove</span>
						</>
					) : (
						<>
							<UserPlusIcon className="size-4" />
							<span>Add Rival</span>
						</>
					)}
				</Button>
			</div>
		</div>
	)
}
