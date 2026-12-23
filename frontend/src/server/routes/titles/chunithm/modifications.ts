import { Hono } from "hono"
import { z } from "zod"

import db from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { rethrowWithMessage } from "@/server/utils/error"
import { DaphnisUserOptionKey } from "@/app/shared/types"
import type { ResultHeader } from "@/server/db"

const ToggleValueSchema = z.object({
	value: z.union([z.literal(0), z.literal(1)])
})

const upsertUserOption = (userId: number, key: DaphnisUserOptionKey, value: 0 | 1) =>
	db.execute<ResultHeader>(
		`INSERT INTO cozynet_user_option ("user", "key", value)
		VALUES (?, ?, ?)
		ON CONFLICT ("user", "key") DO UPDATE SET value = EXCLUDED.value`,
		[userId, key, value]
	)

const ChunithmModsRoutes = new Hono()

	.post("songs/unlock", validateJson(ToggleValueSchema), async c => {
		try {
			const { userId } = c.payload
			const { value } = c.req.valid("json")

			await upsertUserOption(userId, DaphnisUserOptionKey.UnlockAllSongs, value)

			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update song unlock setting", error)
		}
	})

	.post("songs/lock", validateJson(ToggleValueSchema), async c => {
		try {
			const { userId } = c.payload
			const { value } = c.req.valid("json")

			await upsertUserOption(userId, DaphnisUserOptionKey.UnlockAllSongs, value)

			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update song lock setting", error)
		}
	})

	.post("tickets/unlimited", validateJson(ToggleValueSchema), async c => {
		try {
			const { userId } = c.payload
			const { value } = c.req.valid("json")

			await upsertUserOption(userId, DaphnisUserOptionKey.MaxTickets, value)

			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update ticket setting", error)
		}
	})

	.post("tickets/limited", validateJson(ToggleValueSchema), async c => {
		try {
			const { userId } = c.payload
			const { value } = c.req.valid("json")

			await upsertUserOption(userId, DaphnisUserOptionKey.MaxTickets, value)

			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update ticket setting", error)
		}
	})
export { ChunithmModsRoutes }
