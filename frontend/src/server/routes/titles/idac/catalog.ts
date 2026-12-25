import { Hono } from "hono"

import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cached, cachedJsonResponse, STATIC_TTL_MS } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"

import { resolveIdacContext } from "./static-version"

interface MusicRow {
	musicId: number
	rewardId: number | null
	title: string
	artist: string
	imagePath: string | null
}

interface ChapterRow {
	chapterId: number
	name: string
	imagePath: string | null
}

interface EpisodeRow {
	episodeId: number
	number: string
	name: string
}

interface TitleRow {
	titleId: number
	name: string
	explainText: string
	imagePath: string | null
}

interface CategoryCountRow {
	category: string
	count: number
}

interface GenericItemRow {
	category: string
	itemId: number
	name: string | null
	minValue: number | null
	imagePath: string | null
	rarity?: string
}

const getValidIdacCategories = (staticVersion: number): Promise<Set<string>> =>
	cached(`idac:catalog:valid-categories:${staticVersion}`, STATIC_TTL_MS, async () => {
		const [[itemRows], [avatarRows]] = await Promise.all([
			db.execute<({ category: string } & Row)[]>(
				`SELECT DISTINCT category FROM cozynet_static_idac_item WHERE version = ?`,
				[staticVersion]
			),
			db.execute<({ count: number } & Row)[]>(
				`SELECT COUNT(*)::int AS count FROM cozynet_static_idac_avatar WHERE version = ?`,
				[staticVersion]
			)
		])
		const set = new Set<string>(itemRows.map(r => String(r.category)))
		if ((avatarRows[0]?.count ?? 0) > 0) set.add("avatar")
		return set
	})

