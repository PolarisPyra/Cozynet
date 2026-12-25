import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { PERMISSION_GAME_KEYS, type PermissionGameKey } from "@/app/shared/utils/permissions"
import { db } from "@/server/db"
import type { ResultHeader, Row } from "@/server/db"
import { requireAnyCapability, requireCapability } from "@/server/middleware/requireCapability"
import { validateJson, validateParams } from "@/server/middleware/validator"
import { getRequestIp, recordAudit } from "@/server/utils/audit"
import { rethrowWithMessage } from "@/server/utils/error"

const positiveIntParam = z
	.string()
	.regex(/^[1-9]\d*$/, "Invalid ID")
	.transform(Number)

const presetIdParamSchema = z.object({ id: positiveIntParam })

const presetVersionRuleSchema = z
	.object({
		game: z.enum(PERMISSION_GAME_KEYS),
		version: z.number().int().min(-1).max(999),
		maxRomVersion: z.number().int().min(1).max(99999).nullable().optional(),
		effect: z.enum(["allow", "deny"]).default("allow"),
		webAccess: z.boolean().default(true),
		gameAccess: z.boolean().default(true)
	})
	.strict()
	.refine(v => v.webAccess || v.gameAccess, {
		message: "Each version rule must enable Web Access, Cabinet Access, or both"
	})

const upsertPresetSchema = z
	.object({
		slug: z
			.string()
			.trim()
			.min(2)
			.max(64)
			.regex(/^[a-z0-9][a-z0-9_-]*$/, "Slug must contain lowercase letters, numbers, hyphens, or underscores"),
		name: z.string().trim().min(1).max(128),
		description: z.string().trim().max(255).optional().default(""),
		defaultDurationDays: z.number().int().min(1).max(3650).nullable().optional(),
		roleSlugs: z.array(z.string().trim().min(1).max(32)).max(20).optional().default([]),
		versions: z.array(presetVersionRuleSchema).max(50).optional().default([])
	})
	.strict()

