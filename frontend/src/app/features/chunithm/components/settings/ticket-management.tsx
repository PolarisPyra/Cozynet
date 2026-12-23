import { ProhibitIcon, TicketIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useLimitedTickets, useUnlimitedTickets } from "@/app/features/chunithm/hooks"
import { Button } from "@/app/shared/components/ui/button"

const TicketManagement = () => {
	const { mutate: enableUnlimited, isPending: isEnablingUnlimited } = useUnlimitedTickets()
	const { mutate: disableUnlimited, isPending: isDisablingUnlimited } = useLimitedTickets()

	return (
		<div className="bg-surface-container-low/70 dark:bg-surface-container-high/55 flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3 py-2.5">
			<span className="text-on-surface text-xs font-semibold">Tickets</span>
			<div className="grid w-[204px] shrink-0 grid-cols-2 gap-1.5">
				<Button
					size="sm"
					onClick={() => {
						enableUnlimited(undefined, {
							onSuccess: () => toast.success("Tickets enabled successfully!"),
							onError: () => toast.error("Failed to enable tickets")
						})
					}}
					disabled={isEnablingUnlimited}
					className="h-8 w-full px-2.5 text-xs"
				>
					<TicketIcon className="size-4" />
					{isEnablingUnlimited ? "Enabling..." : "Unlimited"}
				</Button>
				<Button
					size="sm"
					variant="tonal"
					onClick={() => {
						disableUnlimited(undefined, {
							onSuccess: () => toast.success("Tickets disabled successfully!"),
							onError: () => toast.error("Failed to disable tickets")
						})
					}}
					disabled={isDisablingUnlimited}
					className="h-8 w-full px-2.5 text-xs"
				>
					<ProhibitIcon className="size-4" />
					{isDisablingUnlimited ? "Disabling..." : "Limited"}
				</Button>
			</div>
		</div>
	)
}

export default TicketManagement
