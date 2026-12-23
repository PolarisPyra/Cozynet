import Spinner from "@/app/shared/components/common/spinner"
import { cn } from "@/app/shared/utils"

interface PageLoaderProps {
	/** Cover the window with the page background, for loaders shown before the app shell exists. */
	fullScreen?: boolean
}

/**
 * Loading state for a whole page. Pinned to the window centre rather than its parent, so the spinner
 * stays put as a page load hands over from one loader to the next.
 */
export const PageLoader = ({ fullScreen = false }: PageLoaderProps) => (
	<div className={cn("pointer-events-none fixed inset-0 flex items-center justify-center", fullScreen && "bg-surface")}>
		<Spinner size={48} />
	</div>
)
