import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

import { db } from "@/server/db"
import type { ResultHeader, Row } from "@/server/db"
import { validateJson } from "@/server/middleware/validator"
import { cached, STATIC_TTL_MS } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"

import { resolveIdacContext } from "./static-version"

interface StaticTitleItem {
	titleId: number
	name: string
	explainText: string
	imagePath: string | null
}

interface StaticMusicItem {
	musicId: number
	rewardId: number | null
	title: string
	artist: string
	imagePath: string | null
}

interface StaticGenericItem {
	category: string
	itemId: number
	name: string | null
	imagePath: string | null
}

interface StaticAvatarItem {
	category: string
	itemId: number
	name: string
	rarity: string
	imagePath: string | null
}

interface StaticUserboxCatalog {
	titles: StaticTitleItem[]
	music: StaticMusicItem[]
	items: Record<string, { itemId: number; name: string | null; imagePath: string | null }[]>
	avatars: Record<string, { itemId: number; name: string; rarity: string; imagePath: string | null }[]>
}

const getStaticUserboxCatalog = (staticVersion: number): Promise<StaticUserboxCatalog> =>
	cached(`idac:userbox:static:${staticVersion}`, STATIC_TTL_MS, async () => {
		const [[titles], [music], [itemRows], [avatarRows]] = await Promise.all([
			db.execute<(StaticTitleItem & Row)[]>(
				`SELECT "titleId", name, "explainText", "imagePath"
				FROM cozynet_static_idac_title
				WHERE version = ?
				ORDER BY "titleId" ASC`,
				[staticVersion]
			),
			db.execute<(StaticMusicItem & Row)[]>(
				`SELECT "musicId", "rewardId", title, artist, "imagePath"
				FROM cozynet_static_idac_music
				WHERE version = ?
				ORDER BY "musicId" ASC`,
				[staticVersion]
			),
			db.execute<(StaticGenericItem & Row)[]>(
				`SELECT category, "itemId", name, "imagePath"
				FROM cozynet_static_idac_item
				WHERE version = ?
					AND category IN (
						'papercup', 'tachometer', 'aura', 'aura_color',
						'start_menu_bg', 'keyholder', 'stamp'
					)
				ORDER BY category ASC, "itemId" ASC`,
				[staticVersion]
			),
			db.execute<(StaticAvatarItem & Row)[]>(
				`SELECT category, "itemId", name, rarity, "imagePath"
				FROM cozynet_static_idac_avatar
				WHERE version = ?
				ORDER BY category ASC, "itemId" ASC`,
				[staticVersion]
			)
		])

		const items: StaticUserboxCatalog["items"] = {
			papercup: [],
			tachometer: [],
			aura: [],
			aura_color: [],
			start_menu_bg: [],
			keyholder: [],
			stamp: []
		}
		for (const row of itemRows) {
			if (!items[row.category]) items[row.category] = []
			items[row.category].push({
				itemId: row.itemId,
				name: row.name,
				imagePath: row.imagePath
			})
		}

		const avatars: StaticUserboxCatalog["avatars"] = {}
		for (const row of avatarRows) {
			if (!avatars[row.category]) avatars[row.category] = []
			avatars[row.category].push({
				itemId: row.itemId,
				name: row.name,
				rarity: row.rarity,
				imagePath: row.imagePath
			})
		}

		return { titles, music, items, avatars }
	})

interface ProfileEquippedRow {
	username: string | null
	mytitle_id: number
	papercup_id: number
	tachometer_id: number
	aura_id: number
	aura_color_id: number
	aura_line_id: number
	bgm_id: number
	keyholder_id: number
	start_menu_bg_id: number
	stamp_key_assign_0: number | null
	stamp_key_assign_1: number | null
	stamp_key_assign_2: number | null
	stamp_key_assign_3: number | null
}

interface AvatarEquippedRow {
	sex: number | null
	face: number | null
	eye: number | null
	mouth: number | null
	hair: number | null
	glasses: number | null
	face_accessory: number | null
	body: number | null
	body_accessory: number | null
	behind: number | null
	bg: number | null
	effect: number | null
	special: number | null
}

interface StockRow {
	mytitle_list: string | null
	papercup_list: string | null
	tachometer_list: string | null
	aura_list: string | null
	aura_color_list: string | null
	aura_line_list: string | null
	bgm_list: string | null
	keyholder_list: string | null
	start_menu_bg_list: string | null
	stamp_list: string | null
	avatar_face_list: string | null
	avatar_eye_list: string | null
	avatar_mouth_list: string | null
	avatar_hair_list: string | null
	avatar_glasses_list: string | null
	avatar_face_accessory_list: string | null
	avatar_body_list: string | null
	avatar_body_accessory_list: string | null
	avatar_behind_list: string | null
	avatar_bg_list: string | null
	avatar_effect_list: string | null
	avatar_special_list: string | null
}

