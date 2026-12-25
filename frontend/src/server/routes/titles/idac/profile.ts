import { Hono } from "hono"

import { db } from "@/server/db"
import type { Row } from "@/server/db"
import { rethrowWithMessage } from "@/server/utils/error"

import { resolveIdacStaticVersion, resolveUserIdacVersion } from "./static-version"

interface ProfileRow {
	id: number
	version: number
	username: string | null
	country: number | null
	store: number | null
	team_id: number | null
	total_play: number
	daily_play: number
	mileage: number
	last_play_date: string | null
	create_date: string | null
	mytitle_id: number
	mytitle_efffect_id: number
	papercup_id: number
	tachometer_id: number
	aura_id: number
	aura_color_id: number
	aura_line_id: number
	bgm_id: number
	keyholder_id: number
	start_menu_bg_id: number
	use_car_id: number
	use_style_car_id: number
	bothwin_count: number
	bothwin_score: number
	stamp_key_assign_0: number | null
	stamp_key_assign_1: number | null
	stamp_key_assign_2: number | null
	stamp_key_assign_3: number | null
	cash: number
	dressup_point: number
	avatar_point: number
	total_cash: number
}

interface RankRow {
	story_rank: number
	story_rank_exp: number
	time_trial_rank: number
	time_trial_rank_exp: number
	online_battle_rank: number
	online_battle_rank_exp: number
	store_battle_rank: number
	store_battle_rank_exp: number
	theory_rank: number
	theory_exp: number
	pride_group_id: number
	pride_point: number
	grade: number
	grade_exp: number
	max_attained_online_battle_rank: number
	max_attained_pride_point: number
}

interface ActiveCarRow {
	car_id: number | null
	style_car_id: number | null
	color: number | null
	tune_level: number
	tune_point: number | null
	infinity_tune: number
	online_vs_win: number
	car_mileage: number
	use_count: number
	carName: string | null
	shortName: string | null
	makerName: string | null
	imagePath: string | null
	colorName: string | null
}

