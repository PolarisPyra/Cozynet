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
import { invalidateGameVersionPolicyCache } from "@/server/utils/permissions"
import { getRetailTierVersion, getVersionCatalog } from "@/server/utils/version-catalog"

const gameParamSchema = z.object({
	game: z.enum(PERMISSION_GAME_KEYS)
})

const updatePolicySchema = z
	.object({
		publicMaxInternalVersion: z.number().int().min(0).max(999).optional(),
		publicMaxRomVersion: z.number().int().min(1).max(99999).optional(),
		enforceWebGate: z.boolean().optional(),
		enforceCabinetGate: z.boolean().optional()
	})
	.strict()

type PolicyRow = {
	game: string
	public_max_internal_version: number
	public_max_rom_version: number
	enforce_web_gate: boolean
	enforce_cabinet_gate: boolean
	updated_by: number | null
	updatedByUsername: string | null
	updated_at: string | null
} & Row

const AdminPolicyRoutes = new Hono()
	.get("/", requireAnyCapability(["policy.manage", "users.read"]), async c => {
		try {
			const [catalog, [rows]] = await Promise.all([
				getVersionCatalog(),
				db.execute<PolicyRow[]>(
					`SELECT
						p.game,
						p.public_max_internal_version,
						p.public_max_rom_version,
						p.enforce_web_gate,
						p.enforce_cabinet_gate,
						p.updated_by,
						u.username AS "updatedByUsername",
						p.updated_at
					FROM diana_game_version_policy p
					LEFT JOIN aime_user u ON u.id = p.updated_by
					ORDER BY p.game ASC`
				)
			])

			const byGame = new Map<string, PolicyRow>()
			for (const row of rows) {
				byGame.set(String(row.game), row)
			}

			const policies = PERMISSION_GAME_KEYS.map((game: PermissionGameKey) => {
				const row = byGame.get(game)
				const retailN1 = catalog.byGame[game]?.find(v => v.retailTier === "n-1")
				if (!row) {
					return {
						game,
						publicMaxInternalVersion: retailN1 ? retailN1.internalVersion : -1,
						publicMaxRomVersion: retailN1 ? retailN1.jpMaxRom : -1,
						enforceWebGate: true,
						enforceCabinetGate: true,
						updatedBy: null,
						updatedByUsername: null,
						updatedAt: null
					}
				}
				return {
					game,
					publicMaxInternalVersion: Number(row.public_max_internal_version),
					publicMaxRomVersion: Number(row.public_max_rom_version),
					enforceWebGate: Boolean(row.enforce_web_gate),
					enforceCabinetGate: Boolean(row.enforce_cabinet_gate),
					updatedBy: row.updated_by !== null && row.updated_by !== undefined ? Number(row.updated_by) : null,
					updatedByUsername: row.updatedByUsername ?? null,
					updatedAt: row.updated_at ?? null
				}
			})

			return c.json({ policies })
		} catch (error) {
			throw rethrowWithMessage("Failed to load version policies", error)
		}
	})
	.patch(
		"/:game",
		requireCapability("policy.manage"),
		validateParams(gameParamSchema),
		validateJson(updatePolicySchema),
		async c => {
			try {
				const { game } = c.req.valid("param")
				const body = c.req.valid("json")
				const actorUserId = c.auth.userId

				const retailN1 = await getRetailTierVersion(game, "n-1")
				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()

					const [existingRows] = await connection.execute<
						({
							public_max_internal_version: number
							public_max_rom_version: number
							enforce_web_gate: boolean
							enforce_cabinet_gate: boolean
						} & Row)[]
					>(
						`SELECT public_max_internal_version, public_max_rom_version, enforce_web_gate, enforce_cabinet_gate
						FROM diana_game_version_policy
						WHERE game = ?
						FOR UPDATE`,
						[game]
					)

					const existing = existingRows[0]
					const nextInternal =
						body.publicMaxInternalVersion !== undefined
							? body.publicMaxInternalVersion
							: existing
								? Number(existing.public_max_internal_version)
								: (retailN1?.internalVersion ?? 0)
					const nextRom =
						body.publicMaxRomVersion !== undefined
							? body.publicMaxRomVersion
							: existing
								? Number(existing.public_max_rom_version)
								: (retailN1?.jpMaxRom ?? 0)
					const nextWebGate =
						body.enforceWebGate !== undefined
							? body.enforceWebGate
							: existing
								? Boolean(existing.enforce_web_gate)
								: true
					const nextCabGate =
						body.enforceCabinetGate !== undefined
							? body.enforceCabinetGate
							: existing
								? Boolean(existing.enforce_cabinet_gate)
								: true

					await connection.execute<ResultHeader>(
						`INSERT INTO diana_game_version_policy
							(game, public_max_internal_version, public_max_rom_version, enforce_web_gate, enforce_cabinet_gate, updated_by, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, NOW())
						ON CONFLICT (game) DO UPDATE SET
							public_max_internal_version = EXCLUDED.public_max_internal_version,
							public_max_rom_version = EXCLUDED.public_max_rom_version,
							enforce_web_gate = EXCLUDED.enforce_web_gate,
							enforce_cabinet_gate = EXCLUDED.enforce_cabinet_gate,
							updated_by = EXCLUDED.updated_by,
							updated_at = NOW()`,
						[game, nextInternal, nextRom, nextWebGate, nextCabGate, actorUserId]
					)

					await recordAudit(connection, {
						actorUserId,
						action: "policy.update",
						resourceType: "policy",
						resourceId: game,
						detail: `internal<=${nextInternal}, rom<=${nextRom}, webGate=${nextWebGate}, cabGate=${nextCabGate}`,
						ipAddress: getRequestIp(c)
					})

					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateGameVersionPolicyCache(game)
				return c.json({ success: true })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to update version policy", error)
			}
		}
	)

export { AdminPolicyRoutes }
