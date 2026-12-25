import { useState } from "react"

import { CheckIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { useMaimaiDxVersion, useMaimaiDxVersions, useUpdateMaimaiDxVersion } from "@/app/features/maimaidx/hooks"
import { Button } from "@/app/shared/components/ui/button"
import { cn } from "@/app/shared/utils"
import { MaimaiDxVersions } from "@/app/shared/utils/maimai"

export function MaimaiDxVersionManager() {
	const rawCurrentVersion = useMaimaiDxVersion()
	const currentVersion =
		rawCurrentVersion !== undefined && Number.isFinite(Number(rawCurrentVersion)) ? Number(rawCurrentVersion) : undefined
	const { data: availableVersions } = useMaimaiDxVersions()
	const { mutate: updateVersion, isPending } = useUpdateMaimaiDxVersion()
	const [selectedVersion, setSelectedVersion] = useState<number | null>(null)

	const activeVersion = selectedVersion ?? currentVersion

	const handleApply = () => {
		if (selectedVersion === null) return
		updateVersion(selectedVersion, {
			onSuccess: () => toast.success("maimai DX version updated successfully!"),
			onError: () => toast.error("Failed to update maimai DX version")
		})
	}

	return (
		<div className="bg-surface-container-low flex min-h-0 flex-1 flex-col gap-4 rounded-[28px] p-5">
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-2.5">
					<span className="text-on-surface-variant text-[11px] font-bold tracking-wider uppercase">Game Version</span>
					{currentVersion !== undefined && (
						<span className="bg-surface-container-high text-on-surface rounded-full px-2.5 py-0.5 text-xs font-semibold">
							{MaimaiDxVersions[currentVersion] ?? `Version ${currentVersion}`}
						</span>
					)}
				</div>
				<Button
					type="button"
					size="sm"
					onClick={handleApply}
					disabled={isPending || selectedVersion === null || selectedVersion === currentVersion}
					className="h-9 px-4"
				>
					{isPending ? "Saving..." : "Apply Version"}
				</Button>
			</div>

			<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
				{availableVersions?.map(rawVersion => {
					const version = Number(rawVersion)
					const label = MaimaiDxVersions[version] ?? `Version ${version}`
					const isSelected = activeVersion === version
					const isCurrent = currentVersion === version
					return (
						<button
							key={version}
							type="button"
							onClick={() => setSelectedVersion(version)}
							className={cn(
								"m3-spring-fast flex cursor-pointer items-center justify-between gap-3 rounded-[18px] px-4 py-3.5 text-left outline-none",
								isSelected
									? "bg-secondary-container text-on-secondary-container"
									: "bg-surface-container text-on-surface hover:bg-surface-container-high"
							)}
						>
							<div className="min-w-0">
								<div className="text-on-surface-variant font-mono text-[11px]">v{version}</div>
								<div className="font-display truncate text-sm font-semibold">{label}</div>
							</div>
							{isCurrent && (
								<span className="bg-primary text-on-primary flex size-6 shrink-0 items-center justify-center rounded-full">
									<CheckIcon weight="bold" className="size-4" />
								</span>
							)}
						</button>
					)
				})}
			</div>
		</div>
	)
}