interface AvatarRow {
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

interface StaticItemLookupRow {
	category: string
	itemId: number
	name: string | null
	imagePath: string | null
}

interface TitleLookupRow {
	titleId: number
	name: string
	explainText: string
	imagePath: string | null
}

interface MusicLookupRow {
	musicId: number
	rewardId: number | null
	title: string
	artist: string
	imagePath: string | null
}

interface TicketRow {
	ticket_id: number
	ticket_cnt: number
	name: string | null
	imagePath: string | null
}

interface StoryProgressRow {
	chapter: number
	loop_count: number
	name: string | null
	imagePath: string | null
}

interface PartnerRow {
	partner_id: number
	fellowship_lv: number | null
	fellowship_exp: number | null
	partnerName: string | null
	partnerImage: string | null
	fellowshipName: string | null
}

interface TeamRow {
	id: number
	name: string
	sticker_id: number
	league_rank_id: number
	team_point: number
	role: number
	member_point: number
	team_mileage: number
	stickerName: string | null
	stickerImage: string | null
	leagueName: string | null
	leagueImage: string | null
}

interface TeamMemberRow {
	userId: number
	username: string | null
	role: number
	point: number
	team_mileage: number
}

interface AvatarItemRow {
	category: string
	itemId: number
	name: string
	rarity: string
	imagePath: string | null
}

const IdacProfileRoutes = new Hono().get("/", async c => {
	try {
		const { userId, versions } = c.payload
		const userVersion = await resolveUserIdacVersion(userId, versions.idac_version)
		const staticVersion = await resolveIdacStaticVersion(userVersion)

		if (userVersion === null) {
			return c.json({
				hasProfile: false as const,
				staticVersion,
				profile: null
			})
		}

		const [[profileRows], [rankRows], [avatarRows], [ticketRows], [storyRows], [partnerRows], [teamRows]] =
			await Promise.all([
				db.execute<(ProfileRow & Row)[]>(
					`SELECT
						id, version, username, country, store, team_id,
						total_play, daily_play, mileage, last_play_date, create_date,
						mytitle_id, mytitle_efffect_id, papercup_id, tachometer_id,
						aura_id, aura_color_id, aura_line_id, bgm_id, keyholder_id,
						start_menu_bg_id, use_car_id, use_style_car_id,
						bothwin_count, bothwin_score,
						stamp_key_assign_0, stamp_key_assign_1, stamp_key_assign_2, stamp_key_assign_3,
						cash, dressup_point, avatar_point, total_cash
					FROM idac_profile
					WHERE "user" = ? AND version = ?
					LIMIT 1`,
					[userId, userVersion]
				),
				db.execute<(RankRow & Row)[]>(
					`SELECT
						story_rank, story_rank_exp,
						time_trial_rank, time_trial_rank_exp,
						online_battle_rank, online_battle_rank_exp,
						store_battle_rank, store_battle_rank_exp,
						theory_rank, theory_exp,
						pride_group_id, pride_point,
						grade, grade_exp,
						max_attained_online_battle_rank, max_attained_pride_point
					FROM idac_profile_rank
					WHERE "user" = ? AND version = ?
					LIMIT 1`,
					[userId, userVersion]
				),
				db.execute<(AvatarRow & Row)[]>(
					`SELECT
						sex, face, eye, mouth, hair, glasses, face_accessory,
						body, body_accessory, behind, bg, effect, special
					FROM idac_profile_avatar
					WHERE "user" = ?
					LIMIT 1`,
					[userId]
				),
				db.execute<(TicketRow & Row)[]>(
					`SELECT
						t.ticket_id, t.ticket_cnt,
						i.name, i."imagePath"
					FROM idac_user_ticket t
					LEFT JOIN cozynet_static_idac_item i
						ON i.version = ? AND i.category = 'reward_category' AND i."itemId" = t.ticket_id
					WHERE t."user" = ? AND t.ticket_cnt > 0
					ORDER BY t.ticket_id ASC`,
					[staticVersion, userId]
				),
				db.execute<(StoryProgressRow & Row)[]>(
					`SELECT
						s.chapter, s.loop_count,
						c.name, c."imagePath"
					FROM idac_user_story s
					LEFT JOIN cozynet_static_idac_chapter c
						ON c.version = ? AND c."chapterId" = s.chapter
					WHERE s."user" = ?
					ORDER BY s.chapter ASC`,
					[staticVersion, userId]
				),
				db.execute<(PartnerRow & Row)[]>(
					`SELECT
						p.partner_id, p.fellowship_lv, p.fellowship_exp,
						ip.name AS "partnerName", ip."imagePath" AS "partnerImage",
						fl.name AS "fellowshipName"
					FROM idac_user_theory_partner p
					LEFT JOIN cozynet_static_idac_item ip
						ON ip.version = ? AND ip.category = 'partner' AND ip."itemId" = p.partner_id
					LEFT JOIN cozynet_static_idac_item fl
						ON fl.version = ? AND fl.category = 'fellowship_lv' AND fl."itemId" = p.fellowship_lv
					WHERE p."user" = ?
					ORDER BY p.fellowship_lv DESC, p.fellowship_exp DESC`,
					[staticVersion, staticVersion, userId]
				),
				db.execute<(TeamRow & Row)[]>(
					`SELECT
						t.id, t.name, t.sticker_id, t.league_rank_id, t.team_point,
						tm.role, tm.point AS member_point, tm.team_mileage,
						st.name AS "stickerName", st."imagePath" AS "stickerImage",
						lr.name AS "leagueName", lr."imagePath" AS "leagueImage"
					FROM idac_team_member tm
					INNER JOIN idac_team t ON t.id = tm.team
					LEFT JOIN cozynet_static_idac_item st
						ON st.version = ? AND st.category = 'team_sticker' AND st."itemId" = t.sticker_id
					LEFT JOIN cozynet_static_idac_item lr
						ON lr.version = ? AND lr.category = 'league_rank' AND lr."itemId" = t.league_rank_id
					WHERE tm."user" = ? AND tm.version = ?
					LIMIT 1`,
					[staticVersion, staticVersion, userId, userVersion]
				)
			])

		const profile = profileRows[0]
		if (!profile) {
			return c.json({
				hasProfile: false as const,
				staticVersion,
				profile: null
			})
		}

		const rank = rankRows[0] ?? null
		const team = teamRows[0] ?? null
		const avatar = avatarRows[0] ?? null

		const [
			[activeCarRows],
			[titleRows],
			[musicRows],
			[staticItemRows],
			[avatarStaticRows],
			[carCountRows],
			[timeTrialCountRows],
			[teamMemberRows]
		] = await Promise.all([
			db.execute<(ActiveCarRow & Row)[]>(
				`SELECT
					uc.car_id, uc.style_car_id, uc.color, uc.tune_level, uc.tune_point,
					uc.infinity_tune, uc.online_vs_win, uc.car_mileage, uc.use_count,
					c.name AS "carName", c."shortName", c."makerName", c."imagePath",
					cc.name AS "colorName"
				FROM idac_user_car uc
				LEFT JOIN cozynet_static_idac_car c
					ON c.version = ? AND c."carId" = (uc.style_car_id & 65535)
				LEFT JOIN cozynet_static_idac_car_color cc
					ON cc.version = ? AND cc."carId" = (uc.style_car_id & 65535) AND cc."colorNumber" = uc.color
				WHERE uc."user" = ? AND uc.version = ?
					AND (uc.style_car_id = ? OR uc.car_id = ?)
				ORDER BY CASE WHEN uc.style_car_id = ? THEN 0 ELSE 1 END
				LIMIT 1`,
				[
					staticVersion,
					staticVersion,
					userId,
					userVersion,
					profile.use_style_car_id,
					profile.use_car_id,
					profile.use_style_car_id
				]
			),
			db.execute<(TitleLookupRow & Row)[]>(
				`SELECT "titleId", name, "explainText", "imagePath"
				FROM cozynet_static_idac_title
				WHERE version = ? AND "titleId" = ?
				LIMIT 1`,
				[staticVersion, profile.mytitle_id]
			),
			db.execute<(MusicLookupRow & Row)[]>(
				`SELECT "musicId", "rewardId", title, artist, "imagePath"
				FROM cozynet_static_idac_music
				WHERE version = ? AND ("musicId" = ? OR "rewardId" = ?)
				ORDER BY CASE WHEN "musicId" = ? THEN 0 ELSE 1 END
				LIMIT 1`,
				[staticVersion, profile.bgm_id, profile.bgm_id, profile.bgm_id]
			),
			db.execute<(StaticItemLookupRow & Row)[]>(
				`SELECT category, "itemId", name, "imagePath"
				FROM cozynet_static_idac_item
				WHERE version = ?
					AND category IN (
						'papercup', 'tachometer', 'aura', 'aura_color', 'start_menu_bg', 'keyholder',
						'grade', 'story_rank', 'time_trial_rank', 'online_battle_rank',
						'store_battle_rank', 'theory_rank', 'pride_group', 'stamp'
					)`,
				[staticVersion]
			),
			db.execute<(AvatarItemRow & Row)[]>(
				`SELECT category, "itemId", name, rarity, "imagePath"
				FROM cozynet_static_idac_avatar
				WHERE version = ?`,
				[staticVersion]
			),
			db.execute<({ count: number } & Row)[]>(
				`SELECT COUNT(*)::int AS count FROM idac_user_car WHERE "user" = ? AND version = ?`,
				[userId, userVersion]
			),
			db.execute<({ count: number } & Row)[]>(
				`SELECT COUNT(*)::int AS count FROM idac_user_time_trial WHERE "user" = ? AND version = ?`,
				[userId, userVersion]
			),
			team
				? db.execute<(TeamMemberRow & Row)[]>(
						`SELECT
							tm."user" AS "userId",
							p.username,
							tm.role,
							tm.point,
							tm.team_mileage
						FROM idac_team_member tm
						LEFT JOIN idac_profile p ON p."user" = tm."user" AND p.version = tm.version
						WHERE tm.team = ?
						ORDER BY tm.role DESC, tm.point DESC`,
						[team.id]
					)
				: Promise.resolve([[] as (TeamMemberRow & Row)[]])
		])

		const itemMap = new Map<string, StaticItemLookupRow>()
		for (const item of staticItemRows) {
			itemMap.set(`${item.category}:${item.itemId}`, item)
		}
		const lookupItem = (category: string, id: number | null | undefined) => {
			if (id === null || id === undefined) return null
			const found = itemMap.get(`${category}:${id}`)
			return found
				? { itemId: found.itemId, name: found.name, imagePath: found.imagePath }
				: { itemId: id, name: null, imagePath: null }
		}

		const avatarMap = new Map<string, AvatarItemRow>()
		for (const av of avatarStaticRows) {
			avatarMap.set(`${av.category}:${av.itemId}`, av)
		}
		const lookupAvatar = (category: string, id: number | null | undefined) => {
			if (!id) return null
			const found = avatarMap.get(`${category}:${id}`)
			return found
				? { itemId: found.itemId, name: found.name, rarity: found.rarity, imagePath: found.imagePath }
				: { itemId: id, name: `#${id}`, rarity: "", imagePath: null }
		}

		return c.json({
			hasProfile: true as const,
			staticVersion,
			userVersion,
			profile,
			stats: {
				carCount: carCountRows[0]?.count ?? 0,
				timeTrialCount: timeTrialCountRows[0]?.count ?? 0
			},
			activeCar: activeCarRows[0] ?? null,
			equipped: {
				title: titleRows[0] ?? null,
				bgm: musicRows[0] ?? null,
				papercup: lookupItem("papercup", profile.papercup_id),
				tachometer: lookupItem("tachometer", profile.tachometer_id),
				aura: lookupItem("aura", profile.aura_id),
				auraColor: lookupItem("aura_color", profile.aura_color_id),
				auraLineId: profile.aura_line_id,
				startMenuBg: lookupItem("start_menu_bg", profile.start_menu_bg_id),
				keyholder: lookupItem("keyholder", profile.keyholder_id),
				stamps: [
					lookupItem("stamp", profile.stamp_key_assign_0),
					lookupItem("stamp", profile.stamp_key_assign_1),
					lookupItem("stamp", profile.stamp_key_assign_2),
					lookupItem("stamp", profile.stamp_key_assign_3)
				]
			},
			rank: rank
				? {
						grade: {
							value: rank.grade,
							exp: rank.grade_exp,
							item: lookupItem("grade", rank.grade)
						},
						story: {
							value: rank.story_rank,
							exp: rank.story_rank_exp,
							item: lookupItem("story_rank", rank.story_rank)
						},
						timeTrial: {
							value: rank.time_trial_rank,
							exp: rank.time_trial_rank_exp,
							item: lookupItem("time_trial_rank", rank.time_trial_rank)
						},
						onlineBattle: {
							value: rank.online_battle_rank,
							exp: rank.online_battle_rank_exp,
							maxAttained: rank.max_attained_online_battle_rank,
							item: lookupItem("online_battle_rank", rank.online_battle_rank)
						},
						storeBattle: {
							value: rank.store_battle_rank,
							exp: rank.store_battle_rank_exp,
							item: lookupItem("store_battle_rank", rank.store_battle_rank)
						},
						theory: {
							value: rank.theory_rank,
							exp: rank.theory_exp,
							item: lookupItem("theory_rank", rank.theory_rank)
						},
						pride: {
							groupId: rank.pride_group_id,
							point: rank.pride_point,
							maxAttained: rank.max_attained_pride_point,
							item: lookupItem("pride_group", rank.pride_group_id)
						}
					}
				: null,
			avatar: avatar
				? {
						sex: avatar.sex,
						slots: {
							face: lookupAvatar("face", avatar.face),
							eye: lookupAvatar("eye", avatar.eye),
							mouth: lookupAvatar("mouth", avatar.mouth),
							hair: lookupAvatar("hair", avatar.hair),
							glasses: lookupAvatar("glasses", avatar.glasses),
							face_accessory: lookupAvatar("face_accessory", avatar.face_accessory),
							body: lookupAvatar("body", avatar.body),
							body_accessory: lookupAvatar("body_accessory", avatar.body_accessory),
							behind: lookupAvatar("behind", avatar.behind),
							bg: lookupAvatar("bg", avatar.bg),
							effect: lookupAvatar("effect", avatar.effect),
							special: lookupAvatar("special", avatar.special)
						}
					}
				: null,
			tickets: ticketRows,
			storyProgress: storyRows,
			partners: partnerRows,
			team: team
				? {
						...team,
						members: teamMemberRows
					}
				: null
		})
	} catch (error) {
		throw rethrowWithMessage("Failed to load Initial D profile", error)
	}
})

export { IdacProfileRoutes }
