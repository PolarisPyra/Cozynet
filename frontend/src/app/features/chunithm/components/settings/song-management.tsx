import { LockSimpleIcon, LockSimpleOpenIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useLockSongs, useUnlockAllSongs } from "@/app/features/chunithm/hooks"
import { Button } from "@/app/shared/components/ui/button"

const SongManagement = () => {
	const { mutate: unlockSongs, isPending: isUnlockingSongs } = useUnlockAllSongs()
	const { mutate: lockSongs, isPending: isLockingSongs } = useLockSongs()

	return (
		<div className="bg-surface-container-low/70 dark:bg-surface-container-high/55 flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3 py-2.5">
			<span className="text-on-surface text-xs font-semibold">Songs</span>
			<div className="grid w-[204px] shrink-0 grid-cols-2 gap-1.5">
				<Button
					size="sm"
					onClick={() => {
						unlockSongs(undefined, {
							onSuccess: () => toast.success("Songs unlocked successfully!"),
							onError: () => toast.error("Failed to unlock songs")
						})
					}}
					disabled={isUnlockingSongs}
					className="h-8 w-full px-2.5 text-xs"
				>
					<LockSimpleOpenIcon className="size-4" />
					{isUnlockingSongs ? "Unlocking..." : "Unlock All"}
				</Button>
				<Button
					size="sm"
					variant="tonal"
					onClick={() => {
						lockSongs(undefined, {
							onSuccess: () => toast.success("Songs locked successfully!"),
							onError: () => toast.error("Failed to lock songs")
						})
					}}
					disabled={isLockingSongs}
					className="h-8 w-full px-2.5 text-xs"
				>
					<LockSimpleIcon className="size-4" />
					{isLockingSongs ? "Locking..." : "Lock"}
				</Button>
			</div>
		</div>
	)
}

export default SongManagement
