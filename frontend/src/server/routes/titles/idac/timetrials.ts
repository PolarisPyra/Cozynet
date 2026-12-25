import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"

import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { rethrowWithMessage } from "@/server/utils/error"

import { resolveIdacContext } from "./static-version"

interface MyTimeTrialRow {
	id: number
	course_id: number
	baseCourseId: number
	style_car_id: number
	eval_id: number
	goal_time: number
	section_time_1: number | null
	section_time_2: number | null
	section_time_3: number | null
	section_time_4: number | null
	mission: number | null
	play_dt: string | null
	courseName: string | null
	courseShortName: string | null
	direction: string | null
	distance: string | null
	layout: string | null
	courseImagePath: string | null
	carName: string | null
	carShortName: string | null
	makerName: string | null
	carImagePath: string | null
	evalName: string | null
	evalImagePath: string | null
	runCounts: number | null
	skillLevelExp: number | null
}

interface SkillLevelRow {
	itemId: number
	name: string | null
	minValue: number | null
	imagePath: string | null
}

interface CourseSummaryRow {
	courseId: number
	name: string
	shortName: string
	direction: string
	distance: string
	layout: string
	sortOrder: number
	imagePath: string | null
	entryCount: number
	bestGoalTime: number | null
	bestUsername: string | null
	bestCarName: string | null
	myBestGoalTime: number | null
	myEvalName: string | null
	myEvalImagePath: string | null
}

interface LeaderboardEntryRow {
	userId: number
	username: string | null
	style_car_id: number
	course_id: number
	eval_id: number
	goal_time: number
	section_time_1: number | null
	section_time_2: number | null
	section_time_3: number | null
	section_time_4: number | null
	play_dt: string | null
	carName: string | null
	carShortName: string | null
	makerName: string | null
	carImagePath: string | null
	evalName: string | null
	evalImagePath: string | null
}

const resolveSkillLevel = (exp: number | null, levels: SkillLevelRow[]) => {
	if (exp === null || exp === undefined || levels.length === 0) return null
	let best: SkillLevelRow | null = null
	for (const level of levels) {
		const threshold = level.minValue ?? 0
		if (exp >= threshold) {
			best = level
		} else {
			break
		}
	}
	return best
}

