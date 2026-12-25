import { useEffect } from "react"

import { ArrowsClockwiseIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

const UPDATE_EVENT = "plugin_web_update_notice"
const DISMISS_KEY_PREFIX = "web_update_check_dismiss_version_"
const UPDATE_TOAST_ID = "site-update-available"

interface UpdateNoticeDetail {
	version?: string
}

declare global {
	interface Window {
		pluginWebUpdateNotice_?: {
			checkUpdate?: () => void
			dismissUpdate?: () => void
			closeNotification?: () => void
		}
	}
}

let pendingVersion: string | null = null
let activeListener: ((version: string) => void) | null = null

const isDismissed = (version: string) => {
	if (!version) return false
	try {
		return window.localStorage.getItem(`${DISMISS_KEY_PREFIX}${version}`) === "true"
	} catch {
		return false
	}
}

const markDismissed = (version: string) => {
	window.pluginWebUpdateNotice_?.dismissUpdate?.()
	if (!version) return
	try {
		window.localStorage.setItem(`${DISMISS_KEY_PREFIX}${version}`, "true")
	} catch {
		// Ignore storage errors in private browsing
	}
}

if (typeof document !== "undefined") {
	document.body.addEventListener(UPDATE_EVENT, event => {
		const detail = (event as CustomEvent<UpdateNoticeDetail>).detail
		const version = detail?.version ?? ""
		if (isDismissed(version)) return

		if (activeListener) {
			activeListener(version)
		} else {
			pendingVersion = version
		}
	})
}

const showUpdateToast = (version: string) => {
	if (isDismissed(version)) return

	toast.info("Site Update Available", {
		id: UPDATE_TOAST_ID,
		description: "A new version is available. Please refresh to update.",
		duration: Infinity,
		icon: (
			<span className="bg-primary-container text-on-primary-container inline-flex size-9 shrink-0 items-center justify-center rounded-[12px]">
				<ArrowsClockwiseIcon weight="bold" className="size-[18px]" />
			</span>
		),
		cancel: {
			label: "Later",
			onClick: () => markDismissed(version)
		},
		action: {
			label: "Update Now",
			onClick: () => window.location.reload()
		}
	})
}

export function SiteUpdateToast() {
	useEffect(() => {
		activeListener = showUpdateToast

		if (pendingVersion !== null) {
			const version = pendingVersion
			pendingVersion = null
			showUpdateToast(version)
		}

		return () => {
			if (activeListener === showUpdateToast) {
				activeListener = null
			}
		}
	}, [])

	return null
}
