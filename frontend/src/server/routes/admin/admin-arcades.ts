import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { keychipSerialSchema, pcbidSchema } from "@/app/shared/types/validation/auth"
import { PERMISSION_GAME_KEYS, type PermissionGameKey } from "@/app/shared/utils/permissions"
import { db } from "@/server/db"
import type { Connection, ResultHeader, Row } from "@/server/db"
import { requireCapability } from "@/server/middleware/requireCapability"
import { validateJson, validateParams } from "@/server/middleware/validator"
import { getRequestIp, recordAudit } from "@/server/utils/audit"
import { invalidateCacheKey } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"

const positiveIntParam = z
	.string()
	.regex(/^[1-9]\d*$/, "Invalid ID")
	.transform(Number)
const arcadeIdParamSchema = z.object({ id: positiveIntParam })
const arcadeMachineParamSchema = z.object({ id: positiveIntParam, machineId: positiveIntParam })
const arcadeRuleParamSchema = z.object({ id: positiveIntParam, ruleId: positiveIntParam })
const machineIdParamSchema = z.object({ machineId: positiveIntParam })

const isUniqueViolation = (error: unknown): boolean =>
	typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505"

const parseOptionalTimestamp = (raw: string | null | undefined): string | null => {
	if (raw === undefined || raw === null || raw === "") return null
	const parsed = new Date(raw)
	if (Number.isNaN(parsed.getTime())) {
		throw new HTTPException(400, { message: "Invalid expiration timestamp" })
	}
	return parsed.toISOString()
}

const upsertArcadeVersionRuleSchema = z
	.object({
		game: z.enum(PERMISSION_GAME_KEYS),
		version: z.number().int().min(-1).max(999),
		maxRomVersion: z.number().int().min(1).max(99999).nullable().optional(),
		effect: z.enum(["allow", "deny", "cap"]),
		expiresAt: z.string().trim().nullable().optional(),
		note: z.string().trim().max(255).nullable().optional()
	})
	.strict()
	.refine(v => v.effect !== "cap" || (v.maxRomVersion !== null && v.maxRomVersion !== undefined), {
		message: "Max ROM version is required when effect is 'cap'"
	})

const applyArcadePresetSchema = z
	.object({
		presetId: z.number().int().positive(),
		expiresAt: z.string().trim().nullable().optional(),
		note: z.string().trim().max(255).nullable().optional()
	})
	.strict()

const updateMachineRestrictionSchema = z
	.object({
		isDisabled: z.boolean(),
		game: z.enum(PERMISSION_GAME_KEYS).nullable().optional(),
		maxRomVersion: z.number().int().min(1).max(99999).nullable().optional(),
		reason: z.string().trim().max(255).nullable().optional(),
		expiresAt: z.string().trim().nullable().optional()
	})
	.strict()

type ArcadeLookupRow = {
	id: number
	name: string | null
	nickname: string | null
	machineId: number
	serial: string
	pcbid: string | null
	game: string | null
	ownerUser: number | null
	ownerUsername: string | null
} & Row

type ArcadeVersionRuleRow = {
	id: number
	arcade: number
	game: string
	version: number
	max_rom_version: number | null
	effect: string
	expires_at: string | null
	granted_by: number | null
	grantedByUsername: string | null
	note: string | null
	created_at: string
	updated_at: string
} & Row

type MachineRestrictionRow = {
	machine: number
	is_disabled: boolean
	game: string | null
	max_rom_version: number | null
	reason: string | null
	expires_at: string | null
	updated_by: number | null
	updatedByUsername: string | null
	updated_at: string
} & Row

const formatVersionRule = (r: ArcadeVersionRuleRow) => ({
	id: Number(r.id),
	arcade: Number(r.arcade),
	game: String(r.game) as PermissionGameKey,
	version: Number(r.version),
	maxRomVersion:
		r.max_rom_version !== null && r.max_rom_version !== undefined ? Number(r.max_rom_version) : null,
	effect: String(r.effect) as "allow" | "deny" | "cap",
	expiresAt: r.expires_at ?? null,
	grantedBy: r.granted_by !== null && r.granted_by !== undefined ? Number(r.granted_by) : null,
	grantedByUsername: r.grantedByUsername ?? null,
	note: r.note ?? null,
	createdAt: String(r.created_at),
	updatedAt: String(r.updated_at)
})

