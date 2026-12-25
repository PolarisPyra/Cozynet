import { ASSETS } from "./constants"

/** Highest Initial D internal version exposed publicly without a version permission grant (Season 2). */
export const IDAC_PUBLIC_MAX_VERSION = 1

export const IdacVersions: Record<number, string> = {
	0: "Season 1",
	1: "Season 2",
	5: "Season 6"
}

export function idacAssetUrl(folder: string, imagePath: string | null | undefined): string | null {
	if (!imagePath) return null
	return `${ASSETS.idac}/${folder}/${imagePath}`
}

/** Formats milliseconds (e.g. 190425) as Initial D time format: 3'10"425 */
export function formatIdacTime(ms: number | null | undefined): string {
	if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return "-"
	const totalMs = Math.round(ms)
	const minutes = Math.floor(totalMs / 60000)
	const seconds = Math.floor((totalMs % 60000) / 1000)
	const millis = totalMs % 1000
	return `${minutes}'${String(seconds).padStart(2, "0")}"${String(millis).padStart(3, "0")}`
}

/** Formats a single section split in ms (e.g. 46210 -> 46"210, or 1'02"150 if >= 60s) */
export function formatIdacSplit(ms: number | null | undefined): string {
	if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return "-"
	const totalMs = Math.round(ms)
	if (totalMs >= 60000) return formatIdacTime(totalMs)
	const seconds = Math.floor(totalMs / 1000)
	const millis = totalMs % 1000
	return `${String(seconds).padStart(2, "0")}"${String(millis).padStart(3, "0")}`
}

export function getStyleCarBaseId(styleCarId: number | null | undefined): number {
	if (!styleCarId) return 0
	return styleCarId & 65535
}

export function getCarTuningStyle(styleCarId: number | null | undefined): number {
	if (!styleCarId) return 0
	return styleCarId >>> 16
}

export function parseCsvIds(csv: string | null | undefined): Set<number> {
	const set = new Set<number>()
	if (!csv) return set
	for (const part of csv.split(",")) {
		const trimmed = part.trim()
		if (!trimmed) continue
		const num = Number(trimmed)
		if (Number.isFinite(num)) set.add(num)
	}
	return set
}

export const IDAC_AVATAR_SLOTS = [
	{ key: "face", label: "Face", stockColumn: "avatar_face_list" },
	{ key: "eye", label: "Eyes", stockColumn: "avatar_eye_list" },
	{ key: "mouth", label: "Mouth", stockColumn: "avatar_mouth_list" },
	{ key: "hair", label: "Hair", stockColumn: "avatar_hair_list" },
	{ key: "glasses", label: "Glasses", stockColumn: "avatar_glasses_list" },
	{ key: "face_accessory", label: "Face Accessory", stockColumn: "avatar_face_accessory_list" },
	{ key: "body", label: "Outfit", stockColumn: "avatar_body_list" },
	{ key: "body_accessory", label: "Body Accessory", stockColumn: "avatar_body_accessory_list" },
	{ key: "behind", label: "Behind", stockColumn: "avatar_behind_list" },
	{ key: "bg", label: "Background", stockColumn: "avatar_bg_list" },
	{ key: "effect", label: "Effect", stockColumn: "avatar_effect_list" },
	{ key: "special", label: "Special", stockColumn: "avatar_special_list" }
] as const

export type IdacAvatarSlotKey = (typeof IDAC_AVATAR_SLOTS)[number]["key"]

export const IDAC_ITEM_CATEGORIES = [
	{ key: "papercup", label: "Paper Cups" },
	{ key: "tachometer", label: "Tachometers" },
	{ key: "aura", label: "Auras" },
	{ key: "aura_color", label: "Aura Colors" },
	{ key: "start_menu_bg", label: "Menu Backgrounds" },
	{ key: "keyholder", label: "Keyholders" },
	{ key: "stamp", label: "Chat Stamps" },
	{ key: "team_sticker", label: "Team Stickers" },
	{ key: "partner", label: "Theory Partners" },
	{ key: "under_neon", label: "Under Neon" },
	{ key: "dx_color", label: "DX Colors" },
	{ key: "grade", label: "Driver Grades" },
	{ key: "story_rank", label: "Story Ranks" },
	{ key: "time_trial_rank", label: "Time Trial Ranks" },
	{ key: "online_battle_rank", label: "Online Battle Ranks" },
	{ key: "store_battle_rank", label: "Store Battle Ranks" },
	{ key: "theory_rank", label: "Theory Ranks" },
	{ key: "pride_group", label: "Pride Groups" },
	{ key: "league_rank", label: "League Ranks" },
	{ key: "eval", label: "Evaluations" },
	{ key: "skill_level", label: "Course Skill Levels" },
	{ key: "course_reputation", label: "Course Reputation" },
	{ key: "fellowship_lv", label: "Fellowship Levels" },
	{ key: "reward_category", label: "Tickets & Rewards" },
	{ key: "parts_maker", label: "Parts Makers" },
	{ key: "part_category", label: "Part Categories" },
	{ key: "store_battle_policy", label: "In-Store Policies" }
] as const

export const IDAC_TRANSMISSION_OPTIONS = [
	{ value: 0, label: "AT (Automatic)" },
	{ value: 1, label: "MT (Manual)" }
] as const

export const IDAC_VIEWPOINT_OPTIONS = [
	{ value: 0, label: "Chase (Behind Car)" },
	{ value: 1, label: "Hood / Bumper" },
	{ value: 2, label: "Cockpit" }
] as const

export function formatCourseLayout(layout: string | null | undefined): string {
	if (!layout) return ""
	return layout.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ")
}