const INT32_MAX = 2_147_483_647
const idInt = z.number().int().min(0).max(INT32_MAX)

const equipSchema = z.object({
	mytitle_id: idInt,
	papercup_id: idInt,
	tachometer_id: idInt,
	aura_id: idInt,
	aura_color_id: idInt,
	aura_line_id: z.number().int().min(0).max(10),
	bgm_id: idInt,
	keyholder_id: idInt,
	start_menu_bg_id: idInt,
	stamp_key_assign_0: idInt.nullable(),
	stamp_key_assign_1: idInt.nullable(),
	stamp_key_assign_2: idInt.nullable(),
	stamp_key_assign_3: idInt.nullable(),
	avatar: z
		.object({
			sex: z.number().int().min(0).max(2).nullable(),
			face: idInt.nullable(),
			eye: idInt.nullable(),
			mouth: idInt.nullable(),
			hair: idInt.nullable(),
			glasses: idInt.nullable(),
			face_accessory: idInt.nullable(),
			body: idInt.nullable(),
			body_accessory: idInt.nullable(),
			behind: idInt.nullable(),
			bg: idInt.nullable(),
			effect: idInt.nullable(),
			special: idInt.nullable()
		})
		.optional()
})

const validateIdacEquipAgainstCatalog = (body: z.infer<typeof equipSchema>, catalog: StaticUserboxCatalog) => {
	const checkIn = (value: number | null | undefined, validIds: Set<number>, label: string) => {
		if (value === null || value === undefined || value === 0 || validIds.size === 0) return
		if (!validIds.has(value)) {
			throw new HTTPException(400, { message: `Invalid ${label} ID` })
		}
	}

	checkIn(body.mytitle_id, new Set(catalog.titles.map(t => t.titleId)), "title")

	const bgmIds = new Set<number>()
	for (const m of catalog.music) {
		bgmIds.add(m.musicId)
		if (m.rewardId !== null) bgmIds.add(m.rewardId)
	}
	checkIn(body.bgm_id, bgmIds, "BGM")

	const itemSet = (cat: string) => new Set((catalog.items[cat] ?? []).map(i => i.itemId))
	checkIn(body.papercup_id, itemSet("papercup"), "papercup")
	checkIn(body.tachometer_id, itemSet("tachometer"), "tachometer")
	checkIn(body.aura_id, itemSet("aura"), "aura")
	checkIn(body.aura_color_id, itemSet("aura_color"), "aura color")
	checkIn(body.start_menu_bg_id, itemSet("start_menu_bg"), "start menu background")
	checkIn(body.keyholder_id, itemSet("keyholder"), "keyholder")

	const stamps = itemSet("stamp")
	checkIn(body.stamp_key_assign_0, stamps, "stamp")
	checkIn(body.stamp_key_assign_1, stamps, "stamp")
	checkIn(body.stamp_key_assign_2, stamps, "stamp")
	checkIn(body.stamp_key_assign_3, stamps, "stamp")

	if (body.avatar) {
		const avatarFields = [
			"face",
			"eye",
			"mouth",
			"hair",
			"glasses",
			"face_accessory",
			"body",
			"body_accessory",
			"behind",
			"bg",
			"effect",
			"special"
		] as const
		for (const field of avatarFields) {
			const entries = catalog.avatars[field] ?? []
			checkIn(body.avatar[field], new Set(entries.map(e => e.itemId)), `avatar ${field}`)
		}
	}
}

const EMPTY_USERBOX_CATALOG: StaticUserboxCatalog = {
	titles: [],
	music: [],
	items: {
		papercup: [],
		tachometer: [],
		aura: [],
		aura_color: [],
		start_menu_bg: [],
		keyholder: [],
		stamp: []
	},
	avatars: {}
}

