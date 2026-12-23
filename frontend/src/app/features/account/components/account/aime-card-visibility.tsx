import { toast } from "sonner"

import { Switch } from "@/app/shared/components/ui/switch"
import { useUpdateAimeCardVisibility } from "@/app/shared/hooks/users"

export function AimeCardVisibility({ hideAimeCard }: { hideAimeCard: boolean }) {
	const { mutate, isPending } = useUpdateAimeCardVisibility()

	const handleCheckedChange = (checked: boolean) => {
		mutate(
			{ hideAimeCard: checked },
			{
				onSuccess: () => {
					toast.success(checked ? "Aime card hidden" : "Aime card visible")
				},
				onError: (err: Error) => {
					toast.error(err.message || "Failed to update Aime card visibility")
				}
			}
		)
	}

	return (
		<label
			htmlFor="account-hide-aime-card"
			className="bg-surface-container hover:bg-surface-container-high flex cursor-pointer items-center justify-between gap-4 rounded-[16px] px-4 py-3.5 transition-colors select-none"
		>
			<span className="font-display text-on-surface text-sm font-semibold">Hide Aime Card</span>
			<Switch
				id="account-hide-aime-card"
				checked={hideAimeCard}
				disabled={isPending}
				onCheckedChange={handleCheckedChange}
			/>
		</label>
	)
}
