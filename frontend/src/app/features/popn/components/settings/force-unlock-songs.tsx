import { toast } from "sonner"

import { usePopnForceUnlockSongs, useUpdatePopnForceUnlockSongs } from "@/app/features/popn/hooks"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/shared/components/ui/card"
import { Label } from "@/app/shared/components/ui/label"
import { Switch } from "@/app/shared/components/ui/switch"

export default function ForceUnlockSongs() {
	const { data, isLoading } = usePopnForceUnlockSongs()
	const { mutate: updateForceUnlockSongs, isPending } = useUpdatePopnForceUnlockSongs()

	return (
		<Card>
			<CardHeader>
				<CardTitle>Manage Songs</CardTitle>
			</CardHeader>
			<CardContent>
				<div className="bg-surface-container-lowest flex items-center justify-between gap-4 rounded-[20px] px-4 py-3.5">
					<Label htmlFor="popn-force-unlock-all" className="text-on-surface cursor-pointer text-sm font-medium">
						Force unlock all songs
					</Label>
					<Switch
						id="popn-force-unlock-all"
						checked={data?.forceUnlockSongs ?? false}
						disabled={isLoading || isPending}
						onCheckedChange={enabled => {
							updateForceUnlockSongs(enabled, {
								onSuccess: () => toast.success(enabled ? "All songs unlocked" : "Song force unlock disabled"),
								onError: () => toast.error("Failed to update song force unlock")
							})
						}}
						aria-label="Force unlock all Pop'n Music songs"
					/>
				</div>
			</CardContent>
		</Card>
	)
}
