import { Hono } from "hono"

import { DB } from "@/app/shared/types"
import { Mai2Playlog } from "@/app/shared/types"
import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { cachedPlaylogResponse } from "@/server/utils/cache"
import { rethrowWithMessage } from "@/server/utils/error"

import { getMai2EarliestMusicMap } from "./music"

const MaimaiDXProfileRoutes = new Hono()
	.get("", async c => {
		try {
			const { userId, versions } = c.payload
			const version = versions.maimaidx_version

			const [profileResults] = await db.execute<(DB.Mai2ProfileDetail & Row)[]>(
				`
					SELECT
						mpd.*
					FROM mai2_profile_detail mpd
					WHERE mpd."user" = ? AND mpd.version = ?
				`,
				[userId, version]
			)

			return c.json(profileResults[0] || null)
		} catch (error) {
			throw rethrowWithMessage("Failed to get profile data", error)
		}
	})
	.get("playlog", async c => {
		try {
			const { userId } = c.payload

			return await cachedPlaylogResponse(c, "mai2_playlog", userId, "", async () => {
				const [[rows], musicMap] = await Promise.all([
					db.execute<
						(Omit<Mai2Playlog, "title" | "difficulty" | "genre" | "artist" | "jacketPath" | "songVersion"> & Row)[]
					>(
						`SELECT
							mp.id,
							mp."musicId",
							mp.level,
							mp."maxCombo",
							mp."isClear",
							mp."userPlayDate",
							mp.achievement,
							mp.deluxscore,
							mp."comboStatus",
							mp."syncStatus"
						FROM mai2_playlog mp
						WHERE mp."user" = ?
						ORDER BY mp."userPlayDate" DESC`,
						[userId]
					),
					getMai2EarliestMusicMap()
				])

				const enriched = []
				for (const row of rows) {
					const music = musicMap.get(`${row.musicId}:${row.level}`)
					if (!music) continue
					enriched.push({
						...row,
						title: music.title,
						difficulty: music.difficulty,
						genre: music.genre,
						artist: music.artist,
						jacketPath: music.jacketPath,
						songVersion: music.songVersion
					})
				}
				return enriched
			})
		} catch (error) {
			throw rethrowWithMessage("Failed to get playlog", error)
		}
	})

export { MaimaiDXProfileRoutes }
