import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { PERMISSION_GAME_KEYS } from "@/app/shared/utils/permissions"
import { db } from "@/server/db"
import type { ResultHeader, Row } from "@/server/db"
import { requireAnyCapability, requireCapability } from "@/server/middleware/requireCapability"
import { validateJson, validateParams } from "@/server/middleware/validator"
import { listFeedObservations, syncAllnetRetailFeed } from "@/server/utils/allnet-watcher"
import { getRequestIp, recordAudit } from "@/server/utils/audit"
import { rethrowWithMessage } from "@/server/utils/error"
import { invalidateGameVersionPolicyCache } from "@/server/utils/permissions"
import { getVersionCatalog, invalidateVersionCatalogCache } from "@/server/utils/version-catalog"

const RETAIL_TIERS = ["legacy", "n-2", "n-1", "n-0", "upcoming"] as const
const ROM_REGIONS = ["JP", "INTL", "CN", "LEGACY"] as const

const upsertVersionSchema = z
	.object({
		game: z.enum(PERMISSION_GAME_KEYS),
		internalVersion: z.number().int().min(0).max(999),
		name: z.string().trim().min(1).max(128),
		retailTier: z.enum(RETAIL_TIERS).default("legacy"),
		primaryGameCode: z
			.string()
			.trim()
			.min(2)
			.max(16)
			.transform(s => s.toUpperCase()),
		jpMinRom: z.number().int().min(0).max(99999),
		jpMaxRom: z.number().int().min(0).max(99999),
		releasedAt: z
			.string()
			.regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format")
			.nullable()
			.optional(),
		isSupported: z.boolean().default(true),
		syncPrimaryRomRange: z.boolean().default(true)
	})
	.strict()
	.refine(d => d.jpMinRom <= d.jpMaxRom, {
		message: "Minimum ROM must be less than or equal to maximum ROM"
	})

const promoteReleaseSchema = z
	.object({
		game: z.enum(PERMISSION_GAME_KEYS),
		internalVersion: z.number().int().min(0).max(999),
		name: z.string().trim().min(1).max(128),
		primaryGameCode: z
			.string()
			.trim()
			.min(2)
			.max(16)
			.transform(s => s.toUpperCase()),
		jpMinRom: z.number().int().min(0).max(99999),
		jpMaxRom: z.number().int().min(0).max(99999),
		releasedAt: z
			.string()
			.regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format")
			.nullable()
			.optional(),
		isSupported: z.boolean().default(false),
		syncPolicyToNewN1: z.boolean().default(true)
	})
	.strict()
	.refine(d => d.jpMinRom <= d.jpMaxRom, {
		message: "Minimum ROM must be less than or equal to maximum ROM"
	})

const upsertRomRangeSchema = z
	.object({
		game: z.enum(PERMISSION_GAME_KEYS),
		gameCode: z
			.string()
			.trim()
			.min(2)
			.max(16)
			.transform(s => s.toUpperCase()),
		minRom: z.number().int().min(0).max(99999),
		maxRom: z.number().int().min(0).max(99999),
		internalVersion: z.number().int().min(0).max(999),
		region: z.enum(ROM_REGIONS),
		label: z.string().trim().max(128).nullable().optional()
	})
	.strict()
	.refine(d => d.minRom <= d.maxRom, {
		message: "minRom must be <= maxRom"
	})

const deleteRomRangeParamSchema = z.object({
	gameCode: z
		.string()
		.trim()
		.min(2)
		.max(16)
		.transform(s => s.toUpperCase()),
	minRom: z.coerce.number().int().min(0).max(99999)
})

const observationParamSchema = z.object({
	id: z.coerce.number().int().positive()
})

const observationStatusSchema = z
	.object({
		status: z.enum(["pending", "applied", "ignored"])
	})
	.strict()

