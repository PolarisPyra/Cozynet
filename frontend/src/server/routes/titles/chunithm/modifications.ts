import { Hono } from "hono"
import { z } from "zod"

import { validateJson } from "@/server/middleware/validator"
import { rethrowWithMessage } from "@/server/utils/error"
import { setChuniUserOption } from "@/server/utils/user-options"

const ToggleValueSchema = z
	.object({
		value: z.union([z.literal(0), z.literal(1)])
	})
	.strict()

const ChunithmModsRoutes = new Hono()

	.post("songs/unlock", validateJson(ToggleValueSchema), async c => {
		try {
			const { userId } = c.payload
			const { value } = c.req.valid("json")

			await setChuniUserOption(userId, "unlock_all_songs", value === 1)

			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update song unlock setting", error)
		}
	})

	.post("songs/lock", validateJson(ToggleValueSchema), async c => {
		try {
			const { userId } = c.payload
			const { value } = c.req.valid("json")

			await setChuniUserOption(userId, "unlock_all_songs", value === 1)

			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update song lock setting", error)
		}
	})

	.post("tickets/unlimited", validateJson(ToggleValueSchema), async c => {
		try {
			const { userId } = c.payload
			const { value } = c.req.valid("json")

			await setChuniUserOption(userId, "max_tickets", value === 1)

			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update ticket setting", error)
		}
	})

	.post("tickets/limited", validateJson(ToggleValueSchema), async c => {
		try {
			const { userId } = c.payload
			const { value } = c.req.valid("json")

			await setChuniUserOption(userId, "max_tickets", value === 1)

			return c.json({ success: true })
		} catch (error) {
			throw rethrowWithMessage("Failed to update ticket setting", error)
		}
	})

export { ChunithmModsRoutes }
