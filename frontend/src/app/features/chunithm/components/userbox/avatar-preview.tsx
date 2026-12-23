import { useEffect, useMemo, useRef, useState } from "react"

import { useAvatarPending } from "@/app/features/chunithm/components/userbox/avatar-pending-context"
import { AvatarSlot, useCurrentAvatar, useSearchAvatarItems } from "@/app/features/chunithm/hooks/userbox/avatar"
import { M3SoftBurstShape } from "@/app/shared/components/ui/m3-shapes"
import { CDN } from "@/app/shared/utils/constants"

const staticPath = `${CDN}/chunithm/avatarStatic`
const nonStaticPath = `${CDN}/chunithm/avatar`

const maybeImg = (path?: string) => (path && path.trim() && !path.endsWith("/") ? <img src={path} alt="" /> : null)

export function AvatarPreview() {
	const stageRef = useRef<HTMLDivElement>(null)
	const [avatarScale, setAvatarScale] = useState(0.82)
	const { data: currentAvatar } = useCurrentAvatar()
	const { pendingSelections } = useAvatarPending()
	const { data: allItemsData } = useSearchAvatarItems({ category: null, locked: null })
	const allItems = useMemo(() => allItemsData?.items ?? [], [allItemsData])

	useEffect(() => {
		const el = stageRef.current
		if (!el) return

		const updateScale = (width: number, height: number) => {
			if (width <= 0 || height <= 0) return
			const fitScale = Math.min((width - 20) / 292, (height - 16) / 364)
			const clamped = Math.max(0.42, Math.min(1.75, Math.round(fitScale * 100) / 100))
			setAvatarScale(prev => (prev === clamped ? prev : clamped))
		}

		const rect = el.getBoundingClientRect()
		updateScale(rect.width, rect.height)

		const observer = new ResizeObserver(entries => {
			const entry = entries[0]
			if (!entry) return
			updateScale(entry.contentRect.width, entry.contentRect.height)
		})

		observer.observe(el)
		return () => observer.disconnect()
	}, [])

	const optimisticAvatar = useMemo(() => {
		if (!currentAvatar) return null

		const optimistic = { ...currentAvatar }

		Object.entries(pendingSelections).forEach(([slot, id]) => {
			const item = allItems.find(entry => entry.avatarAccessoryId === id)
			if (item) {
				optimistic[slot as AvatarSlot] = item
			}
		})

		return optimistic
	}, [currentAvatar, pendingSelections, allItems])

	const avatarImages = useMemo(() => {
		const defaultImages = {
			back: "",
			wear: "",
			skin: `${staticPath}/CHU_UI_Avatar_Tex_01400001.webp`,
			handL: `${staticPath}/CHU_UI_Avatar_Tex_LeftHand.webp`,
			handR: `${staticPath}/CHU_UI_Avatar_Tex_RightHand.webp`,
			head: "",
			item: "",
			face: "",
			front: "",
			faceStatic: `${staticPath}/CHU_UI_Avatar_Tex_Face.webp`,
			skinfootL: `${staticPath}/CHU_UI_Avatar_Tex_01400001.webp`,
			skinfootR: `${staticPath}/CHU_UI_Avatar_Tex_01400001.webp`
		}

		const avatar = optimisticAvatar || currentAvatar
		if (!avatar) return defaultImages

		return {
			...defaultImages,
			back:
				avatar.back?.imagePath && avatar.back?.label !== "ノーマル"
					? `${nonStaticPath}/${avatar.back.imagePath}`
					: defaultImages.back,
			wear:
				avatar.wear?.imagePath && avatar.wear?.label !== "ノーマル"
					? `${nonStaticPath}/${avatar.wear.imagePath}`
					: defaultImages.wear,
			head:
				avatar.head?.imagePath && avatar.head?.label !== "ノーマル"
					? `${nonStaticPath}/${avatar.head.imagePath}`
					: defaultImages.head,
			item:
				avatar.item?.imagePath && avatar.item?.label !== "ノーマル"
					? `${nonStaticPath}/${avatar.item.imagePath}`
					: defaultImages.item,
			face:
				avatar.face?.imagePath && avatar.face?.label !== "ノーマル"
					? `${nonStaticPath}/${avatar.face.imagePath}`
					: defaultImages.face,
			front:
				avatar.front?.imagePath && avatar.front?.label !== "ノーマル"
					? `${nonStaticPath}/${avatar.front.imagePath}`
					: defaultImages.front
		}
	}, [optimisticAvatar, currentAvatar])

	return (
		<div
			ref={stageRef}
			className="bg-surface-container relative flex h-56 w-full shrink-0 items-center justify-center overflow-hidden rounded-[22px] sm:aspect-square sm:h-auto sm:w-52 md:w-60 lg:aspect-square lg:min-h-[11rem] lg:w-full lg:max-h-[42%]"
		>
			<M3SoftBurstShape className="text-primary/[0.08] pointer-events-none absolute inset-4 size-[calc(100%-2rem)]" />
			<div className="relative z-10 flex h-full w-full items-center justify-center">
				<div
					className="avatar_base shrink-0"
					style={{
						transform: `scale(${avatarScale}) translateY(-4px)`,
						transformOrigin: "center center"
					}}
				>
					<div className="avatar_back">{maybeImg(avatarImages.back)}</div>
					<div className="avatar_wear">{maybeImg(avatarImages.wear)}</div>
					<div className="avatar_skin">{maybeImg(avatarImages.skin)}</div>
					<div className="avatar_hand_l">{maybeImg(avatarImages.handL)}</div>
					<div className="avatar_hand_r">{maybeImg(avatarImages.handR)}</div>
					<div className="avatar_head">{maybeImg(avatarImages.head)}</div>
					<div className="avatar_face_static">{maybeImg(avatarImages.faceStatic)}</div>
					<div className="avatar_face">{maybeImg(avatarImages.face)}</div>
					<div className="avatar_item_l">{maybeImg(avatarImages.item)}</div>
					<div className="avatar_item_r">{maybeImg(avatarImages.item)}</div>
					<div className="avatar_skinfoot_l">{maybeImg(avatarImages.skinfootL)}</div>
					<div className="avatar_skinfoot_r">{maybeImg(avatarImages.skinfootR)}</div>
					<div className="avatar_front">{maybeImg(avatarImages.front)}</div>
				</div>
			</div>
		</div>
	)
}
