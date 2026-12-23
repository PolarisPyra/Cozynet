import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { db } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { rethrowWithMessage } from "@/server/utils/error"
import { DB } from "@/app/shared/types"
import type { ResultHeader, Row } from "@/server/db"

const INT32_MAX = 2_147_483_647
const MAX_TEAMS = 500
// eslint-disable-next-line no-control-regex
const NO_CONTROL_CHARS_RE = /^[^\x00-\x1F\x7F]+$/

const ChunithmTeamsRoutes = new Hono()

	.get("teams", async c => {
		try {
			const [results] = await db.execute<(Pick<DB.ChuniProfileTeam, "id" | "teamName" | "teamPoint"> & Row)[]>(
				`SELECT id, "teamName", "teamPoint" FROM chuni_profile_team ORDER BY id ASC LIMIT ?`,
				[MAX_TEAMS]
			)
			return c.json(results)
		} catch (error) {
			throw rethrowWithMessage("Failed to get teams", error)
		}
	})

	.post(
		"updateteam",
		validateJson(
			z.object({
				teamId: z.number().int().positive().max(INT32_MAX)
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const { teamId } = c.req.valid("json")

				const version = versions.chunithm_version

				const [teams] = await db.execute<Row[]>("SELECT id FROM chuni_profile_team WHERE id = ?", [teamId])
				if (teams.length === 0) {
					throw new HTTPException(404, { message: "Team not found" })
				}

				const [result] = await db.execute<ResultHeader>(
					`
                UPDATE
                chuni_profile_data
                SET "teamId" = ?
                WHERE "user" = ?
                AND version = ?`,
					[teamId, userId, version]
				)
				return c.json(result)
			} catch (error) {
				throw rethrowWithMessage("Failed to update team", error)
			}
		}
	)

	.post(
		"addteam",
		validateJson(
			z.object({
				teamName: z
					.string()
					.trim()
					.min(1)
					.max(32)
					.regex(NO_CONTROL_CHARS_RE, "Team name contains invalid characters")
			})
		),
		async c => {
			try {
				const { teamName } = c.req.valid("json")

				const [countRows] = await db.execute<({ count: number } & Row)[]>(
					`SELECT COUNT(*) AS count FROM chuni_profile_team`
				)
				if ((countRows[0]?.count ?? 0) >= MAX_TEAMS) {
					throw new HTTPException(400, { message: "Maximum number of teams reached" })
				}

				const [existingTeam] = await db.execute<Row[]>(
					`SELECT id FROM chuni_profile_team WHERE LOWER("teamName") = LOWER(?)`,
					[teamName]
				)

				if (existingTeam.length > 0) {
					throw new HTTPException(409, { message: "Team already exists" })
				}

				const [insert] = await db.execute<ResultHeader>(`INSERT INTO chuni_profile_team ("teamName") VALUES (?)`, [
					teamName
				])

				return c.json(insert)
			} catch (error) {
				if (typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505") {
					throw new HTTPException(409, { message: "Team already exists" })
				}
				throw rethrowWithMessage("Failed to add team", error)
			}
		}
	)

export { ChunithmTeamsRoutes }
