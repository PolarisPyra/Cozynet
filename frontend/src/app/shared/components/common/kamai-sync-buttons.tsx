import { CircleNotchIcon, CloudIcon, DownloadSimpleIcon, UploadSimpleIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import { cn } from "@/app/shared/utils"

interface KamaiSyncButtonsProps {
	onExport: () => void
	isExporting: boolean
	importDialog: React.ReactNode
	className?: string
}

export function KamaiSyncButtons({ onExport, isExporting, importDialog, className }: KamaiSyncButtonsProps) {
	return (
		<div
			className={cn(
				"bg-surface-container-high inline-flex h-10 items-center gap-1 rounded-full p-1",
				className
			)}
		>
			<div className="bg-surface-container-lowest text-on-surface flex h-8 items-center gap-1.5 rounded-full px-3 select-none">
				<CloudIcon className="size-4 text-pink-500" />
				<span className="font-display text-xs font-semibold">Kamaitachi</span>
			</div>

			<Button
				onClick={onExport}
				variant="ghost"
				size="sm"
				disabled={isExporting}
				className="text-on-surface-variant hover:bg-secondary-container hover:text-on-secondary-container h-8 gap-1.5 rounded-full px-3 text-xs font-semibold"
			>
				{isExporting ? <CircleNotchIcon className="size-4 animate-spin" /> : <UploadSimpleIcon className="size-4" />}
				{isExporting ? "Exporting..." : "Export"}
			</Button>

			<div className="contents [&_button]:text-on-surface-variant [&_button]:hover:bg-secondary-container [&_button]:hover:text-on-secondary-container [&_button]:h-8 [&_button]:gap-1.5 [&_button]:rounded-full [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-3 [&_button]:text-xs [&_button]:font-semibold [&_button]:shadow-none">
				{importDialog}
			</div>
		</div>
	)
}

export function KamaiImportTrigger({ children }: { children: React.ReactNode }) {
	return (
		<span className="inline-flex items-center gap-1.5">
			<DownloadSimpleIcon className="size-4" />
			{children}
		</span>
	)
}