const AdminVersionRoutes = new Hono()
	.get("/", requireAnyCapability(["policy.manage", "users.read"]), async c => {
		try {
			const [catalog, observations] = await Promise.all([getVersionCatalog(), listFeedObservations()])
			return c.json({
				...catalog,
				observations
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load version catalog", error)
		}
	})
	.post("/", requireCapability("policy.manage"), validateJson(upsertVersionSchema), async c => {
		try {
			const body = c.req.valid("json")
			const actorUserId = c.auth.userId
			const connection = await db.getConnection()
			try {
				await connection.beginTransaction()

				// Keep partial unique indexes on retail_tier ('n-0' / 'n-1') clean.
				if (body.retailTier === "n-0" || body.retailTier === "n-1") {
					await connection.execute<ResultHeader>(
						`UPDATE diana_game_versions
						SET retail_tier = 'legacy', updated_at = NOW()
						WHERE game = ? AND retail_tier = ? AND internal_version <> ?`,
						[body.game, body.retailTier, body.internalVersion]
					)
				}

				await connection.execute<ResultHeader>(
					`INSERT INTO diana_game_versions
						(game, internal_version, name, retail_tier, primary_game_code, jp_min_rom, jp_max_rom, released_at, is_supported, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
					ON CONFLICT (game, internal_version) DO UPDATE SET
						name = EXCLUDED.name,
						retail_tier = EXCLUDED.retail_tier,
						primary_game_code = EXCLUDED.primary_game_code,
						jp_min_rom = EXCLUDED.jp_min_rom,
						jp_max_rom = EXCLUDED.jp_max_rom,
						released_at = EXCLUDED.released_at,
						is_supported = EXCLUDED.is_supported,
						updated_at = NOW()`,
					[
						body.game,
						body.internalVersion,
						body.name,
						body.retailTier,
						body.primaryGameCode,
						body.jpMinRom,
						body.jpMaxRom,
						body.releasedAt ?? null,
						body.isSupported
					]
				)

				if (body.syncPrimaryRomRange) {
					const region =
						body.primaryGameCode === "SDBT" ||
						["SBXL", "SBZF", "SDBM", "SDCQ", "SDDK", "SDDZ", "SDEY"].includes(body.primaryGameCode)
							? "LEGACY"
							: "JP"
					await connection.execute<ResultHeader>(
						`INSERT INTO diana_game_rom_ranges
							(game_code, min_rom, max_rom, game, internal_version, region, label)
						VALUES (?, ?, ?, ?, ?, ?, ?)
						ON CONFLICT (game_code, min_rom) DO UPDATE SET
							max_rom = EXCLUDED.max_rom,
							game = EXCLUDED.game,
							internal_version = EXCLUDED.internal_version,
							region = EXCLUDED.region,
							label = EXCLUDED.label`,
						[
							body.primaryGameCode,
							body.jpMinRom,
							body.jpMaxRom,
							body.game,
							body.internalVersion,
							region,
							body.name
						]
					)
				}

				await recordAudit(connection, {
					actorUserId,
					action: "versions.upsert",
					resourceType: "version",
					resourceId: `${body.game}:v${body.internalVersion}`,
					detail: `${body.name} (${body.retailTier}, ${body.primaryGameCode} ${body.jpMinRom}-${body.jpMaxRom}, supported=${body.isSupported})`,
					ipAddress: getRequestIp(c)
				})

				await connection.commit()
			} catch (error) {
				await connection.rollback()
				throw error
			} finally {
				connection.release()
			}

			invalidateVersionCatalogCache()
			invalidateGameVersionPolicyCache(body.game)
			const catalog = await getVersionCatalog()
			return c.json({ success: true, catalog })
		} catch (error) {
			throw rethrowWithMessage("Failed to save game version", error)
		}
	})
	.post("/promote", requireCapability("policy.manage"), validateJson(promoteReleaseSchema), async c => {
		try {
			const body = c.req.valid("json")
			const actorUserId = c.auth.userId
			const connection = await db.getConnection()
			let newN1: { internalVersion: number; jpMaxRom: number; name: string } | null = null

			try {
				await connection.beginTransaction()

				// Demote existing n-1 -> n-2, then n-0 -> n-1.
				await connection.execute<ResultHeader>(
					`UPDATE diana_game_versions
					SET retail_tier = 'n-2', updated_at = NOW()
					WHERE game = ? AND retail_tier = 'n-1'`,
					[body.game]
				)

				const [prevN0Rows] = await connection.execute<
					({ internal_version: number; jp_max_rom: number; name: string } & Row)[]
				>(
					`SELECT internal_version, jp_max_rom, name
					FROM diana_game_versions
					WHERE game = ? AND retail_tier = 'n-0'
					LIMIT 1
					FOR UPDATE`,
					[body.game]
				)
				if (prevN0Rows[0] && Number(prevN0Rows[0].internal_version) !== body.internalVersion) {
					await connection.execute<ResultHeader>(
						`UPDATE diana_game_versions
						SET retail_tier = 'n-1', updated_at = NOW()
						WHERE game = ? AND internal_version = ?`,
						[body.game, Number(prevN0Rows[0].internal_version)]
					)
					newN1 = {
						internalVersion: Number(prevN0Rows[0].internal_version),
						jpMaxRom: Number(prevN0Rows[0].jp_max_rom),
						name: String(prevN0Rows[0].name)
					}
				} else if (prevN0Rows[0]) {
					// Promoting an already-n-0 row: keep existing n-1 untouched if any.
					await connection.execute<ResultHeader>(
						`UPDATE diana_game_versions
						SET retail_tier = 'legacy', updated_at = NOW()
						WHERE game = ? AND retail_tier = 'n-0' AND internal_version <> ?`,
						[body.game, body.internalVersion]
					)
				}

				await connection.execute<ResultHeader>(
					`INSERT INTO diana_game_versions
						(game, internal_version, name, retail_tier, primary_game_code, jp_min_rom, jp_max_rom, released_at, is_supported, updated_at)
					VALUES (?, ?, ?, 'n-0', ?, ?, ?, ?, ?, NOW())
					ON CONFLICT (game, internal_version) DO UPDATE SET
						name = EXCLUDED.name,
						retail_tier = 'n-0',
						primary_game_code = EXCLUDED.primary_game_code,
						jp_min_rom = EXCLUDED.jp_min_rom,
						jp_max_rom = EXCLUDED.jp_max_rom,
						released_at = EXCLUDED.released_at,
						is_supported = EXCLUDED.is_supported,
						updated_at = NOW()`,
					[
						body.game,
						body.internalVersion,
						body.name,
						body.primaryGameCode,
						body.jpMinRom,
						body.jpMaxRom,
						body.releasedAt ?? null,
						body.isSupported
					]
				)

				await connection.execute<ResultHeader>(
					`INSERT INTO diana_game_rom_ranges
						(game_code, min_rom, max_rom, game, internal_version, region, label)
					VALUES (?, ?, ?, ?, ?, 'JP', ?)
					ON CONFLICT (game_code, min_rom) DO UPDATE SET
						max_rom = EXCLUDED.max_rom,
						game = EXCLUDED.game,
						internal_version = EXCLUDED.internal_version,
						label = EXCLUDED.label`,
					[body.primaryGameCode, body.jpMinRom, body.jpMaxRom, body.game, body.internalVersion, body.name]
				)

				if (body.syncPolicyToNewN1 && newN1) {
					await connection.execute<ResultHeader>(
						`INSERT INTO diana_game_version_policy
							(game, public_max_internal_version, public_max_rom_version, enforce_web_gate, enforce_cabinet_gate, updated_by, updated_at)
						VALUES (?, ?, ?, TRUE, TRUE, ?, NOW())
						ON CONFLICT (game) DO UPDATE SET
							public_max_internal_version = EXCLUDED.public_max_internal_version,
							public_max_rom_version = EXCLUDED.public_max_rom_version,
							updated_by = EXCLUDED.updated_by,
							updated_at = NOW()`,
						[body.game, newN1.internalVersion, newN1.jpMaxRom, actorUserId]
					)
				}

				// Mark any matching pending feed observations as applied.
				await connection.execute<ResultHeader>(
					`UPDATE diana_version_feed_observations
					SET status = 'applied', resolved_by = ?, resolved_at = NOW()
					WHERE game = ? AND status = 'pending' AND observed_rom <= ?`,
					[actorUserId, body.game, body.jpMaxRom]
				)

				await recordAudit(connection, {
					actorUserId,
					action: "versions.promote_n0",
					resourceType: "version",
					resourceId: `${body.game}:v${body.internalVersion}`,
					detail: `Promoted ${body.name} (${body.jpMinRom}-${body.jpMaxRom}) to n-0${newN1 ? `; shifted ${newN1.name} (v${newN1.internalVersion}, ROM <= ${newN1.jpMaxRom}) to n-1` : ""}`,
					ipAddress: getRequestIp(c)
				})

				await connection.commit()
			} catch (error) {
				await connection.rollback()
				throw error
			} finally {
				connection.release()
			}

			invalidateVersionCatalogCache()
			invalidateGameVersionPolicyCache(body.game)
			const [catalog, observations] = await Promise.all([getVersionCatalog(), listFeedObservations()])
			return c.json({ success: true, newN1, catalog, observations })
		} catch (error) {
			throw rethrowWithMessage("Failed to promote retail release", error)
		}
	})
	.post("/ranges", requireCapability("policy.manage"), validateJson(upsertRomRangeSchema), async c => {
		try {
			const body = c.req.valid("json")
			const actorUserId = c.auth.userId
			const connection = await db.getConnection()
			try {
				await connection.beginTransaction()

				const [verCheck] = await connection.execute<({ internal_version: number } & Row)[]>(
					`SELECT internal_version
					FROM diana_game_versions
					WHERE game = ? AND internal_version = ?
					LIMIT 1`,
					[body.game, body.internalVersion]
				)
				if (!verCheck[0]) {
					throw new HTTPException(400, {
						message: `Version v${body.internalVersion} does not exist in diana_game_versions for ${body.game}`
					})
				}

				await connection.execute<ResultHeader>(
					`INSERT INTO diana_game_rom_ranges
						(game_code, min_rom, max_rom, game, internal_version, region, label)
					VALUES (?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT (game_code, min_rom) DO UPDATE SET
						max_rom = EXCLUDED.max_rom,
						game = EXCLUDED.game,
						internal_version = EXCLUDED.internal_version,
						region = EXCLUDED.region,
						label = EXCLUDED.label`,
					[
						body.gameCode,
						body.minRom,
						body.maxRom,
						body.game,
						body.internalVersion,
						body.region,
						body.label ?? null
					]
				)

				await recordAudit(connection, {
					actorUserId,
					action: "versions.range_upsert",
					resourceType: "version",
					resourceId: `${body.gameCode}:${body.minRom}-${body.maxRom}`,
					detail: `${body.game} v${body.internalVersion} (${body.region})`,
					ipAddress: getRequestIp(c)
				})

				await connection.commit()
			} catch (error) {
				await connection.rollback()
				throw error
			} finally {
				connection.release()
			}

			invalidateVersionCatalogCache()
			const catalog = await getVersionCatalog()
			return c.json({ success: true, catalog })
		} catch (error) {
			throw rethrowWithMessage("Failed to save ROM range", error)
		}
	})
	.delete(
		"/ranges/:gameCode/:minRom",
		requireCapability("policy.manage"),
		validateParams(deleteRomRangeParamSchema),
		async c => {
			try {
				const { gameCode, minRom } = c.req.valid("param")
				const actorUserId = c.auth.userId
				const connection = await db.getConnection()
				try {
					await connection.beginTransaction()
					await connection.execute<ResultHeader>(
						`DELETE FROM diana_game_rom_ranges
						WHERE game_code = ? AND min_rom = ?`,
						[gameCode, minRom]
					)
					await recordAudit(connection, {
						actorUserId,
						action: "versions.range_delete",
						resourceType: "version",
						resourceId: `${gameCode}:${minRom}`,
						detail: `Deleted ROM range ${gameCode} min ${minRom}`,
						ipAddress: getRequestIp(c)
					})
					await connection.commit()
				} catch (error) {
					await connection.rollback()
					throw error
				} finally {
					connection.release()
				}

				invalidateVersionCatalogCache()
				const catalog = await getVersionCatalog()
				return c.json({ success: true, catalog })
			} catch (error) {
				throw rethrowWithMessage("Failed to delete ROM range", error)
			}
		}
	)
	.post("/sync-allnet", requireCapability("policy.manage"), async c => {
		try {
			const result = await syncAllnetRetailFeed()
			return c.json(result)
		} catch (error) {
			throw rethrowWithMessage("Failed to check ALL.Net retail version page", error)
		}
	})
	.patch(
		"/observations/:id",
		requireCapability("policy.manage"),
		validateParams(observationParamSchema),
		validateJson(observationStatusSchema),
		async c => {
			try {
				const { id } = c.req.valid("param")
				const { status } = c.req.valid("json")
				const actorUserId = c.auth.userId
				const resolvedBy = status === "pending" ? null : actorUserId

				await db.execute<ResultHeader>(
					`UPDATE diana_version_feed_observations
					SET status = ?,
						resolved_by = ?,
						resolved_at = CASE WHEN ? = 'pending' THEN NULL ELSE NOW() END
					WHERE id = ?`,
					[status, resolvedBy, status, id]
				)

				const observations = await listFeedObservations()
				return c.json({ success: true, observations })
			} catch (error) {
				throw rethrowWithMessage("Failed to update feed observation", error)
			}
		}
	)

export { AdminVersionRoutes }
