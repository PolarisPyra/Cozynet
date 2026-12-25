import { Hono } from "hono"

import { db } from "@/server/db"
import { STATIC_TTL_MS, cached, cachedUserJsonResponse } from "@/server/utils/cache"
import { hasGameVersionWebAccess, isVersionAllowedForWeb } from "@/server/utils/permissions"
import { rethrowWithMessage } from "@/server/utils/error"
import type { DB } from "@/app/shared/types"
import type { Row } from "@/server/db"

type StaticCardRow = Omit<DB.OngekiStaticCards, "id">

const getStaticOngekiCardsMap = (version: number, allowed: boolean): Promise<Map<number, StaticCardRow>> =>
	cached(`static_ongeki_cards:${version}:${allowed}`, STATIC_TTL_MS, async () => {
		const [rows] = await db.execute<(StaticCardRow & Row)[]>(
			`SELECT DISTINCT ON (sc."cardId")
				sc.version,
				sc."cardId",
				sc.name,
				sc."charaId",
				sc."nickName",
				sc.school,
				sc.attribute,
				sc.gakunen,
				sc.rarity,
				sc."levelParam",
				sc."skillId",
				sc."choKaikaSkillId",
				sc."cardNumber",
				sc."imagePath",
				sc.opt
			FROM ongeki_static_cards sc
			LEFT JOIN ongeki_static_opt o ON sc.opt = o.id
			WHERE sc.version <= ?
				AND sc."imagePath" IS NOT NULL
				AND (?::boolean OR o."isEnable" = true OR o.name = 'A000' OR o.name IS NULL)
			ORDER BY sc."cardId", sc.version DESC`,
			[version, allowed]
		)
		const map = new Map<number, StaticCardRow>()
		for (const row of rows) map.set(row.cardId, row)
		return map
	})

const CARDS_TTL_MS = 15 * 1000

const OngekiCardsRoutes = new Hono().get("/", async c => {
	try {
		const { userId, versions } = c.payload
		const version = versions.ongeki_version
		if (typeof version !== "number" || version < 0 || !(await isVersionAllowedForWeb(userId, "ongeki", version))) {
			return c.json({ cards: [] })
		}

		const allowed = await hasGameVersionWebAccess(userId, "ongeki", version)

		return await cachedUserJsonResponse(c, `ongeki_cards:${userId}:${version}:${allowed}`, CARDS_TTL_MS, async () => {
			const [staticMap, [userCards]] = await Promise.all([
				getStaticOngekiCardsMap(version, allowed),
				db.execute<(DB.OngekiUserCard & Row)[]>(
					`SELECT
						uc.id,
						uc."user",
						uc."cardId",
						uc."digitalStock",
						uc."analogStock",
						uc.level,
						uc."maxLevel",
						uc.exp,
						uc."printCount",
						uc."useCount",
						uc."isNew",
						uc."kaikaDate",
						uc."choKaikaDate",
						uc."skillId",
						uc."isAcquired",
						uc.created
					FROM ongeki_user_card uc
					WHERE uc."user" = ?
						AND (uc."isAcquired" = true OR uc."digitalStock" > 0 OR uc."analogStock" > 0)
					ORDER BY uc."cardId" DESC`,
					[userId]
				)
			])

			const cards = []
			for (const uc of userCards) {
				if (uc.cardId == null) continue
				const sc = staticMap.get(uc.cardId)
				if (!sc) continue
				cards.push({ ...uc, ...sc, id: uc.id })
			}

			return { cards }
		})
	} catch (error) {
		throw rethrowWithMessage("Failed to fetch Ongeki cards", error)
	}
})

export { OngekiCardsRoutes }