const IdacCatalogRoutes = new Hono()
	.get("/music", async c => {
		try {
			const { userId, versions } = c.payload
			const { staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (staticVersion === null) {
				return c.json({ staticVersion: null, tracks: [] as MusicRow[] })
			}

			return await cachedJsonResponse(c, `idac:catalog:music:${staticVersion}`, STATIC_TTL_MS, async () => {
				const [tracks] = await db.execute<(MusicRow & Row)[]>(
					`SELECT "musicId", "rewardId", title, artist, "imagePath"
					FROM cozynet_static_idac_music
					WHERE version = ?
					ORDER BY "musicId" ASC`,
					[staticVersion]
				)
				return { staticVersion, tracks }
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D music catalog", error)
		}
	})
	.get("/story", async c => {
		try {
			const { userId, versions } = c.payload
			const { staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (staticVersion === null) {
				return c.json({
					staticVersion: null,
					chapters: [] as (ChapterRow & { loopCount: number })[],
					episodes: [] as (EpisodeRow & { playStatus: number })[]
				})
			}

			const [[chapters], [episodes], [userChapters], [userEpisodes]] = await Promise.all([
				db.execute<(ChapterRow & Row)[]>(
					`SELECT "chapterId", name, "imagePath"
					FROM cozynet_static_idac_chapter
					WHERE version = ?
					ORDER BY "chapterId" ASC`,
					[staticVersion]
				),
				db.execute<(EpisodeRow & Row)[]>(
					`SELECT "episodeId", number, name
					FROM cozynet_static_idac_episode
					WHERE version = ?
					ORDER BY "episodeId" ASC`,
					[staticVersion]
				),
				db.execute<({ chapter: number; loop_count: number } & Row)[]>(
					`SELECT chapter, loop_count FROM idac_user_story WHERE "user" = ?`,
					[userId]
				),
				db.execute<({ episode: number; play_status: number | null } & Row)[]>(
					`SELECT episode, play_status FROM idac_user_story_episode WHERE "user" = ?`,
					[userId]
				)
			])

			const chapterProgress = new Map(userChapters.map(r => [r.chapter, r.loop_count]))
			const episodeProgress = new Map(userEpisodes.map(r => [r.episode, r.play_status ?? 0]))

			return c.json({
				staticVersion,
				chapters: chapters.map(ch => ({
					...ch,
					loopCount: chapterProgress.get(ch.chapterId) ?? 0
				})),
				episodes: episodes.map(ep => ({
					...ep,
					playStatus: episodeProgress.get(ep.episodeId) ?? 0
				}))
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D story catalog", error)
		}
	})
	.get("/titles", async c => {
		try {
			const { userId, versions } = c.payload
			const { staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (staticVersion === null) {
				return c.json({ staticVersion: null, titles: [] as TitleRow[] })
			}

			return await cachedJsonResponse(c, `idac:catalog:titles:${staticVersion}`, STATIC_TTL_MS, async () => {
				const [titles] = await db.execute<(TitleRow & Row)[]>(
					`SELECT "titleId", name, "explainText", "imagePath"
					FROM cozynet_static_idac_title
					WHERE version = ?
					ORDER BY "titleId" ASC`,
					[staticVersion]
				)
				return { staticVersion, titles }
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D titles", error)
		}
	})
	.get("/categories", async c => {
		try {
			const { userId, versions } = c.payload
			const { staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (staticVersion === null) {
				return c.json({ staticVersion: null, categories: [] as CategoryCountRow[] })
			}

			return await cachedJsonResponse(
				c,
				`idac:catalog:categories:${staticVersion}`,
				STATIC_TTL_MS,
				async () => {
					const [[itemCounts], [avatarCounts]] = await Promise.all([
						db.execute<(CategoryCountRow & Row)[]>(
							`SELECT category, COUNT(*)::int AS count
							FROM cozynet_static_idac_item
							WHERE version = ?
							GROUP BY category
							ORDER BY category ASC`,
							[staticVersion]
						),
						db.execute<({ count: number } & Row)[]>(
							`SELECT COUNT(*)::int AS count
							FROM cozynet_static_idac_avatar
							WHERE version = ?`,
							[staticVersion]
						)
					])

					const categories = [...itemCounts]
					const avatarCount = avatarCounts[0]?.count ?? 0
					if (avatarCount > 0) {
						categories.push({ category: "avatar", count: avatarCount })
					}
					return { staticVersion, categories }
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D item categories", error)
		}
	})
	.get("/items", async c => {
		try {
			const category = (c.req.query("category") ?? "papercup").trim()
			const { userId, versions } = c.payload
			const { staticVersion } = await resolveIdacContext(userId, versions.idac_version)
			if (staticVersion === null) {
				return c.json({ staticVersion: null, category, items: [] as GenericItemRow[] })
			}

			const validCategories = await getValidIdacCategories(staticVersion)
			if (!validCategories.has(category)) {
				return c.json({ staticVersion, category, items: [] as GenericItemRow[] })
			}

			return await cachedJsonResponse(
				c,
				`idac:catalog:items:${staticVersion}:${category}`,
				STATIC_TTL_MS,
				async () => {
					if (category === "avatar") {
						const [rows] = await db.execute<
							({
								category: string
								itemId: number
								name: string
								rarity: string
								imagePath: string | null
							} & Row)[]
						>(
							`SELECT category, "itemId", name, rarity, "imagePath"
							FROM cozynet_static_idac_avatar
							WHERE version = ?
							ORDER BY category ASC, "itemId" ASC`,
							[staticVersion]
						)
						const items: GenericItemRow[] = rows.map(r => ({
							category: r.category,
							itemId: r.itemId,
							name: r.name,
							minValue: null,
							imagePath: r.imagePath,
							rarity: r.rarity
						}))
						return { staticVersion, category, items }
					}

					const [items] = await db.execute<(GenericItemRow & Row)[]>(
						`SELECT category, "itemId", name, "minValue", "imagePath"
						FROM cozynet_static_idac_item
						WHERE version = ? AND category = ?
						ORDER BY COALESCE("minValue", 0) ASC, "itemId" ASC`,
						[staticVersion, category]
					)
					return { staticVersion, category, items }
				}
			)
		} catch (error) {
			throw rethrowWithMessage("Failed to load Initial D items", error)
		}
	})

export { IdacCatalogRoutes }