const formatMachineRestriction = (r: MachineRestrictionRow) => ({
	machine: Number(r.machine),
	isDisabled: Boolean(r.is_disabled),
	game: r.game ? (String(r.game) as PermissionGameKey) : null,
	maxRomVersion:
		r.max_rom_version !== null && r.max_rom_version !== undefined ? Number(r.max_rom_version) : null,
	reason: r.reason ?? null,
	expiresAt: r.expires_at ?? null,
	updatedBy: r.updated_by !== null && r.updated_by !== undefined ? Number(r.updated_by) : null,
	updatedByUsername: r.updatedByUsername ?? null,
	updatedAt: String(r.updated_at)
})

const getArcadeById = async (arcadeId: number, connection: Connection) => {
	const [arcades] = await connection.execute<ArcadeLookupRow[]>(
		`SELECT a.id, a.name, a.nickname, m.id AS "machineId", m.serial, m.pcbid, m.game,
			ao."user" AS "ownerUser", owner.username AS "ownerUsername"
		FROM arcade a
		INNER JOIN machine m ON m.arcade = a.id
		LEFT JOIN arcade_owner ao ON ao.arcade = a.id AND ao.permissions = 1
		LEFT JOIN aime_user owner ON owner.id = ao."user"
		WHERE a.id = ?
		LIMIT 1
		FOR UPDATE`,
		[arcadeId]
	)
	return arcades[0]
}