const AdminPresetRoutes = new Hono()
	.get(
		"/",
		requireAnyCapability(["policy.manage", "users.read", "versions.manage", "users.roles.manage"]),
		async c => {
			try {
				const [[presetRows], [roleRows], [versionRows]] = await Promise.all([
					db.execute<
						({
							id: number
							slug: string
							name: string
							description: string
							default_duration_days: number | null
							created_by: number | null
							createdByUsername: string | null
							created_at: string
							updated_at: string
						} & Row)[]
					>(
						`SELECT
							p.id,
							p.slug,
							p.name,
							p.description,
							p.default_duration_days,
							p.created_by,
							u.username AS "createdByUsername",
							p.created_at,
							p.updated_at
						FROM diana_access_presets p
						LEFT JOIN aime_user u ON u.id = p.created_by
						ORDER BY p.name ASC, p.id ASC`
					),
					db.execute<
						({
							preset_id: number
							role_id: number
							slug: string
							name: string
							rank: number
						} & Row)[]
					>(
						`SELECT pr.preset_id, r.id AS role_id, r.slug, r.name, r.rank
						FROM diana_access_preset_roles pr
						INNER JOIN diana_roles r ON r.id = pr.role_id
						ORDER BY r.rank DESC, r.slug ASC`
					),
					db.execute<
						({
							id: number
							preset_id: number
							game: string
							version: number
							max_rom_version: number | null
							effect: string
							web_access: boolean
							game_access: boolean
						} & Row)[]
					>(
						`SELECT id, preset_id, game, version, max_rom_version, effect, web_access, game_access
						FROM diana_access_preset_versions
						ORDER BY game ASC, version DESC`
					)
				])

				const rolesByPreset = new Map<
					number,
					{ roleId: number; slug: string; name: string; rank: number }[]
				>()
				for (const row of roleRows) {
					const pid = Number(row.preset_id)
					const item = {
						roleId: Number(row.role_id),
						slug: String(row.slug),
						name: String(row.name),
						rank: Number(row.rank)
					}
					const list = rolesByPreset.get(pid)
					if (list) list.push(item)
					else rolesByPreset.set(pid, [item])
				}

				const versionsByPreset = new Map<
					number,
					{
						id: number
						game: PermissionGameKey
						version: number
						maxRomVersion: number | null
						effect: "allow" | "deny"
						webAccess: boolean
						gameAccess: boolean
					}[]
				>()
				for (const row of versionRows) {
					const pid = Number(row.preset_id)
					const item = {
						id: Number(row.id),
						game: String(row.game) as PermissionGameKey,
						version: Number(row.version),
						maxRomVersion:
							row.max_rom_version !== null && row.max_rom_version !== undefined
								? Number(row.max_rom_version)
								: null,
						effect: row.effect === "deny" ? ("deny" as const) : ("allow" as const),
						webAccess: Boolean(row.web_access),
						gameAccess: Boolean(row.game_access)
					}
					const list = versionsByPreset.get(pid)
					if (list) list.push(item)
					else versionsByPreset.set(pid, [item])
				}

				return c.json({
					presets: presetRows.map(p => {
						const pid = Number(p.id)
						return {
							id: pid,
							slug: String(p.slug),
							name: String(p.name),
							description: String(p.description ?? ""),
							defaultDurationDays:
								p.default_duration_days !== null && p.default_duration_days !== undefined
									? Number(p.default_duration_days)
									: null,
							createdBy:
								p.created_by !== null && p.created_by !== undefined ? Number(p.created_by) : null,
							createdByUsername: p.createdByUsername ?? null,
							createdAt: String(p.created_at),
							updatedAt: String(p.updated_at),
							roles: rolesByPreset.get(pid) ?? [],
							versions: versionsByPreset.get(pid) ?? []
						}
					})
				})
			} catch (error) {
				throw rethrowWithMessage("Failed to fetch access presets", error)
			}
		}
	)
	.post("/", requireCapability("policy.manage"), validateJson(upsertPresetSchema), async c => {
		try {
			const actorUserId = c.auth.userId
			const body = c.req.valid("json")
			const uniqueRoleSlugs = [...new Set(body.roleSlugs)]

			// Deduplicate version rules by (game, version), keeping the last entry.
			const versionMap = new Map<string, (typeof body.versions)[number]>()
			for (const v of body.versions) {
				versionMap.set(`${v.game}:${v.version}`, v)
			}
			const uniqueVersions = [...versionMap.values()]

			if (uniqueRoleSlugs.length === 0 && uniqueVersions.length === 0) {
				throw new HTTPException(400, {
					message: "A preset must include at least one role or version rule"
				})
			}

			const resolvedRoles: { id: number; slug: string; rank: number }[] = []
			for (const slug of uniqueRoleSlugs) {
				const [rows] = await db.execute<({ id: number; slug: string; rank: number } & Row)[]>(
					`SELECT id, slug, rank FROM diana_roles WHERE slug = ? LIMIT 1`,
					[slug]
				)
				const role = rows[0]
				if (!role) {
					throw new HTTPException(404, { message: `Role '${slug}' not found` })
				}
				const roleRank = Number(role.rank)
				if (!c.auth.hasCapability("roles.system.manage") && roleRank >= c.auth.maxRank) {
					throw new HTTPException(403, {
						message: `Cannot include role '${slug}' at or above your own rank`
					})
				}
				resolvedRoles.push({ id: Number(role.id), slug: String(role.slug), rank: roleRank })
			}

			const connection = await db.getConnection()
			let presetId = 0
			try {
				await connection.beginTransaction()

				const [res] = await connection.execute<ResultHeader>(
					`INSERT INTO diana_access_presets
						(slug, name, description, default_duration_days, created_by, updated_at)
					VALUES (?, ?, ?, ?, ?, NOW())
					ON CONFLICT (slug) DO UPDATE SET
						name = EXCLUDED.name,
						description = EXCLUDED.description,
						default_duration_days = EXCLUDED.default_duration_days,
						updated_at = NOW()
					RETURNING id`,
					[body.slug, body.name, body.description ?? "", body.defaultDurationDays ?? null, actorUserId]
				)
				presetId = res.insertId

				await connection.execute<ResultHeader>(
					`DELETE FROM diana_access_preset_roles WHERE preset_id = ?`,
					[presetId]
				)
				for (const role of resolvedRoles) {
					await connection.execute<ResultHeader>(
						`INSERT INTO diana_access_preset_roles (preset_id, role_id) VALUES (?, ?)`,
						[presetId, role.id]
					)
				}

				await connection.execute<ResultHeader>(
					`DELETE FROM diana_access_preset_versions WHERE preset_id = ?`,
					[presetId]
				)
				for (const v of uniqueVersions) {
					await connection.execute<ResultHeader>(
						`INSERT INTO diana_access_preset_versions
							(preset_id, game, version, max_rom_version, effect, web_access, game_access)
						VALUES (?, ?, ?, ?, ?, ?, ?)`,
						[
							presetId,
							v.game,
							v.version,
							v.maxRomVersion ?? null,
							v.effect,
							v.webAccess,
							v.gameAccess
						]
					)
				}

				await recordAudit(connection, {
					actorUserId,
					action: "preset.upsert",
					resourceType: "access_preset",
					resourceId: body.slug,
					detail: `name=${body.name}, roles=${resolvedRoles.map(r => r.slug).join(",")}, versions=${uniqueVersions.length}`,
					ipAddress: getRequestIp(c)
				})

				await connection.commit()
			} catch (error) {
				await connection.rollback()
				throw error
			} finally {
				connection.release()
			}

			return c.json({ success: true, id: presetId, slug: body.slug })
		} catch (error) {
			if (error instanceof HTTPException) throw error
			throw rethrowWithMessage("Failed to save access preset", error)
		}
	})
	.delete("/:id", requireCapability("policy.manage"), validateParams(presetIdParamSchema), async c => {
		try {
			const actorUserId = c.auth.userId
			const { id: presetId } = c.req.valid("param")

			const connection = await db.getConnection()
			try {
				await connection.beginTransaction()
				const [existing] = await connection.execute<({ id: number; slug: string; name: string } & Row)[]>(
					`SELECT id, slug, name FROM diana_access_presets WHERE id = ? FOR UPDATE`,
					[presetId]
				)
				if (!existing[0]) {
					throw new HTTPException(404, { message: "Access preset not found" })
				}

				await connection.execute<ResultHeader>(`DELETE FROM diana_access_presets WHERE id = ?`, [presetId])

				await recordAudit(connection, {
					actorUserId,
					action: "preset.delete",
					resourceType: "access_preset",
					resourceId: String(existing[0].slug),
					detail: `name=${existing[0].name}`,
					ipAddress: getRequestIp(c)
				})

				await connection.commit()
			} catch (error) {
				await connection.rollback()
				throw error
			} finally {
				connection.release()
			}

			return c.json({ success: true })
		} catch (error) {
			if (error instanceof HTTPException) throw error
			throw rethrowWithMessage("Failed to delete access preset", error)
		}
	})

export { AdminPresetRoutes }