const IdacUserboxRoutes = new Hono()
	.get("/", async c => {
		try {
			const { userId, versions } = c.payload
			const { userVersion, staticVersion } = await resolveIdacContext(userId, versions.idac_version)

			const catalog = staticVersion !== null ? await getStaticUserboxCatalog(staticVersion) : EMPTY_USERBOX_CATALOG

			if (userVersion === null) {
				return c.json({
					hasProfile: false,
					staticVersion,
					equipped: null as ProfileEquippedRow | null,
					avatar: null as AvatarEquippedRow | null,
					stock: null as StockRow | null,
					catalog
				})
			}

			const [[profileRows], [avatarRows], [stockRows]] = await Promise.all([
				db.execute<(ProfileEquippedRow & Row)[]>(
					`SELECT
						username,
						mytitle_id, papercup_id, tachometer_id,
						aura_id, aura_color_id, aura_line_id,
						bgm_id, keyholder_id, start_menu_bg_id,
						stamp_key_assign_0, stamp_key_assign_1, stamp_key_assign_2, stamp_key_assign_3
					FROM idac_profile
					WHERE "user" = ? AND version = ?
					LIMIT 1`,
					[userId, userVersion]
				),
				db.execute<(AvatarEquippedRow & Row)[]>(
					`SELECT
						sex, face, eye, mouth, hair, glasses, face_accessory,
						body, body_accessory, behind, bg, effect, special
					FROM idac_profile_avatar
					WHERE "user" = ?
					LIMIT 1`,
					[userId]
				),
				db.execute<(StockRow & Row)[]>(
					`SELECT
						mytitle_list, papercup_list, tachometer_list,
						aura_list, aura_color_list, aura_line_list,
						bgm_list, keyholder_list, start_menu_bg_list, stamp_list,
						avatar_face_list, avatar_eye_list, avatar_mouth_list, avatar_hair_list,
						avatar_glasses_list, avatar_face_accessory_list, avatar_body_list,
						avatar_body_accessory_list, avatar_behind_list, avatar_bg_list,
						avatar_effect_list, avatar_special_list
					FROM idac_profile_stock
					WHERE "user" = ? AND version = ?
					LIMIT 1`,
					[userId, userVersion]
				)
			])

			return c.json({
				hasProfile: profileRows.length > 0,
				staticVersion,
				equipped: profileRows[0] ?? null,
				avatar: avatarRows[0] ?? null,
				stock: stockRows[0] ?? null,
				catalog
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D userbox", error)
		}
	})
	.post("/equip", validateJson(equipSchema), async c => {
		const conn = await db.getConnection()
		try {
			const { userId, versions } = c.payload
			const { userVersion, staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (userVersion === null) {
				throw new HTTPException(404, { message: "Initial D profile not found" })
			}

			const body = c.req.valid("json")
			if (staticVersion !== null) {
				const catalog = await getStaticUserboxCatalog(staticVersion)
				validateIdacEquipAgainstCatalog(body, catalog)
			}
			await conn.beginTransaction()

			const [profileResult] = await conn.execute<ResultHeader>(
				`UPDATE idac_profile
				SET
					mytitle_id = ?,
					papercup_id = ?,
					tachometer_id = ?,
					aura_id = ?,
					aura_color_id = ?,
					aura_line_id = ?,
					bgm_id = ?,
					keyholder_id = ?,
					start_menu_bg_id = ?,
					stamp_key_assign_0 = ?,
					stamp_key_assign_1 = ?,
					stamp_key_assign_2 = ?,
					stamp_key_assign_3 = ?
				WHERE "user" = ? AND version = ?`,
				[
					body.mytitle_id,
					body.papercup_id,
					body.tachometer_id,
					body.aura_id,
					body.aura_color_id,
					body.aura_line_id,
					body.bgm_id,
					body.keyholder_id,
					body.start_menu_bg_id,
					body.stamp_key_assign_0,
					body.stamp_key_assign_1,
					body.stamp_key_assign_2,
					body.stamp_key_assign_3,
					userId,
					userVersion
				]
			)

			if (profileResult.affectedRows === 0) {
				throw new HTTPException(404, { message: "Initial D profile not found" })
			}

			if (body.avatar) {
				await conn.execute<ResultHeader>(
					`INSERT INTO idac_profile_avatar (
						"user", sex, face, eye, mouth, hair, glasses, face_accessory,
						body, body_accessory, behind, bg, effect, special
					)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT ("user") DO UPDATE SET
						sex = EXCLUDED.sex,
						face = EXCLUDED.face,
						eye = EXCLUDED.eye,
						mouth = EXCLUDED.mouth,
						hair = EXCLUDED.hair,
						glasses = EXCLUDED.glasses,
						face_accessory = EXCLUDED.face_accessory,
						body = EXCLUDED.body,
						body_accessory = EXCLUDED.body_accessory,
						behind = EXCLUDED.behind,
						bg = EXCLUDED.bg,
						effect = EXCLUDED.effect,
						special = EXCLUDED.special`,
					[
						userId,
						body.avatar.sex,
						body.avatar.face,
						body.avatar.eye,
						body.avatar.mouth,
						body.avatar.hair,
						body.avatar.glasses,
						body.avatar.face_accessory,
						body.avatar.body,
						body.avatar.body_accessory,
						body.avatar.behind,
						body.avatar.bg,
						body.avatar.effect,
						body.avatar.special
					]
				)
			}

			await conn.commit()
			return c.json({ ok: true })
		} catch (error) {
			await conn.rollback()
			if (error instanceof HTTPException) throw error
			throw rethrowWithMessage("Failed to update Initial D customization", error)
		} finally {
			conn.release()
		}
	})

export { IdacUserboxRoutes }