const IdacTimeTrialsRoutes = new Hono()
	.get("/my", async c => {
		try {
			const { userId, versions } = c.payload
			const { userVersion, staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			const staticParam = staticVersion ?? -1

			if (userVersion === null) {
				return c.json({
					hasProfile: false,
					staticVersion,
					records: []
				})
			}

			const [[rows], [skillLevels]] = await Promise.all([
				db.execute<(MyTimeTrialRow & Row)[]>(
					`SELECT
						t.id, t.course_id,
						(t.course_id - (t.course_id & 1))::int AS "baseCourseId",
						t.style_car_id, t.eval_id, t.goal_time,
						t.section_time_1, t.section_time_2, t.section_time_3, t.section_time_4,
						t.mission, t.play_dt,
						co.name AS "courseName", co."shortName" AS "courseShortName",
						co.direction, co.distance, co.layout, co."imagePath" AS "courseImagePath",
						ca.name AS "carName", ca."shortName" AS "carShortName",
						ca."makerName", ca."imagePath" AS "carImagePath",
						ev.name AS "evalName", ev."imagePath" AS "evalImagePath",
						uc.run_counts AS "runCounts", uc.skill_level_exp AS "skillLevelExp"
					FROM idac_user_time_trial t
					LEFT JOIN cozynet_static_idac_course co
						ON co.version = ? AND co."courseId" = (t.course_id - (t.course_id & 1))
					LEFT JOIN cozynet_static_idac_car ca
						ON ca.version = ? AND ca."carId" = (t.style_car_id & 65535)
					LEFT JOIN cozynet_static_idac_item ev
						ON ev.version = ? AND ev.category = 'eval' AND ev."itemId" = t.eval_id
					LEFT JOIN idac_user_course uc
						ON uc."user" = t."user" AND uc.course_id = (t.course_id - (t.course_id & 1))
					WHERE t."user" = ? AND t.version = ?
					ORDER BY co."sortOrder" ASC NULLS LAST, t.course_id ASC, t.goal_time ASC`,
					[staticParam, staticParam, staticParam, userId, userVersion]
				),
				db.execute<(SkillLevelRow & Row)[]>(
					`SELECT "itemId", name, "minValue", "imagePath"
					FROM cozynet_static_idac_item
					WHERE version = ? AND category = 'skill_level'
					ORDER BY COALESCE("minValue", 0) ASC, "itemId" ASC`,
					[staticParam]
				)
			])

			return c.json({
				hasProfile: true,
				staticVersion,
				records: rows.map(row => {
					const skill = resolveSkillLevel(row.skillLevelExp, skillLevels)
					return {
						...row,
						skillLevelName: skill?.name ?? null,
						skillLevelImagePath: skill?.imagePath ?? null
					}
				})
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D time trials", error)
		}
	})
	.get("/courses", async c => {
		try {
			const { userId, versions } = c.payload
			const { userVersion, staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (staticVersion === null) {
				return c.json({
					staticVersion: null,
					effectiveVersion: userVersion,
					courses: [] as CourseSummaryRow[]
				})
			}
			const effectiveVersion = userVersion ?? staticVersion

			const [courses] = await db.execute<(CourseSummaryRow & Row)[]>(
				`SELECT
					co."courseId",
					co.name,
					co."shortName",
					co.direction,
					co.distance,
					co.layout,
					co."sortOrder",
					co."imagePath",
					COALESCE(stats.entry_count, 0)::int AS "entryCount",
					best.goal_time AS "bestGoalTime",
					best.username AS "bestUsername",
					best.car_name AS "bestCarName",
					mine.goal_time AS "myBestGoalTime",
					mine.eval_name AS "myEvalName",
					mine.eval_image_path AS "myEvalImagePath"
				FROM cozynet_static_idac_course co
				LEFT JOIN (
					SELECT
						(t.course_id - (t.course_id & 1)) AS base_course_id,
						COUNT(*)::int AS entry_count
					FROM idac_user_time_trial t
					WHERE t.version = ?
						AND NOT EXISTS (
							SELECT 1 FROM diana_user_restrictions r
							WHERE r."user" = t."user"
								AND r.revoked_at IS NULL
								AND (r.expires_at IS NULL OR r.expires_at > NOW())
								AND (r.scope = 'global' OR (r.scope = 'leaderboard' AND (r.game IS NULL OR r.game = 'idac')))
						)
					GROUP BY (t.course_id - (t.course_id & 1))
				) stats ON stats.base_course_id = co."courseId"
				LEFT JOIN LATERAL (
					SELECT
						t.goal_time,
						p.username,
						ca.name AS car_name
					FROM idac_user_time_trial t
					LEFT JOIN idac_profile p ON p."user" = t."user" AND p.version = t.version
					LEFT JOIN cozynet_static_idac_car ca
						ON ca.version = ? AND ca."carId" = (t.style_car_id & 65535)
					WHERE t.version = ? AND (t.course_id - (t.course_id & 1)) = co."courseId"
						AND NOT EXISTS (
							SELECT 1 FROM diana_user_restrictions r
							WHERE r."user" = t."user"
								AND r.revoked_at IS NULL
								AND (r.expires_at IS NULL OR r.expires_at > NOW())
								AND (r.scope = 'global' OR (r.scope = 'leaderboard' AND (r.game IS NULL OR r.game = 'idac')))
						)
					ORDER BY t.goal_time ASC
					LIMIT 1
				) best ON true
				LEFT JOIN LATERAL (
					SELECT
						t.goal_time,
						ev.name AS eval_name,
						ev."imagePath" AS eval_image_path
					FROM idac_user_time_trial t
					LEFT JOIN cozynet_static_idac_item ev
						ON ev.version = ? AND ev.category = 'eval' AND ev."itemId" = t.eval_id
					WHERE t."user" = ? AND t.version = ? AND (t.course_id - (t.course_id & 1)) = co."courseId"
					ORDER BY t.goal_time ASC
					LIMIT 1
				) mine ON true
				WHERE co.version = ?
				ORDER BY co."sortOrder" ASC, co."courseId" ASC`,
				[
					effectiveVersion,
					staticVersion,
					effectiveVersion,
					staticVersion,
					userId,
					effectiveVersion,
					staticVersion
				]
			)

			return c.json({
				staticVersion,
				effectiveVersion,
				courses
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D courses", error)
		}
	})
	.get("/leaderboard/:courseId", async c => {
		try {
			const courseId = Number(c.req.param("courseId"))
			if (!Number.isInteger(courseId) || courseId < 0) {
				throw new HTTPException(400, { message: "Invalid course ID" })
			}

			const { userId, versions } = c.payload
			const { userVersion, staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (staticVersion === null && userVersion === null) {
				return c.json({
					staticVersion: null,
					course: null,
					entries: [] as LeaderboardEntryRow[]
				})
			}
			const staticParam = staticVersion ?? -1
			const effectiveVersion = userVersion ?? staticParam
			const baseCourseId = courseId - (courseId & 1)

			const [[courseRows], [entries]] = await Promise.all([
				db.execute<
					({
						courseId: number
						name: string
						shortName: string
						direction: string
						distance: string
						layout: string
						imagePath: string | null
					} & Row)[]
				>(
					`SELECT "courseId", name, "shortName", direction, distance, layout, "imagePath"
					FROM cozynet_static_idac_course
					WHERE version = ? AND "courseId" = ?
					LIMIT 1`,
					[staticParam, baseCourseId]
				),
				db.execute<(LeaderboardEntryRow & Row)[]>(
					`SELECT
						t."user" AS "userId",
						p.username,
						t.style_car_id,
						t.course_id,
						t.eval_id,
						t.goal_time,
						t.section_time_1,
						t.section_time_2,
						t.section_time_3,
						t.section_time_4,
						t.play_dt,
						ca.name AS "carName",
						ca."shortName" AS "carShortName",
						ca."makerName",
						ca."imagePath" AS "carImagePath",
						ev.name AS "evalName",
						ev."imagePath" AS "evalImagePath"
					FROM idac_user_time_trial t
					LEFT JOIN idac_profile p ON p."user" = t."user" AND p.version = t.version
					LEFT JOIN cozynet_static_idac_car ca
						ON ca.version = ? AND ca."carId" = (t.style_car_id & 65535)
					LEFT JOIN cozynet_static_idac_item ev
						ON ev.version = ? AND ev.category = 'eval' AND ev."itemId" = t.eval_id
					WHERE t.version = ? AND (t.course_id - (t.course_id & 1)) = ?
						AND NOT EXISTS (
							SELECT 1 FROM diana_user_restrictions r
							WHERE r."user" = t."user"
								AND r.revoked_at IS NULL
								AND (r.expires_at IS NULL OR r.expires_at > NOW())
								AND (r.scope = 'global' OR (r.scope = 'leaderboard' AND (r.game IS NULL OR r.game = 'idac')))
						)
					ORDER BY t.goal_time ASC
					LIMIT 100`,
					[staticParam, staticParam, effectiveVersion, baseCourseId]
				)
			])

			return c.json({
				staticVersion,
				course: courseRows[0] ?? null,
				entries
			})
		} catch (error) {
			if (error instanceof HTTPException) throw error
			throw rethrowWithMessage("Failed to load course leaderboard", error)
		}
	})

export { IdacTimeTrialsRoutes }
