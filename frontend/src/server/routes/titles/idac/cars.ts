import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { db } from "@/server/db"
import type { ResultHeader, Row } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { cached, cachedJsonResponse, STATIC_TTL_MS } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"

import { resolveIdacContext } from "./static-version"

interface OwnedCarRow {
	id: number
	car_id: number | null
	style_car_id: number | null
	color: number | null
	tune_level: number
	tune_point: number | null
	infinity_tune: number
	online_vs_win: number
	car_mileage: number
	use_count: number
	story_use_count: number
	timetrial_use_count: number
	vs_use_count: number
	net_vs_use_count: number
	theory_use_count: number
	equip_parts_count: number
	total_car_parts_count: number
	color_stock_list: string | null
	parts_stock_list: string | null
	parts_set_equip_list: string | null
	pickup_seq: number
	purchase_seq: number
	carName: string | null
	shortName: string | null
	makerId: number | null
	makerName: string | null
	imagePath: string | null
	colorName: string | null
}

interface CatalogCarRow {
	carId: number
	makerId: number
	makerName: string | null
	name: string
	shortName: string
	imagePath: string | null
	colorCount: number
	partCount: number
}

interface CarColorRow {
	colorNumber: number
	category: string
	colorId: number
	name: string
}

interface CarPartRow {
	partId: number
	name: string
	isSet: boolean
	categoryId: number | null
	makerId: number
	categoryName: string | null
	makerName: string | null
	makerImagePath: string | null
}

