export const DIANA_CAPABILITIES = [
	"users.read",
	"users.edit",
	"users.moderate",
	"users.delete",
	"users.roles.manage",
	"profiles.edit",
	"versions.manage",
	"versions.preview",
	"arcades.read",
	"arcades.manage",
	"policy.manage",
	"roles.system.manage",
	"audit.read"
] as const

export type DianaCapability = (typeof DIANA_CAPABILITIES)[number]

export const DIANA_ADMIN_PANEL_CAPABILITIES: readonly DianaCapability[] = [
	"users.read",
	"arcades.read",
	"policy.manage",
	"audit.read"
]

export const DIANA_ROLE_SLUGS = ["member", "preview", "moderator", "admin", "owner"] as const
export type DianaRoleSlug = (typeof DIANA_ROLE_SLUGS)[number]

export const ROLE_BADGE_STYLES: Record<string, string> = {
	owner: "bg-tone-warning text-on-tone-warning border-transparent",
	admin: "bg-primary text-on-primary border-transparent",
	moderator: "bg-tone-info text-on-tone-info border-transparent",
	preview: "bg-tone-accent text-on-tone-accent border-transparent",
	member: "bg-surface-container-highest text-on-surface-variant border-transparent"
}

export const CAPABILITY_LABELS: Record<DianaCapability, { label: string; description: string }> = {
	"users.read": {
		label: "View Users",
		description: "List users, inspect profiles, cards, and access grants"
	},
	"users.edit": {
		label: "Edit Users",
		description: "Update usernames, emails, and reset passwords"
	},
	"users.moderate": {
		label: "Moderate Users",
		description: "Ban, suspend, or lock user accounts and cards"
	},
	"users.delete": {
		label: "Delete Users",
		description: "Permanently remove user accounts"
	},
	"users.roles.manage": {
		label: "Manage Roles",
		description: "Assign or revoke roles and per-user capability overrides below your rank"
	},
	"profiles.edit": {
		label: "Edit Game Profiles",
		description: "Modify player game profile values"
	},
	"versions.manage": {
		label: "Manage Version Grants",
		description: "Grant or revoke per-game, per-version web and cabinet access"
	},
	"versions.preview": {
		label: "Preview (n-0) Access",
		description: "Access latest n-0 web data and cabinets across gated games"
	},
	"arcades.read": {
		label: "View Arcades",
		description: "View registered arcades, machines, and owners"
	},
	"arcades.manage": {
		label: "Manage Arcades",
		description: "Create, edit, or remove arcades, machines, and owners"
	},
	"policy.manage": {
		label: "Manage Version Policy",
		description: "Edit public n-1 version caps and web/cabinet gate toggles"
	},
	"roles.system.manage": {
		label: "Owner Hierarchy Control",
		description: "Manage admin/owner roles and system-level configuration"
	},
	"audit.read": {
		label: "View Audit Log",
		description: "Inspect administrative action history"
	}
}

export const isDianaCapability = (value: string): value is DianaCapability =>
	(DIANA_CAPABILITIES as readonly string[]).includes(value)

export const hasAnyAdminCapability = (capabilities: readonly string[] | undefined): boolean => {
	if (!capabilities || capabilities.length === 0) return false
	return DIANA_ADMIN_PANEL_CAPABILITIES.some(cap => capabilities.includes(cap))
}

export const DIANA_RESTRICTION_SCOPES = [
	"global",
	"web",
	"cabinet",
	"game",
	"leaderboard",
	"score_import",
	"rivals"
] as const

export type DianaRestrictionScope = (typeof DIANA_RESTRICTION_SCOPES)[number]

export const RESTRICTION_SCOPE_LABELS: Record<
	DianaRestrictionScope,
	{ label: string; description: string; requiresGame?: boolean }
> = {
	global: {
		label: "Global Ban / Suspension",
		description: "Blocks both web login and arcade cabinet play across all games"
	},
	web: {
		label: "Web Login Block",
		description: "Blocks access to the Diana web portal while keeping cabinet play unaffected"
	},
	cabinet: {
		label: "Cabinet Play Block",
		description: "Blocks arcade cabinet login across all games while keeping web access"
	},
	game: {
		label: "Game-Specific Block",
		description: "Blocks both web and cabinet access for one specific game",
		requiresGame: true
	},
	leaderboard: {
		label: "Leaderboard Ban",
		description: "Hides this player's scores from public leaderboards"
	},
	score_import: {
		label: "Score Import Block",
		description: "Blocks score import/export tools on the web portal"
	},
	rivals: {
		label: "Rivals Block",
		description: "Blocks adding or modifying rivals"
	}
}