const AdminArcadeRoutes = new Hono()
	.get("/", requireCapability("arcades.read"), async c => {
		try {
			const serial = c.req.query("serial")?.trim().toUpperCase()
			if (!serial) {
				const [[arcades], [ruleRows], [machineRestrictionRows]] = await Promise.all([
					db.execute<ArcadeLookupRow[]>(
						`SELECT a.id, a.name, a.nickname, m.id AS "machineId", m.serial, m.pcbid, m.game,
							ao."user" AS "ownerUser", owner.username AS "ownerUsername"
						FROM machine m
						INNER JOIN arcade a ON a.id = m.arcade
						LEFT JOIN arcade_owner ao ON ao.arcade = a.id AND ao.permissions = 1
						LEFT JOIN aime_user owner ON owner.id = ao."user"
						ORDER BY m.serial ASC`
					),
					db.execute<ArcadeVersionRuleRow[]>(
						`SELECT r.id, r.arcade, r.game, r.version, r.max_rom_version, r.effect,
							r.expires_at, r.granted_by, g.username AS "grantedByUsername",
							r.note, r.created_at, r.updated_at
						FROM diana_arcade_version_rules r
						LEFT JOIN aime_user g ON g.id = r.granted_by
						ORDER BY r.arcade ASC, r.game ASC, r.version DESC`
					),
					db.execute<MachineRestrictionRow[]>(
						`SELECT mr.machine, mr.is_disabled, mr.game, mr.max_rom_version,
							mr.reason, mr.expires_at, mr.updated_by, u.username AS "updatedByUsername", mr.updated_at
						FROM diana_machine_restrictions mr
						LEFT JOIN aime_user u ON u.id = mr.updated_by`
					)
				])

				const rulesByArcade = new Map<number, ReturnType<typeof formatVersionRule>[]>()
				for (const row of ruleRows) {
					const aid = Number(row.arcade)
					const formatted = formatVersionRule(row)
					const list = rulesByArcade.get(aid)
					if (list) list.push(formatted)
					else rulesByArcade.set(aid, [formatted])
				}

				const restrictionByMachine = new Map<number, ReturnType<typeof formatMachineRestriction>>()
				for (const row of machineRestrictionRows) {
					restrictionByMachine.set(Number(row.machine), formatMachineRestriction(row))
				}

				return c.json({
					arcades: arcades.map(row => ({
						id: Number(row.id),
						name: row.name,
						nickname: row.nickname,
						machineId: Number(row.machineId),
						serial: String(row.serial),
						pcbid: row.pcbid ?? null,
						game: row.game ?? null,
						ownerUser: row.ownerUser !== null && row.ownerUser !== undefined ? Number(row.ownerUser) : null,
						ownerUsername: row.ownerUsername ?? null,
						machineRestriction: restrictionByMachine.get(Number(row.machineId)) ?? null,
						versionRules: rulesByArcade.get(Number(row.id)) ?? []
					}))
				})
			}

			const [arcades] = await db.execute<ArcadeLookupRow[]>(
				`SELECT a.id, a.name, a.nickname, m.id AS "machineId", m.serial, m.pcbid, m.game,
					ao."user" AS "ownerUser", owner.username AS "ownerUsername"
				FROM machine m
				INNER JOIN arcade a ON a.id = m.arcade
				LEFT JOIN arcade_owner ao ON ao.arcade = a.id AND ao.permissions = 1
				LEFT JOIN aime_user owner ON owner.id = ao."user"
				WHERE m.serial = ?
				LIMIT 1`,
				[serial]
			)

			return c.json({ arcade: arcades[0] ?? null })
		} catch (error) {
			throw rethrowWithMessage("Failed to find arcade by serial", error)
		}
	})
	.get("/:id/version-rules", requireCapability("arcades.read"), validateParams(arcadeIdParamSchema), async c => {
		try {
			const { id: arcadeId } = c.req.valid("param")
			const [exists] = await db.execute<Row[]>(`SELECT id FROM arcade WHERE id = ? LIMIT 1`, [arcadeId])
			if (!exists[0]) {
				throw new HTTPException(404, { message: "Arcade not found" })
			}

			const [rows] = await db.execute<ArcadeVersionRuleRow[]>(
				`SELECT r.id, r.arcade, r.game, r.version, r.max_rom_version, r.effect,
					r.expires_at, r.granted_by, g.username AS "grantedByUsername",
					r.note, r.created_at, r.updated_at
				FROM diana_arcade_version_rules r
				LEFT JOIN aime_user g ON g.id = r.granted_by
				WHERE r.arcade = ?
				ORDER BY r.game ASC, r.version DESC`,
				[arcadeId]
			)

			return c.json({ rules: rows.map(formatVersionRule) })
		} catch (error) {
			if (error instanceof HTTPException) throw error
			throw rethrowWithMessage("Failed to fetch arcade version rules", error)
		}
	})
	.post(
		"/:id/version-rules",
		requireCapability("arcades.manage"),
		validateParams(arcadeIdParamSchema),
		validateJson(upsertArcadeVersionRuleSchema),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: arcadeId } = c.req.valid("param")
				const body = c.req.valid("json")

				const expiresAt = parseOptionalTimestamp(body.expiresAt)
				const note = body.note && body.note.length > 0 ? body.note : null
				const maxRomVersion = body.maxRomVersion ?? null

				const connection = await db.getConnection()
				let ruleId = 0
				try {
					await connection.beginTransaction()
					const [exists] = await connection.execute<Row[]>(
						`SELECT id FROM arcade WHERE id = ? FOR UPDATE`,
						[arcadeId]
					)
					if (!exists[0]) {
						throw new HTTPException(404, { message: "Arcade not found" })
					}

					const [res] = await connection.execute<ResultHeader>(
						`INSERT INTO diana_arcade_version_rules
							(arcade, game, version, max_rom_version, effect, expires_at, granted_by, note, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
						ON CONFLICT (arcade, game, version) DO UPDATE SET
							max_rom_version = EXCLUDED.max_rom_version,
							effect = EXCLUDED.effect,
							expires_at = EXCLUDED.expires_at,
							granted_by = EXCLUDED.granted_by,
							note = EXCLUDED.note,
							updated_at = NOW()
						RETURNING id`,
						[arcadeId, body.game, body.version, maxRomVersion, body.effect, expiresAt, actorUserId, note]
					)
					ruleId = res.insertId

					await recordAudit(connection, {
						actorUserId,
						action: "arcade.version_rule.upsert",
						resourceType: "arcade",
						resourceId: arcadeId,
						detail: `game=${body.game}, version=${body.version}, effect=${body.effect}${maxRomVersion ? `, maxRom=${maxRomVersion}` : ""}`,
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				return c.json({ success: true, id: ruleId })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to save arcade version rule", error)
			}
		}
	)
	.delete(
		"/:id/version-rules/:ruleId",
		requireCapability("arcades.manage"),
		validateParams(arcadeRuleParamSchema),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: arcadeId, ruleId } = c.req.valid("param")

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const [existing] = await connection.execute<
						({ id: number; game: string; version: number; effect: string } & Row)[]
					>(
						`SELECT id, game, version, effect
						FROM diana_arcade_version_rules
						WHERE id = ? AND arcade = ?
						FOR UPDATE`,
						[ruleId, arcadeId]
					)
					if (!existing[0]) {
						throw new HTTPException(404, { message: "Arcade version rule not found" })
					}

					await connection.execute<ResultHeader>(
						`DELETE FROM diana_arcade_version_rules WHERE id = ? AND arcade = ?`,
						[ruleId, arcadeId]
					)

					await recordAudit(connection, {
						actorUserId,
						action: "arcade.version_rule.delete",
						resourceType: "arcade",
						resourceId: arcadeId,
						detail: `game=${existing[0].game}, version=${existing[0].version}, effect=${existing[0].effect}`,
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
				throw rethrowWithMessage("Failed to delete arcade version rule", error)
			}
		}
	)
	.post(
		"/:id/apply-preset",
		requireCapability("arcades.manage"),
		validateParams(arcadeIdParamSchema),
		validateJson(applyArcadePresetSchema),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: arcadeId } = c.req.valid("param")
				const body = c.req.valid("json")

				const [[presets], [previewRows], [versionRows]] = await Promise.all([
					db.execute<({ id: number; slug: string; name: string; default_duration_days: number | null } & Row)[]>(
						`SELECT id, slug, name, default_duration_days FROM diana_access_presets WHERE id = ? LIMIT 1`,
						[body.presetId]
					),
					db.execute<({ has_preview: number } & Row)[]>(
						`SELECT 1 AS has_preview
						FROM diana_access_preset_roles pr
						INNER JOIN diana_role_capabilities rc ON rc.role_id = pr.role_id
						WHERE pr.preset_id = ? AND rc.capability = 'versions.preview'
						LIMIT 1`,
						[body.presetId]
					),
					db.execute<
						({
							game: string
							version: number
							max_rom_version: number | null
							effect: string
						} & Row)[]
					>(
						`SELECT game, version, max_rom_version, effect
						FROM diana_access_preset_versions
						WHERE preset_id = ? AND game_access = TRUE`,
						[body.presetId]
					)
				])

				const preset = presets[0]
				if (!preset) {
					throw new HTTPException(404, { message: "Access preset not found" })
				}

				const rulesToApply: {
					game: PermissionGameKey
					version: number
					maxRomVersion: number | null
					effect: "allow" | "deny"
				}[] = []
				const coveredWildcardGames = new Set<string>()

				for (const row of versionRows) {
					const game = String(row.game) as PermissionGameKey
					const version = Number(row.version)
					if (version === -1) coveredWildcardGames.add(game)
					rulesToApply.push({
						game,
						version,
						maxRomVersion:
							row.max_rom_version !== null && row.max_rom_version !== undefined ? Number(row.max_rom_version) : null,
						effect: row.effect === "deny" ? "deny" : "allow"
					})
				}

				if (previewRows.length > 0) {
					for (const game of PERMISSION_GAME_KEYS) {
						if (!coveredWildcardGames.has(game)) {
							rulesToApply.push({
								game,
								version: -1,
								maxRomVersion: null,
								effect: "allow"
							})
						}
					}
				}

				if (rulesToApply.length === 0) {
					throw new HTTPException(400, {
						message: "This preset has no cabinet rules or preview role to apply to an arcade"
					})
				}

				let expiresAt = parseOptionalTimestamp(body.expiresAt)
				if (!expiresAt && preset.default_duration_days !== null && preset.default_duration_days !== undefined) {
					expiresAt = new Date(Date.now() + Number(preset.default_duration_days) * 86_400_000).toISOString()
				}
				const note = body.note && body.note.length > 0 ? body.note : `Preset: ${String(preset.name)}`

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const [exists] = await connection.execute<Row[]>(
						`SELECT id FROM arcade WHERE id = ? FOR UPDATE`,
						[arcadeId]
					)
					if (!exists[0]) {
						throw new HTTPException(404, { message: "Arcade not found" })
					}

					for (const rule of rulesToApply) {
						await connection.execute<ResultHeader>(
							`INSERT INTO diana_arcade_version_rules
								(arcade, game, version, max_rom_version, effect, expires_at, granted_by, note, updated_at)
							VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
							ON CONFLICT (arcade, game, version) DO UPDATE SET
								max_rom_version = EXCLUDED.max_rom_version,
								effect = EXCLUDED.effect,
								expires_at = EXCLUDED.expires_at,
								granted_by = EXCLUDED.granted_by,
								note = EXCLUDED.note,
								updated_at = NOW()`,
							[arcadeId, rule.game, rule.version, rule.maxRomVersion, rule.effect, expiresAt, actorUserId, note]
						)
					}

					await recordAudit(connection, {
						actorUserId,
						action: "arcade.preset.apply",
						resourceType: "arcade",
						resourceId: arcadeId,
						detail: `preset=${String(preset.slug)}, rules=${rulesToApply.length}`,
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				return c.json({
					success: true,
					presetName: String(preset.name),
					appliedRules: rulesToApply.length
				})
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to apply preset to arcade", error)
			}
		}
	)
	.get(
		"/machines/:machineId/restriction",
		requireCapability("arcades.read"),
		validateParams(machineIdParamSchema),
		async c => {
			try {
				const { machineId } = c.req.valid("param")
				const [machineExists] = await db.execute<Row[]>(`SELECT id FROM machine WHERE id = ? LIMIT 1`, [
					machineId
				])
				if (!machineExists[0]) {
					throw new HTTPException(404, { message: "Machine not found" })
				}

				const [rows] = await db.execute<MachineRestrictionRow[]>(
					`SELECT mr.machine, mr.is_disabled, mr.game, mr.max_rom_version,
						mr.reason, mr.expires_at, mr.updated_by, u.username AS "updatedByUsername", mr.updated_at
					FROM diana_machine_restrictions mr
					LEFT JOIN aime_user u ON u.id = mr.updated_by
					WHERE mr.machine = ?
					LIMIT 1`,
					[machineId]
				)

				return c.json({ restriction: rows[0] ? formatMachineRestriction(rows[0]) : null })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to fetch machine restriction", error)
			}
		}
	)
	.put(
		"/machines/:machineId/restriction",
		requireCapability("arcades.manage"),
		validateParams(machineIdParamSchema),
		validateJson(updateMachineRestrictionSchema),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { machineId } = c.req.valid("param")
				const body = c.req.valid("json")

				const expiresAt = parseOptionalTimestamp(body.expiresAt)
				const game = body.game ?? null
				const maxRomVersion = body.maxRomVersion ?? null
				const reason = body.reason && body.reason.length > 0 ? body.reason : null
				const shouldClear = !body.isDisabled && maxRomVersion === null

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const [machines] = await connection.execute<({ id: number; serial: string } & Row)[]>(
						`SELECT id, serial FROM machine WHERE id = ? FOR UPDATE`,
						[machineId]
					)
					if (!machines[0]) {
						throw new HTTPException(404, { message: "Machine not found" })
					}

					if (shouldClear) {
						await connection.execute<ResultHeader>(
							`DELETE FROM diana_machine_restrictions WHERE machine = ?`,
							[machineId]
						)
						await recordAudit(connection, {
							actorUserId,
							action: "machine.restriction.clear",
							resourceType: "machine",
							resourceId: machineId,
							detail: `serial=${machines[0].serial}`,
							ipAddress: getRequestIp(c)
						})
					} else {
						await connection.execute<ResultHeader>(
							`INSERT INTO diana_machine_restrictions
								(machine, is_disabled, game, max_rom_version, reason, expires_at, updated_by, updated_at)
							VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
							ON CONFLICT (machine) DO UPDATE SET
								is_disabled = EXCLUDED.is_disabled,
								game = EXCLUDED.game,
								max_rom_version = EXCLUDED.max_rom_version,
								reason = EXCLUDED.reason,
								expires_at = EXCLUDED.expires_at,
								updated_by = EXCLUDED.updated_by,
								updated_at = NOW()`,
							[machineId, body.isDisabled, game, maxRomVersion, reason, expiresAt, actorUserId]
						)
						await recordAudit(connection, {
							actorUserId,
							action: "machine.restriction.update",
							resourceType: "machine",
							resourceId: machineId,
							detail: `serial=${machines[0].serial}, disabled=${body.isDisabled}${game ? `, game=${game}` : ""}${maxRomVersion ? `, maxRom=${maxRomVersion}` : ""}`,
							ipAddress: getRequestIp(c)
						})
					}

					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				return c.json({ success: true, cleared: shouldClear })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to update machine restriction", error)
			}
		}
	)
	.post(
		"/:id/owner",
		requireCapability("arcades.manage"),
		validateParams(arcadeIdParamSchema),
		validateJson(z.object({ userId: z.number().int().positive() }).strict()),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: arcadeId } = c.req.valid("param")
				const { userId: targetUserId } = c.req.valid("json")

				const [targetUsers] = await db.execute<Row[]>("SELECT id, username FROM aime_user WHERE id = ?", [
					targetUserId
				])
				const targetUser = targetUsers[0] as { id: number; username: string | null } | undefined
				if (!targetUser) throw new HTTPException(404, { message: "Target user not found" })

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					const arcade = await getArcadeById(arcadeId, connection)
					if (!arcade) throw new HTTPException(404, { message: "Arcade not found" })
					if (!arcade.ownerUser) {
						throw new HTTPException(409, { message: "The selected arcade has no current owner" })
					}
					if (arcade.ownerUser === targetUserId) {
						throw new HTTPException(409, { message: "This user already owns the selected arcade" })
					}
					const [existingOwnership] = await connection.execute<Row[]>(
						`SELECT 1 FROM arcade_owner WHERE arcade = ? AND "user" = ? LIMIT 1`,
						[arcadeId, targetUserId]
					)
					if (existingOwnership.length > 0) {
						throw new HTTPException(409, {
							message: "The selected user already has an arcade_owner record for this arcade"
						})
					}

					const [result] = await connection.execute<ResultHeader>(
						`UPDATE arcade_owner SET "user" = ? WHERE arcade = ? AND permissions = 1`,
						[targetUserId, arcadeId]
					)
					if (result.affectedRows !== 1) {
						throw new HTTPException(409, { message: "The arcade owner changed before reassignment" })
					}

					await recordAudit(connection, {
						actorUserId,
						targetUserId,
						action: "arcade.owner_reassign",
						resourceType: "arcade",
						resourceId: arcadeId,
						detail: `previousOwner=${arcade.ownerUser}, newOwner=${targetUserId}, serial=${arcade.serial}`,
						ipAddress: getRequestIp(c)
					})

					await connection.commit()
					invalidateCacheKey("resp:admin:users")
					return c.json({
						success: true,
						arcadeId,
						arcadeName: arcade.name,
						keychipId: arcade.serial,
						userId: targetUser.id,
						username: targetUser.username
					})
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}
			} catch (error) {
				throw rethrowWithMessage("Failed to reassign arcade owner", error)
			}
		}
	)
	.put(
		"/:id/machine/:machineId",
		requireCapability("arcades.manage"),
		validateParams(arcadeMachineParamSchema),
		validateJson(z.object({ serial: keychipSerialSchema }).strict()),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: arcadeId, machineId } = c.req.valid("param")
				const { serial } = c.req.valid("json")

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()

					const [machines] = await connection.execute<Row[]>(
						"SELECT id FROM machine WHERE id = ? AND arcade = ? FOR UPDATE",
						[machineId, arcadeId]
					)
					if (!machines[0]) throw new HTTPException(404, { message: "Machine not found for this arcade" })

					const [duplicates] = await connection.execute<Row[]>(
						"SELECT id FROM machine WHERE serial = ? AND id <> ? LIMIT 1 FOR UPDATE",
						[serial, machineId]
					)
					if (duplicates[0]) {
						throw new HTTPException(409, { message: "That PCBID/keychip serial is already in use" })
					}

					await connection.execute<ResultHeader>("UPDATE machine SET serial = ? WHERE id = ? AND arcade = ?", [
						serial,
						machineId,
						arcadeId
					])

					await recordAudit(connection, {
						actorUserId,
						action: "machine.serial_update",
						resourceType: "machine",
						resourceId: machineId,
						detail: `arcadeId=${arcadeId}, serial=${serial}`,
						ipAddress: getRequestIp(c)
					})

					await connection.commit()
					invalidateCacheKey("resp:admin:users")
					return c.json({ success: true, machineId, serial })
				} catch (error) {
					await connection.rollback()
					if (isUniqueViolation(error)) {
						throw new HTTPException(409, { message: "That PCBID/keychip serial is already in use" })
					}
					throw error
				} finally {
					connection.release()
				}
			} catch (error) {
				throw rethrowWithMessage("Failed to update machine serial", error)
			}
		}
	)
	.put(
		"/:id/machine/:machineId/pcbid",
		requireCapability("arcades.manage"),
		validateParams(arcadeMachineParamSchema),
		validateJson(z.object({ pcbid: pcbidSchema }).strict()),
		async c => {
			try {
				const actorUserId = c.auth.userId
				const { id: arcadeId, machineId } = c.req.valid("param")
				const { pcbid } = c.req.valid("json")

				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()

					const [machines] = await connection.execute<Row[]>(
						"SELECT id FROM machine WHERE id = ? AND arcade = ? FOR UPDATE",
						[machineId, arcadeId]
					)
					if (!machines[0]) throw new HTTPException(404, { message: "Machine not found for this arcade" })

					const [duplicates] = await connection.execute<Row[]>(
						"SELECT id FROM machine WHERE pcbid = ? AND id <> ? LIMIT 1 FOR UPDATE",
						[pcbid, machineId]
					)
					if (duplicates[0]) {
						throw new HTTPException(409, { message: "That PCBID is already in use" })
					}

					await connection.execute<ResultHeader>("UPDATE machine SET pcbid = ? WHERE id = ? AND arcade = ?", [
						pcbid,
						machineId,
						arcadeId
					])

					await recordAudit(connection, {
						actorUserId,
						action: "machine.pcbid_update",
						resourceType: "machine",
						resourceId: machineId,
						detail: `arcadeId=${arcadeId}, pcbid=${pcbid}`,
						ipAddress: getRequestIp(c)
					})

					await connection.commit()
					invalidateCacheKey("resp:admin:users")
					return c.json({ success: true, machineId, pcbid })
				} catch (error) {
					await connection.rollback()
					if (isUniqueViolation(error)) {
						throw new HTTPException(409, { message: "That PCBID is already in use" })
					}
					throw error
				} finally {
					connection.release()
				}
			} catch (error) {
				throw rethrowWithMessage("Failed to update machine PCBID", error)
			}
		}
	)

export { AdminArcadeRoutes }
