import { CircleNotchIcon, CloudIcon, DownloadSimpleIcon, UploadSimpleIcon } from "@phosphor-icons/react"

import { Button } from "@/app/shared/components/ui/button"
import { cn } from "@/app/shared/utils"

interface KamaiSyncButtonsProps {
	onExport: () => void
	isExporting: boolean
	importDialog: React.ReactNode
	className?: string
}

const circleButtonClass =
	"bg-surface-container-high text-on-surface-variant hover:bg-secondary-container hover:text-on-secondary-container size-10 shrink-0 rounded-full p-0"

export function KamaiSyncButtons({ onExport, isExporting, importDialog, className }: KamaiSyncButtonsProps) {
	const exportLabel = isExporting ? "Exporting scores" : "Export scores"

	return (
		<div className={cn("inline-flex items-center gap-2", className)}>
			<Button
				asChild
				variant="ghost"
				className="bg-surface-container-high text-on-surface hover:bg-secondary-container hover:text-on-secondary-container h-10 shrink-0 gap-2 rounded-full px-4"
			>
				<a href="https://kamai.tachi.ac" target="_blank" rel="noopener noreferrer" title="Open Kamaitachi">
					<CloudIcon className="size-4.5" />
					<span className="font-display text-xs font-semibold">Kamaitachi</span>
				</a>
			</Button>

			<Button
				onClick={onExport}
				variant="ghost"
				disabled={isExporting}
				aria-label={exportLabel}
				title={exportLabel}
				className={circleButtonClass}
			>
				{isExporting ? <CircleNotchIcon className="size-4.5 animate-spin" /> : <UploadSimpleIcon className="size-4.5" />}
			</Button>

			{importDialog}
		</div>
	)
}

/** Use inside `<DialogTrigger asChild>`, which passes the click handler and ref through props. */
export function KamaiImportTrigger(props: React.ComponentProps<typeof Button>) {
	return (
		<Button variant="ghost" aria-label="Import scores" title="Import scores" {...props} className={circleButtonClass}>
			<DownloadSimpleIcon className="size-4.5" />
		</Button>
	)
}
