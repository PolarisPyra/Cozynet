import { Hono } from "hono"
import { z } from "zod"

import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { requireCapability } from "@/server/middleware/requireCapability"
import { validateQuery } from "@/server/middleware/validator"
import { rethrowWithMessage } from "@/server/utils/error"

const auditQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(200).default(50),
	offset: z.coerce.number().int().min(0).max(100000).default(0),
	action: z.string().trim().max(64).optional(),
	targetUserId: z.coerce.number().int().positive().optional(),
	actorUserId: z.coerce.number().int().positive().optional()
})

type AuditLogRow = {
	id: number
	actor_user_id: number | null
	actorUsername: string | null
	target_user_id: number | null
	targetUsername: string | null
	action: string
	resource_type: string
	resource_id: string | null
	detail: string | null
	ip_address: string | null
	created_at: string
} & Row

const AdminAuditRoutes = new Hono().get(
	"/",
	requireCapability("audit.read"),
	validateQuery(auditQuerySchema),
	async c => {
		try {
			const { limit, offset, action, targetUserId, actorUserId } = c.req.valid("query")
			const actionFilter = action && action.length > 0 ? action : null
			const targetFilter = targetUserId ?? null
			const actorFilter = actorUserId ?? null

			const [[rows], [countRows]] = await Promise.all([
				db.execute<AuditLogRow[]>(
					`SELECT
						l.id,
						l.actor_user_id,
						actor.username AS "actorUsername",
						l.target_user_id,
						target.username AS "targetUsername",
						l.action,
						l.resource_type,
						l.resource_id,
						l.detail,
						l.ip_address,
						l.created_at
					FROM diana_audit_log l
					LEFT JOIN aime_user actor ON actor.id = l.actor_user_id
					LEFT JOIN aime_user target ON target.id = l.target_user_id
					WHERE (CAST(? AS TEXT) IS NULL OR l.action = ?)
					  AND (CAST(? AS INTEGER) IS NULL OR l.target_user_id = ?)
					  AND (CAST(? AS INTEGER) IS NULL OR l.actor_user_id = ?)
					ORDER BY l.created_at DESC, l.id DESC
					LIMIT ? OFFSET ?`,
					[actionFilter, actionFilter, targetFilter, targetFilter, actorFilter, actorFilter, limit, offset]
				),
				db.execute<({ total: number } & Row)[]>(
					`SELECT COUNT(*)::int AS total
					FROM diana_audit_log l
					WHERE (CAST(? AS TEXT) IS NULL OR l.action = ?)
					  AND (CAST(? AS INTEGER) IS NULL OR l.target_user_id = ?)
					  AND (CAST(? AS INTEGER) IS NULL OR l.actor_user_id = ?)`,
					[actionFilter, actionFilter, targetFilter, targetFilter, actorFilter, actorFilter]
				)
			])

			return c.json({
				entries: rows.map(row => ({
					id: Number(row.id),
					actorUserId: row.actor_user_id !== null && row.actor_user_id !== undefined ? Number(row.actor_user_id) : null,
					actorUsername: row.actorUsername ?? null,
					targetUserId:
						row.target_user_id !== null && row.target_user_id !== undefined ? Number(row.target_user_id) : null,
					targetUsername: row.targetUsername ?? null,
					action: String(row.action),
					resourceType: String(row.resource_type),
					resourceId: row.resource_id ?? null,
					detail: row.detail ?? null,
					ipAddress: row.ip_address ?? null,
					createdAt: String(row.created_at)
				})),
				total: Number(countRows[0]?.total ?? 0)
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load audit log", error)
		}
	}
)

export { AdminAuditRoutes }
