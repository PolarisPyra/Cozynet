import { useEffect } from "react"

import { ArrowsClockwiseIcon, SparkleIcon, XIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { Button } from "@/components/primitives/button"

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

	toast.custom(
		toastId => {
			const handleDismiss = () => {
				markDismissed(version)
				toast.dismiss(toastId)
			}

			return (
				<div
					role="status"
					aria-live="polite"
					className="bg-surface-container-high text-on-surface w-[356px] max-w-[calc(100vw-2rem)] rounded-[24px] p-4 shadow-[0_14px_34px_-10px_rgba(0,0,0,0.22),0_4px_12px_-4px_rgba(0,0,0,0.08)] dark:shadow-[0_22px_48px_-12px_rgba(0,0,0,0.78),0_6px_16px_-6px_rgba(0,0,0,0.48)]"
				>
					<div className="flex items-start gap-3">
						<span className="bg-primary-container text-on-primary-container inline-flex size-10 shrink-0 items-center justify-center rounded-full">
							<SparkleIcon weight="fill" className="size-[18px] shrink-0" />
						</span>

						<div className="min-w-0 flex-1 pt-0.5">
							<p className="font-display text-on-surface text-sm leading-tight font-semibold">
								Site update available
							</p>
							<p className="text-on-surface-variant mt-1 text-xs leading-snug">
								A new version is ready. Refresh to apply it.
							</p>
						</div>

						<button
							type="button"
							onClick={handleDismiss}
							aria-label="Dismiss update notice"
							className="m3-effects-fast text-on-surface-variant hover:bg-on-surface/8 hover:text-on-surface -mt-1 -mr-1 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors"
						>
							<XIcon weight="bold" className="size-3.5 shrink-0" />
						</button>
					</div>

					<div className="mt-3.5 flex items-center justify-end gap-2">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={handleDismiss}
							className="h-8 px-3.5 text-xs leading-none"
						>
							Later
						</Button>
						<Button
							type="button"
							size="sm"
							onClick={() => window.location.reload()}
							className="h-8 gap-1.5 px-4 text-xs leading-none"
						>
							<ArrowsClockwiseIcon weight="bold" className="size-3.5 shrink-0" />
							<span className="leading-none">Update now</span>
						</Button>
					</div>
				</div>
			)
		},
		{
			id: UPDATE_TOAST_ID,
			duration: Infinity
		}
	)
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