const getValidIdacCarIds = (staticVersion: number): Promise<Set<number>> =>
	cached(`idac:cars:valid-ids:${staticVersion}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<({ carId: number } & Row)[]>(
			`SELECT "carId" FROM cozynet_static_idac_car WHERE version = ?`,
			[staticVersion]
		)
		return new Set<number>(rows.map(r => Number(r.carId)))
	})

const IdacCarsRoutes = new Hono()
	.get("/garage", async c => {
		try {
			const { userId, versions } = c.payload
			const { userVersion, staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			const staticParam = staticVersion ?? -1

			if (userVersion === null) {
				return c.json({
					hasProfile: false,
					staticVersion,
					activeStyleCarId: null as number | null,
					cars: [] as OwnedCarRow[]
				})
			}

			const [[profileRows], [cars]] = await Promise.all([
				db.execute<({ use_style_car_id: number | null } & Row)[]>(
					`SELECT use_style_car_id FROM idac_profile WHERE "user" = ? AND version = ? LIMIT 1`,
					[userId, userVersion]
				),
				db.execute<(OwnedCarRow & Row)[]>(
					`SELECT
						uc.id, uc.car_id, uc.style_car_id, uc.color,
						uc.tune_level, uc.tune_point, uc.infinity_tune,
						uc.online_vs_win, uc.car_mileage, uc.use_count,
						uc.story_use_count, uc.timetrial_use_count, uc.vs_use_count,
						uc.net_vs_use_count, uc.theory_use_count,
						uc.equip_parts_count, uc.total_car_parts_count,
						uc.color_stock_list, uc.parts_stock_list, uc.parts_set_equip_list,
						uc.pickup_seq, uc.purchase_seq,
						c.name AS "carName", c."shortName", c."makerId", c."makerName", c."imagePath",
						cc.name AS "colorName"
					FROM idac_user_car uc
					LEFT JOIN cozynet_static_idac_car c
						ON c.version = ? AND c."carId" = (uc.style_car_id & 65535)
					LEFT JOIN cozynet_static_idac_car_color cc
						ON cc.version = ? AND cc."carId" = (uc.style_car_id & 65535) AND cc."colorNumber" = uc.color
					WHERE uc."user" = ? AND uc.version = ?
					ORDER BY uc.pickup_seq ASC, uc.purchase_seq ASC, uc.id ASC`,
					[staticParam, staticParam, userId, userVersion]
				)
			])

			return c.json({
				hasProfile: profileRows.length > 0,
				staticVersion,
				activeStyleCarId: profileRows[0]?.use_style_car_id ?? null,
				cars
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D garage", error)
		}
	})
	.get("/catalog", async c => {
		try {
			const { userId, versions } = c.payload
			const { staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (staticVersion === null) {
				return c.json({ staticVersion: null, cars: [] as CatalogCarRow[] })
			}

			return await cachedJsonResponse(c, `idac:cars:catalog:${staticVersion}`, STATIC_TTL_MS, async () => {
				const [cars] = await db.execute<(CatalogCarRow & Row)[]>(
					`SELECT
						c."carId",
						c."makerId",
						c."makerName",
						c.name,
						c."shortName",
						c."imagePath",
						COALESCE(col.cnt, 0)::int AS "colorCount",
						COALESCE(prt.cnt, 0)::int AS "partCount"
					FROM cozynet_static_idac_car c
					LEFT JOIN (
						SELECT "carId", COUNT(*)::int AS cnt
						FROM cozynet_static_idac_car_color
						WHERE version = ?
						GROUP BY "carId"
					) col ON col."carId" = c."carId"
					LEFT JOIN (
						SELECT "carId", COUNT(*)::int AS cnt
						FROM cozynet_static_idac_car_part
						WHERE version = ?
						GROUP BY "carId"
					) prt ON prt."carId" = c."carId"
					WHERE c.version = ?
					ORDER BY c."makerId" ASC, c."carId" ASC`,
					[staticVersion, staticVersion, staticVersion]
				)

				return {
					staticVersion,
					cars
				}
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D car catalog", error)
		}
	})
	.get("/:carId/details", async c => {
		try {
			const carId = Number(c.req.param("carId"))
			if (!Number.isInteger(carId) || carId <= 0) {
				throw new HTTPException(400, { message: "Invalid car ID" })
			}

			const { userId, versions } = c.payload
			const { staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (staticVersion === null) {
				return c.json({
					staticVersion: null,
					car: null,
					colors: [] as CarColorRow[],
					parts: [] as CarPartRow[]
				})
			}

			const validCarIds = await getValidIdacCarIds(staticVersion)
			if (!validCarIds.has(carId)) {
				return c.json({
					staticVersion,
					car: null,
					colors: [] as CarColorRow[],
					parts: [] as CarPartRow[]
				})
			}

			return await cachedJsonResponse(
				c,
				`idac:car:details:${staticVersion}:${carId}`,
				STATIC_TTL_MS,
				async () => {
					const [[carRows], [colors], [parts]] = await Promise.all([
						db.execute<
							({
								carId: number
								makerId: number
								makerName: string | null
								name: string
								shortName: string
								imagePath: string | null
							} & Row)[]
						>(
							`SELECT "carId", "makerId", "makerName", name, "shortName", "imagePath"
							FROM cozynet_static_idac_car
							WHERE version = ? AND "carId" = ?
							LIMIT 1`,
							[staticVersion, carId]
						),
						db.execute<(CarColorRow & Row)[]>(
							`SELECT "colorNumber", category, "colorId", name
							FROM cozynet_static_idac_car_color
							WHERE version = ? AND "carId" = ?
							ORDER BY category ASC, "colorNumber" ASC`,
							[staticVersion, carId]
						),
						db.execute<(CarPartRow & Row)[]>(
							`SELECT
								p."partId", p.name, p."isSet", p."categoryId", p."makerId",
								pc.name AS "categoryName",
								pm.name AS "makerName",
								pm."imagePath" AS "makerImagePath"
							FROM cozynet_static_idac_car_part p
							LEFT JOIN cozynet_static_idac_item pc
								ON pc.version = ? AND pc.category = 'part_category' AND pc."itemId" = p."categoryId"
							LEFT JOIN cozynet_static_idac_item pm
								ON pm.version = ? AND pm.category = 'parts_maker' AND pm."itemId" = p."makerId"
							WHERE p.version = ? AND p."carId" = ?
							ORDER BY p."isSet" DESC, p."categoryId" ASC NULLS LAST, p."partId" ASC`,
							[staticVersion, staticVersion, staticVersion, carId]
						)
					])

					return {
						staticVersion,
						car: carRows[0] ?? null,
						colors,
						parts
					}
				}
			)
		} catch (error) {
			if (error instanceof HTTPException) throw error
			throw rethrowWithMessage("Failed to load car details", error)
		}
	})
	.post(
		"/select",
		validateJson(
			z.object({
				styleCarId: z.number().int().positive()
			})
		),
		async c => {
			try {
				const { userId, versions } = c.payload
				const { userVersion } = await resolveIdacContext(userId, versions.idac_version)
				if (userVersion === null) {
					throw new HTTPException(404, { message: "Initial D profile not found" })
				}

				const { styleCarId } = c.req.valid("json")
				const [ownedRows] = await db.execute<({ car_id: number | null; style_car_id: number } & Row)[]>(
					`SELECT car_id, style_car_id
					FROM idac_user_car
					WHERE "user" = ? AND version = ? AND style_car_id = ?
					LIMIT 1`,
					[userId, userVersion, styleCarId]
				)
				const owned = ownedRows[0]
				if (!owned) {
					throw new HTTPException(404, { message: "Car not found in your garage" })
				}

				const baseCarId = owned.car_id ?? (owned.style_car_id & 65535)
				const [result] = await db.execute<ResultHeader>(
					`UPDATE idac_profile
					SET use_car_id = ?, use_style_car_id = ?
					WHERE "user" = ? AND version = ?`,
					[baseCarId, owned.style_car_id, userId, userVersion]
				)
				if (result.affectedRows === 0) {
					throw new HTTPException(404, { message: "Initial D profile not found" })
				}

				return c.json({ ok: true, styleCarId: owned.style_car_id })
			} catch (error) {
				if (error instanceof HTTPException) throw error
				throw rethrowWithMessage("Failed to select active car", error)
			}
		}
	)

export { IdacCarsRoutes }
