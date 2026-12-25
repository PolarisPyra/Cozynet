import { Hono } from "hono"

import { DB } from "@/app/shared/types"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { requireCapability } from "@/server/middleware/requireCapability"
import { rethrowWithMessage } from "@/server/utils/error"

const AimeCardRoute = new Hono()
	.get("/aime_card", requireCapability("users.read"), async c => {
		try {
			const [rows] = await db.execute<(DB.AimeCard & Row)[]>(
				`SELECT id, "user", access_code, primary_eamuse_card, idm, chip_id, created_date, last_login_date, is_locked, is_banned, memo
				FROM aime_card`
			)
			return c.json({ users: rows })
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch cards", error)
		}
	})
	.get("/aime_user", requireCapability("users.read"), async c => {
		try {
			const [rows] = await db.execute<(Omit<DB.AimeUser, "password"> & Row)[]>(
				`SELECT id, username, created_date, last_login_date, permissions
				FROM aime_user`
			)
			return c.json({ users: rows })
		} catch (error) {
			throw rethrowWithMessage("Failed to fetch users", error)
		}
	})

export { AimeCardRoute }
