import * as React from "react"

import { cn } from "@/app/shared/utils"

type ImageLoadingStatus = "idle" | "loading" | "loaded" | "error"

interface AvatarContextValue {
	status: ImageLoadingStatus
	setStatus: (status: ImageLoadingStatus) => void
}

const AvatarContext = React.createContext<AvatarContextValue | null>(null)

export function Avatar({ className, children, ...props }: React.ComponentProps<"span">) {
	const [status, setStatus] = React.useState<ImageLoadingStatus>("idle")

	return (
		<AvatarContext.Provider value={{ status, setStatus }}>
			<span
				data-slot="avatar"
				className={cn("relative flex size-8 shrink-0 overflow-hidden rounded-full", className)}
				{...props}
			>
				{children}
			</span>
		</AvatarContext.Provider>
	)
}

export function AvatarImage({ className, src, onLoad, onError, alt = "", ...props }: React.ComponentProps<"img">) {
	const ctx = React.useContext(AvatarContext)
	const setStatus = ctx?.setStatus

	React.useEffect(() => {
		if (!src) {
			setStatus?.("error")
		} else {
			setStatus?.("loading")
		}
	}, [src, setStatus])

	if (!src || ctx?.status === "error") {
		return null
	}

	return (
		<img
			data-slot="avatar-image"
			src={src}
			alt={alt}
			onLoad={event => {
				setStatus?.("loaded")
				onLoad?.(event)
			}}
			onError={event => {
				setStatus?.("error")
				onError?.(event)
			}}
			className={cn("aspect-square size-full object-cover", ctx?.status !== "loaded" && "hidden", className)}
			{...props}
		/>
	)
}

export function AvatarFallback({ className, ...props }: React.ComponentProps<"span">) {
	const ctx = React.useContext(AvatarContext)
	if (ctx?.status === "loaded") {
		return null
	}

	return (
		<span
			data-slot="avatar-fallback"
			className={cn(
				"bg-surface-container-highest text-on-surface-variant flex size-full items-center justify-center rounded-full text-xs font-semibold",
				className
			)}
			{...props}
		/>
	)
}
