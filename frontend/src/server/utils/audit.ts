import type { Context } from "hono"

import { type Connection, type ResultHeader, db } from "@/server/db"

type QueryExecutor = Pick<Connection, "execute">

export interface AuditEntry {
	actorUserId: number | null
	targetUserId?: number | null
	action: string
	resourceType: string
	resourceId?: string | number | null
	detail?: string | null
	ipAddress?: string | null
}

export const getRequestIp = (c: Context): string | null => {
	const forwarded = c.req.header("x-forwarded-for")
	if (forwarded) {
		const first = forwarded.split(",")[0]?.trim()
		if (first) return first.slice(0, 64)
	}
	const realIp = c.req.header("x-real-ip")?.trim()
	if (realIp) return realIp.slice(0, 64)
	return null
}

export const recordAudit = async (conn: QueryExecutor = db, entry: AuditEntry): Promise<void> => {
	const resourceId =
		entry.resourceId === undefined || entry.resourceId === null ? null : String(entry.resourceId).slice(0, 64)
	const detail = entry.detail ? entry.detail.slice(0, 512) : null
	const ipAddress = entry.ipAddress ? entry.ipAddress.slice(0, 64) : null

	await conn.execute<ResultHeader>(
		`INSERT INTO diana_audit_log
			(actor_user_id, target_user_id, action, resource_type, resource_id, detail, ip_address)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		[
			entry.actorUserId,
			entry.targetUserId ?? null,
			entry.action.slice(0, 64),
			entry.resourceType.slice(0, 32),
			resourceId,
			detail,
			ipAddress
		]
	)
}
