/* eslint-disable @typescript-eslint/no-namespace */
import { ChunithmAvatarCategory } from "@/app/shared/utils/chunithm"

/**
 * Database type definitions for the application tables
 */
export namespace DB {
	export type AimeUser = {
		id: number
		username: string
		email: string
		password: string
		permissions: number
		created_date: string
		last_login_date: string
		suspend_expire_time: string
		access_code?: string
	}

	export type AimeCard = {
		id: number
		user: number
		access_code: string
		primary_eamuse_card: number | null
		idm: string | null
		chip_id: number | null
		created_date: string
		last_login_date: string
		is_locked: boolean
		is_banned: boolean
		memo: string
	}
	export type EamuseCard = {
		id: number
		user: number
		access_code: string
		idm: string | null
		created_date: string
		last_login_date: string
		is_locked: boolean
		is_banned: boolean
		memo: string
	}
	export type UserCard = (AimeCard | EamuseCard) & {
		card_type: "allnet" | "eamuse"
		is_primary: boolean
	}
	export type AimeUserGameLocks = {
		id: number
		user: number
		game: string
		expires_at: string | null
		extra: string | null
	}
	export type Arcade = {
		id: number
		name: string | null
		nickname: string | null
		country: string | null
		country_id: number | null
		state: string | null
		city: string | null
		region_id: number | null
		timezone: string | null
		ip: string | null
	}
	export type ArcadeOwner = {
		user: number
		arcade: number
		permissions: number
	}
	export type DianaVersionPermission = {
		id: number
		user: number
		game: string
		version: number
		max_rom_version: number | null
		effect: "allow" | "deny"
		web_access: boolean
		game_access: boolean
		expires_at: string | null
		granted_by: number | null
		note: string | null
		created_at: string
		updated_at: string
	}
	export type DianaUserRestriction = {
		id: number
		user: number
		scope: "global" | "web" | "cabinet" | "game" | "leaderboard" | "score_import" | "rivals"
		game: string | null
		reason: string
		note: string | null
		expires_at: string | null
		created_by: number | null
		created_at: string
		revoked_at: string | null
		revoked_by: number | null
		revoke_reason: string | null
	}
	export type DianaArcadeVersionRule = {
		id: number
		arcade: number
		game: string
		version: number
		max_rom_version: number | null
		effect: "allow" | "deny" | "cap"
		expires_at: string | null
		granted_by: number | null
		note: string | null
		created_at: string
		updated_at: string
	}
	export type DianaMachineRestriction = {
		machine: number
		is_disabled: boolean
		game: string | null
		max_rom_version: number | null
		reason: string | null
		expires_at: string | null
		updated_by: number | null
		updated_at: string
	}
	export type DianaAccessPreset = {
		id: number
		slug: string
		name: string
		description: string | null
		default_duration_days: number | null
		created_by: number | null
		created_at: string
		updated_at: string
	}
	export type DianaAccessPresetRole = {
		preset_id: number
		role_id: number
	}
	export type DianaAccessPresetVersion = {
		id: number
		preset_id: number
		game: string
		version: number
		max_rom_version: number | null
		effect: "allow" | "deny"
		web_access: boolean
		game_access: boolean
	}
	export type DianaRole = {
		id: number
		slug: string
		name: string
		description: string | null
		rank: number
		is_system: boolean
		created_at: string
		updated_at: string
	}
	export type DianaRoleCapability = {
		role_id: number
		capability: string
	}
	export type DianaUserRole = {
		user: number
		role_id: number
		granted_by: number | null
		expires_at: string | null
		note: string | null
		created_at: string
	}
	export type DianaUserCapabilityOverride = {
		user: number
		capability: string
		effect: "allow" | "deny"
		granted_by: number | null
		expires_at: string | null
		note: string | null
		created_at: string
		updated_at: string
	}
	export type DianaGameVersionPolicy = {
		game: string
		public_max_internal_version: number
		public_max_rom_version: number
		enforce_web_gate: boolean
		enforce_cabinet_gate: boolean
		updated_by: number | null
		updated_at: string
	}
	export type DianaUserSettings = {
		user: number
		hide_aime_card: boolean
		session_revoked_before: number
		created_at: string
		updated_at: string
	}
	export type DianaUserGameVersion = {
		user: number
		game: string
		selected_version: number
		updated_at: string
	}
	export type DianaChuniUserOptions = {
		user: number
		unlock_all_songs: boolean
		max_tickets: boolean
		updated_at: string
	}
	export type DianaPopnUserOptions = {
		user: number
		force_unlock_songs: boolean
		force_unlock_deco: boolean
		enable_time_play_mode: boolean
		enable_licenses: boolean
		music_phase: number
		extra_stage_phase: number
		tataite_ponpon_phase: number
		updated_at: string
	}
	export type DianaAuditLog = {
		id: number
		actor_user_id: number | null
		target_user_id: number | null
		action: string
		resource_type: string
		resource_id: string | null
		detail: string | null
		ip_address: string | null
		created_at: string
	}
	export type ChuniClientBookkeeping = {
		id: number
		placeId: number
		clientId: string
		updateDate: string
		coinCredit: number
		serviceCredit: number
		eMoneyCredit: number
		totalRunningTime: number
		totalPlayTime: number
		averagePlayTime: number
		longestPlayTime: number
		shortestPlayTime: number
		totalCredit: number
		freePlayNum: number
		creditPlayNum: number
		totalPlayNum: number
		firstTutorialNum: number
		masterTutorialNum: number
		playRatio: number
		continueNum: number
	}
	export type ChuniClientDevelop = {
		id: number
		placeId: number
		clientId: string
		orderId: number
		sortNumber: number
		updateDate: string
		devId: number
		devValue: number
	}
	export type ChuniClientError = {
		id: number
		placeId: number
		clientId: string
		orderId: number
		sortNumber: number
		updateDate: string
		errorNo: number
		totalCount: number
	}

	export type ChuniClientSetting = {
		id: number
		placeId: number
		clientId: string
		placeName: string
		regionId: number
		regionName: string
		allNetId: number
		bordId: string
		romVersion: string
		dataVersion: string
		dumpFileNum: number
	}
	export type ChuniClientTestmode = {
		id: number
		placeId: number
		clientId: string
		updateDate: string
		isDelivery: boolean
		groupId: number
		groupRole: number
		continueMode: number
		selectMusicTime: number
		advertiseVolume: number
		eventMode: number
		eventMusicNum: number
		machineType: number
		monitorFps: number
	}
	export type ChuniItemCharacter = {
		id: number
		user: number
		characterId: number | null
		level: number | null
		param1: number | null
		param2: number | null
		isValid: boolean | null
		skillId: number | null
		isNewMark: boolean | null
		playCount: number | null
		friendshipExp: number | null
		assignIllust: number | null
		exMaxLv: number | null
	}
	export type ChuniItemCmission = {
		id: number
		user: number
		missionId: number
		point: number | null
	}
	export type ChuniItemCmissionProgress = {
		id: number
		user: number
		missionId: number
		order: number | null
		stage: number | null
		progress: number | null
	}
	export type ChuniItemDuel = {
		id: number
		user: number
		duelId: number | null
		progress: number | null
		point: number | null
		isclear: number | null
		lastPlayDate: string | null
		param1: number | null
		param2: number | null
		param3: number | null
		param4: number | null
	}
	export type ChuniItemFavorite = {
		id: number
		user: number
		version: number
		favId: number
		favKind: number
	}
	export type ChuniItemGacha = {
		id: number
		user: number
		gachaId: number
		totalGachaCnt: number
		ceilingGachaCnt: number
		dailyGachaCnt: number
		fiveGachaCnt: number
		elevenGachaCnt: number
		dailyGachaDate: string
	}
	export type ChuniItemItem = {
		id: number
		user: number
		itemId: number | null
		itemKind: number | null
		stock: number | null
		isValid: boolean | null
	}
	export type ChuniItemLoginBonus = {
		id: number
		user: number
		version: number
		presetId: number
		bonusCount: number
		lastUpdateDate: string | null
		isWatched: boolean | null
		isFinished: boolean | null
	}
	export type ChuniItemMap = {
		id: number
		user: number
		mapId: number | null
		position: number | null
		isclear: number | null
		areaId: number | null
		routeNumber: number | null
		eventId: number | null
		rate: number | null
		statusCount: number | null
		isValid: boolean | null
	}
	export type ChuniItemMapArea = {
		id: number
		user: number
		mapAreaId: number | null
		rate: number | null
		isclear: number | null
		isLocked: boolean | null
		position: number | null
		statusCount: number | null
		remainGridCount: number | null
	}
	export type ChuniItemMatching = {
		roomId: number
		user: number
		version: number
		restMSec: number
		isFull: boolean
		matchingMemberInfoList: string
	}
	export type ChuniItemPrintDetail = {
		id: number
		user: number
		cardId: number
		printDate: string
		serialId: string
		placeId: number
		clientId: string
		printerSerialId: string
		printOption1: boolean
		printOption2: boolean
		printOption3: boolean
		printOption4: boolean
		printOption5: boolean
		printOption6: boolean
		printOption7: boolean
		printOption8: boolean
		printOption9: boolean
		printOption10: boolean
		created: string
	}
	export type ChuniItemPrintState = {
		id: number
		user: number
		hasCompleted: boolean
		limitDate: string
		placeId: number | null
		cardId: number | null
		gachaId: number | null
	}
	export type ChuniProfileActivity = {
		id: number
		user: number
		kind: number | null
		activityId: number | null
		sortNumber: number | null
		param1: number | null
		param2: number | null
		param3: number | null
		param4: number | null
	}
	export type ChuniProfileCharge = {
		id: number
		user: number
		chargeId: number | null
		stock: number | null
		purchaseDate: string | null
		validDate: string | null
		param1: number | null
		param2: number | null
		paramDate: string | null
	}
	export type ChuniProfileData = {
		id: number
		user: number
		version: number
		exp: number | null
		level: number | null
		point: number | null
		frameId: number | null
		isMaimai: boolean | null
		trophyId: number | null
		userName: string | null
		isWebJoin: boolean | null
		playCount: number | null
		lastGameId: string | null
		totalPoint: number | null
		characterId: number | null
		firstGameId: string | null
		friendCount: number | null
		lastPlaceId: number | null
		nameplateId: number | null
		totalMapNum: number | null
		lastAllNetId: number | null
		lastClientId: string | null
		lastPlayDate: string | null
		lastRegionId: number | null
		playerRating: number | null
		totalHiScore: number | null
		webLimitDate: string | null
		firstPlayDate: string | null
		highestRating: number | null
		lastPlaceName: string | null
		multiWinCount: number | null
		acceptResCount: number | null
		lastRegionName: string | null
		lastRomVersion: string | null
		multiPlayCount: number | null
		firstRomVersion: string | null
		lastDataVersion: string | null
		requestResCount: number | null
		successResCount: number | null
		eventWatchedDate: string | null
		firstDataVersion: string | null
		reincarnationNum: number | null
		playedTutorialBit: number | null
		totalBasicHighScore: number | null
		totalExpertHighScore: number | null
		totalMasterHighScore: number | null
		totalRepertoireCount: number | null
		firstTutorialCancelNum: number | null
		totalAdvancedHighScore: number | null
		masterTutorialCancelNum: number | null
		ext1: number | null
		ext2: number | null
		ext3: number | null
		ext4: number | null
		ext5: number | null
		ext6: number | null
		ext7: number | null
		ext8: number | null
		ext9: number | null
		ext10: number | null
		extStr1: string | null
		extStr2: string | null
		extLong1: number | null
		extLong2: number | null
		mapIconId: number | null
		compatibleCmVersion: string | null
		medal: number | null
		voiceId: number | null
		teamId: number | null
		eliteRankPoint: number
		stockedGridCount: number
		netBattleLoseCount: number
		netBattleHostErrCnt: number
		netBattle4thCount: number
		overPowerRate: number
		battleRewardStatus: number
		netBattle1stCount: number
		charaIllustId: number
		userNameEx: string
		netBattleWinCount: number
		netBattleCorrection: number
		classEmblemMedal: number
		overPowerPoint: number
		netBattleErrCnt: number
		battleRankId: number
		netBattle3rdCount: number
		netBattleConsecutiveWinCount: number
		overPowerLowerRank: number
		classEmblemBase: number
		battleRankPoint: number
		netBattle2ndCount: number
		totalUltimaHighScore: number
		skillId: number
		lastCountryCode: string
		isNetBattleHost: boolean
		battleRewardCount: number
		battleRewardIndex: number
		netBattlePlayCount: number
		exMapLoopCount: number
		netBattleEndState: number
		rankUpChallengeResults: string | null
		avatarBack: number
		avatarFace: number
		avatarPoint: number
		avatarItem: number
		avatarWear: number
		avatarFront: number
		avatarSkin: number
		avatarHead: number
		trophyIdSub1: number | null
		trophyIdSub2: number | null
	}
	export type ChuniProfileDataEx = {
		id: number
		user: number
		version: number
		ext1: number | null
		ext2: number | null
		ext3: number | null
		ext4: number | null
		ext5: number | null
		ext6: number | null
		ext7: number | null
		ext8: number | null
		ext9: number | null
		ext10: number | null
		ext11: number | null
		ext12: number | null
		ext13: number | null
		ext14: number | null
		ext15: number | null
		ext16: number | null
		ext17: number | null
		ext18: number | null
		ext19: number | null
		ext20: number | null
		medal: number | null
		extStr1: string | null
		extStr2: string | null
		extStr3: string | null
		extStr4: string | null
		extStr5: string | null
		voiceId: number | null
		extLong1: number | null
		extLong2: number | null
		extLong3: number | null
		extLong4: number | null
		extLong5: number | null
		mapIconId: number | null
		compatibleCmVersion: string | null
	}
	export type ChuniProfileEmoney = {
		id: number
		user: number
		ext1: number | null
		ext2: number | null
		ext3: number | null
		type: number | null
		emoneyBrand: number | null
		emoneyCredit: number | null
	}
	export type ChuniProfileNetBattle = {
		id: number
		user: number
		isRankUpChallengeFailed: boolean | null
		highestBattleRankId: number | null
		battleIconId: number | null
		battleIconNum: number | null
		avatarEffectPoint: number | null
	}
	export type ChuniProfileOption = {
		id: number
		user: number
		speed: number | null
		bgInfo: number | null
		rating: number | null
		privacy: number | null
		judgePos: number | null
		matching: number | null
		guideLine: number | null
		headphone: number | null
		optionSet: number | null
		fieldColor: number | null
		guideSound: number | null
		successAir: number | null
		successTap: number | null
		judgeAttack: number | null
		playerLevel: number | null
		soundEffect: number | null
		judgeJustice: number | null
		successExTap: number | null
		successFlick: number | null
		successSkill: number | null
		successSlideHold: number | null
		successTapTimbre: number | null
		ext1: number | null
		ext2: number | null
		ext3: number | null
		ext4: number | null
		ext5: number | null
		ext6: number | null
		ext7: number | null
		ext8: number | null
		ext9: number | null
		ext10: number | null
		categoryDetail: number
		judgeTimingOffset_120: number
		resultVoiceShort: number
		judgeAppendSe: number
		judgeCritical: number
		trackSkip: number
		selectMusicFilterLv: number
		sortMusicFilterLv: number
		sortMusicGenre: number
		speed_120: number
		judgeTimingOffset: number
		mirrorFumen: number
		playTimingOffset_120: number
		hardJudge: number
		notesThickness: number
		fieldWallPosition: number
		playTimingOffset: number
		fieldWallPosition_120: number
	}
	export type ChuniProfileOptionEx = {
		id: number
		user: number
		ext1: number | null
		ext2: number | null
		ext3: number | null
		ext4: number | null
		ext5: number | null
		ext6: number | null
		ext7: number | null
		ext8: number | null
		ext9: number | null
		ext10: number | null
		ext11: number | null
		ext12: number | null
		ext13: number | null
		ext14: number | null
		ext15: number | null
		ext16: number | null
		ext17: number | null
		ext18: number | null
		ext19: number | null
		ext20: number | null
	}
	export type ChuniProfileOverpower = {
		id: number
		user: number
		genreId: number | null
		difficulty: number | null
		rate: number | null
		point: number | null
	}
	export type ChuniProfileRating = {
		id: number
		user: number
		version: number
		type: string
		index: number
		musicId: number | null
		difficultId: number | null
		romVersionCode: number | null
		score: number | null
	}
	export type ChuniProfileRecentRating = {
		id: number
		user: number
		recentRating: string | null
	}
	export type ChuniProfileRegion = {
		id: number
		user: number
		regionId: number | null
		playCount: number | null
	}
	export type ChuniProfileTeam = {
		id: number
		teamName: string | null
		teamPoint: number | null
		userTeamPoint: string | null
	}
	export type ChuniProfileUnlockChallenge = {
		id: number
		user: number
		unlockChallengeId: number | null
		status: number | null
		clearCourseId: number | null
		conditionType: number | null
		score: number | null
		life: number | null
		clearDate: string | null
	}
	export type ChuniScoreBest = {
		id: number
		user: number
		musicId: number | null
		level: number | null
		playCount: number | null
		scoreMax: number | null
		resRequestCount: number | null
		resAcceptCount: number | null
		resSuccessCount: number | null
		missCount: number | null
		maxComboCount: number | null
		isFullCombo: number
		isAllJustice: number
		isSuccess: number | null
		fullChain: number | null
		maxChain: number | null
		scoreRank: number | null
		isLock: boolean | null
		ext1: number | null
		theoryCount: number | null
	}
	export type ChuniScoreCourse = {
		id: number
		user: number
		courseId: number | null
		classId: number | null
		playCount: number | null
		scoreMax: number | null
		isFullCombo: number
		isAllJustice: number
		isSuccess: number | null
		scoreRank: number | null
		eventId: number | null
		lastPlayDate: string | null
		param1: number | null
		param2: number | null
		param3: number | null
		param4: number | null
		isclear: number | null
		theoryCount: number | null
		orderId: number | null
		playerRating: number | null
	}
	export type ChuniScorePlaylog = {
		id: number
		user: number
		orderId: number | null
		sortNumber: number | null
		placeId: number | null
		playDate: string | null
		userPlayDate: string | null
		musicId: number | null
		level: number | null
		customId: number | null
		playedUserId1: number | null
		playedUserId2: number | null
		playedUserId3: number | null
		playedUserName1: string | null
		playedUserName2: string | null
		playedUserName3: string | null
		playedMusicLevel1: number | null
		playedMusicLevel2: number | null
		playedMusicLevel3: number | null
		playedCustom1: number | null
		playedCustom2: number | null
		playedCustom3: number | null
		track: number | null
		score: number | null
		rank: number | null
		maxCombo: number | null
		maxChain: number | null
		rateTap: number | null
		rateHold: number | null
		rateSlide: number | null
		rateAir: number | null
		rateFlick: number | null
		judgeGuilty: number | null
		judgeAttack: number | null
		judgeJustice: number | null
		judgeCritical: number | null
		eventId: number | null
		playerRating: number | null
		isNewRecord: number | null
		isFullCombo: number
		fullChainKind: number | null
		isAllJustice: number
		isContinue: boolean | null
		isFreeToPlay: boolean | null
		characterId: number | null
		skillId: number | null
		skillName: string
		playKind: number | null
		isClear: number
		skillLevel: number | null
		skillEffect: number | null
		placeName: string | null
		isMaimai: boolean | null
		commonId: number | null
		charaIllustId: number | null
		romVersion: string | null
		judgeHeaven: number | null
		regionId: number | null
		machineType: number | null
		ticketId: number | null
		monthPoint: number | null
		eventPoint: number | null
		title?: string
		version: number
		songVersion: number
	}

	export type PopnPlaylog = {
		id: number
		user_id: number
		music_num: number | null
		sheet_num: number | null
		clear_type: number | null
		clear_rank: number | null
		score: number | null
		cool: number | null
		great: number | null
		good: number | null
		bad: number | null
		combo: number | null
		playdate: string | null
		cnt: number
	}

	export type PopnStaticMusic = {
		id: number
		version: number
		songId: number | null
		chartId: number | null
		title: string | null
		artist: string | null
		genre: string | null
		category: string | null
		difficulty: number | null
	}
	export type ChuniStaticAvatar = {
		id: number
		version: number
		avatarAccessoryId: number | null
		name: string | null
		category: ChunithmAvatarCategory | null
		iconPath: string | null
		texturePath: string | null
	}
	export type ChuniStaticCards = {
		id: number
		version: number
		cardId: number
		charaName: string
		charaId: number
		presentName: string
		rarity: number
		labelType: number
		difType: number
		miss: number
		combo: number
		chain: number
		skillName: string
	}
	export type ChuniStaticCharge = {
		id: number
		version: number
		chargeId: number | null
		name: string | null
		expirationDays: number | null
		consumeType: number | null
		sellingAppeal: boolean | null
		enabled: boolean
	}
	export type ChuniStaticEvents = {
		id: number
		version: number
		eventId: number | null
		type: number | null
		name: string | null
		startDate: string | null
		enabled: boolean
	}
	export type ChuniStaticGachaCards = {
		id: number
		gachaId: number
		cardId: number
		rarity: number
		weight: number
		isPickup: boolean
	}
	export type ChuniStaticGachas = {
		id: number
		version: number
		gachaId: number
		gachaName: string
		type: number
		kind: number
		isCeiling: boolean
		ceilingCnt: number
		changeRateCnt1: number
		changeRateCnt2: number
		startDate: string | null
		endDate: string | null
		noticeStartDate: string | null
		noticeEndDate: string | null
	}
	export type ChuniStaticLoginBonus = {
		id: number
		version: number
		presetId: number
		loginBonusId: number
		loginBonusName: string
		presentId: number
		presentName: string
		itemNum: number
		needLoginDayCount: number
		loginBonusCategoryType: number
	}
	export type ChuniStaticLoginBonusPreset = {
		presetId: number
		version: number
		presetName: string
		isEnabled: boolean
	}
	export type ChuniStaticMusic = {
		id: number
		version: number
		songId: number | null
		chartId: number | null
		title: string | null
		artist: string | null
		level: number | null
		genre: string | null
		jacketPath: string | null
		worldsEndTag: string | null
		opt: bigint | null
	}

	export interface ChuniStaticOpts {
		id: bigint
		version: number
		name: string
		sequence: number
		whenRead: Date
		isEnable: boolean
	}

	export type DaphnisStaticCharacter = {
		id: number
		version: number
		characterId: number
		name: string
		sortName: string
		rareType: number
		works: string | null
		illustratorName: string | null
		imagePath: string
	}

	export type DaphnisStaticMapIcon = {
		id: number
		version: number
		mapIconId: number
		name: string
		sortName: string
		explainText: string
		imagePath: string
	}

	export type DaphnisStaticNameplate = {
		id: number
		version: number
		nameplateId: number
		name: string
		sortName: string
		explainText: string
		imagePath: string
	}
	export type DaphnisStaticSkill = {
		id: number
		version: number
		skillId: number
		name: string
		skillVersion: number | null
		categoryId: number
		categoryName: string
	}
	export type DaphnisStaticSystemVoice = {
		id: number
		version: number
		systemVoiceId: number
		name: string
		explainText: string
		imagePath: string
	}

	export type DaphnisStaticTicket = {
		id: number
		version: number
		ticketId: number
		name: string
		type: number
		target: number
		stockMaxNum: number
		explainText: string
		imagePath: string
	}
	export type DaphnisStaticTrophy = {
		id: number
		version: number
		trophyId: number
		name: string
		explainText: string
		rareType: number
		imagePath: string | null
	}
	export type DaphnisUserOption = {
		id: number
		user: number
		key: string
		value: string | number | null
	}
	export type DaphnisWebPermissions = {
		id: number
		user: number
		username: string | null
		status: number
	}

	export type Machine = {
		id: number
		arcade: number
		serial: string
		pcbid: string | null
		board: string | null
		game: string | null
		country: string | null
		timezone: string | null
		ota_enable: boolean | null
		memo: string | null
		is_cab: boolean | null
		data: string | null
		nickname?: string
		name?: string
		user?: number
	}

	export type OngekiGpLog = {
		id: number
		user: number | null
		usedCredit: number | null
		placeName: string | null
		trxnDate: string | null
		placeId: number | null
		kind: number | null
		pattern: number | null
		currentGP: number | null
	}
	export type OngekiProfileActivity = {
		id: number
		user: number
		kind: number | null
		activityId: number | null
		sortNumber: number | null
		param1: number | null
		param2: number | null
		param3: number | null
		param4: number | null
	}
	export type OngekiProfileData = {
		id: number
		user: number
		version: number
		userName: string | null
		level: number | null
		reincarnationNum: number | null
		exp: number | null
		point: number | null
		totalPoint: number | null
		playCount: number | null
		jewelCount: number | null
		totalJewelCount: number | null
		medalCount: number | null
		playerRating: number | null
		highestRating: number | null
		battlePoint: number | null
		nameplateId: number | null
		trophyId: number | null
		cardId: number | null
		characterId: number | null
		characterVoiceNo: number | null
		tabSetting: number | null
		tabSortSetting: number | null
		cardCategorySetting: number | null
		cardSortSetting: number | null
		playedTutorialBit: number | null
		firstTutorialCancelNum: number | null
		sumTechHighScore: number | null
		sumTechBasicHighScore: number | null
		sumTechAdvancedHighScore: number | null
		sumTechExpertHighScore: number | null
		sumTechMasterHighScore: number | null
		sumTechLunaticHighScore: number | null
		sumBattleHighScore: number | null
		sumBattleBasicHighScore: number | null
		sumBattleAdvancedHighScore: number | null
		sumBattleExpertHighScore: number | null
		sumBattleMasterHighScore: number | null
		sumBattleLunaticHighScore: number | null
		eventWatchedDate: string | null
		cmEventWatchedDate: string | null
		firstGameId: string | null
		firstRomVersion: string | null
		firstDataVersion: string | null
		firstPlayDate: string | null
		lastGameId: string | null
		lastRomVersion: string | null
		lastDataVersion: string | null
		compatibleCmVersion: string | null
		lastPlayDate: string | null
		lastPlaceId: number | null
		lastPlaceName: string | null
		lastRegionId: number | null
		lastRegionName: string | null
		lastAllNetId: number | null
		lastClientId: string | null
		lastUsedDeckId: number | null
		lastPlayMusicLevel: number | null
		banStatus: number
		rivalScoreCategorySetting: number
		overDamageBattlePoint: number
		bestBattlePoint: number
		lastEmoneyBrand: number
		lastEmoneyCredit: number
		isDialogWatchedSuggestMemory: boolean
		newHighestRating: number | null
		newPlayerRating: number | null
	}
	export type OngekiProfileKop = {
		id: number
		user: number | null
		authKey: number | null
		kopId: number | null
		areaId: number | null
		totalTechScore: number | null
		totalPlatinumScore: number | null
		techRecordDate: string | null
		isTotalTechNewRecord: boolean | null
	}
	export type OngekiProfileOption = {
		id: number
		user: number
		optionSet: number | null
		speed: number | null
		mirror: number | null
		judgeTiming: number | null
		judgeAdjustment: number | null
		abort: number | null
		tapSound: number | null
		volGuide: number | null
		volAll: number | null
		volTap: number | null
		volCrTap: number | null
		volHold: number | null
		volSide: number | null
		volFlick: number | null
		volBell: number | null
		volEnemy: number | null
		volSkill: number | null
		volDamage: number | null
		colorField: number | null
		colorLaneBright: number | null
		colorLane: number | null
		colorSide: number | null
		effectDamage: number | null
		effectPos: number | null
		judgeDisp: number | null
		judgePos: number | null
		judgeBreak: number | null
		judgeHit: number | null
		platinumBreakDisp: number | null
		judgeCriticalBreak: number | null
		matching: number | null
		dispPlayerLv: number | null
		dispRating: number | null
		dispBP: number | null
		headphone: number | null
		stealthField: number | null
		colorWallBright: number | null
		fieldWall: number | null
	}
	export type OngekiProfileRating = {
		id: number
		user: number
		version: number
		type: string
		index: number
		musicId: number | null
		platinumScoreMax: number
		platinumScoreStar: number
		difficultId: number | null
		romVersionCode: number | null
		techScoreMax: number
	}
	export type OngekiProfileRatingLog = {
		id: number
		user: number
		highestRating: number | null
		newHighestRating: number | null
		dataVersion: string | null
	}

	export type OngekiProfileRecentRating = {
		id: number
		user: number
		recentRating: string | null
	}
	export type OngekiProfileRegion = {
		id: number
		user: number
		regionId: number | null
		playCount: number | null
		created: string | null
	}
	export type OngekiProfileRival = {
		id: number
		user: number | null
		rivalUserId: number | null
	}
	export type OngekiProfileTrainingRoom = {
		id: number
		user: number | null
		roomId: number | null
		authKey: number | null
		cardId: number | null
		valueDate: string | null
	}
	export type OngekiScoreBest = {
		id: number
		user: number
		musicId: number
		level: number
		playCount: number
		techScoreMax: number
		techScoreRank: number
		battleScoreMax: number
		battleScoreRank: number
		maxComboCount: number
		maxOverKill: number
		maxTeamOverKill: number
		isFullBell: number
		isFullCombo: number
		isAllBreake: number
		isLock: boolean
		clearStatus: number
		isStoryWatched: boolean
		platinumScoreMax: number
	}
	export type OngekiScorePlaylog = {
		id: number
		user: number
		sortNumber: number | null
		placeId: number | null
		placeName: string | null
		playDate: string | null
		userPlayDate: string | null
		musicId: number | null
		level: number | null
		playKind: number | null
		eventId: number | null
		eventName: string | null
		eventPoint: number | null
		playedUserId1: number | null
		playedUserId2: number | null
		playedUserId3: number | null
		playedUserName1: string | null
		playedUserName2: string | null
		playedUserName3: string | null
		playedMusicLevel1: number | null
		playedMusicLevel2: number | null
		playedMusicLevel3: number | null
		cardId1: number | null
		cardId2: number | null
		cardId3: number | null
		cardLevel1: number | null
		cardLevel2: number | null
		cardLevel3: number | null
		cardAttack1: number | null
		cardAttack2: number | null
		cardAttack3: number | null
		bossCharaId: number | null
		bossLevel: number | null
		bossAttribute: number | null
		clearStatus: number | null
		techScore: number | null
		techScoreRank: number | null
		battleScore: number | null
		battleScoreRank: number | null
		maxCombo: number | null
		judgeMiss: number | null
		judgeHit: number | null
		judgeBreak: number | null
		judgeCriticalBreak: number | null
		rateTap: number | null
		rateHold: number | null
		rateFlick: number | null
		rateSideTap: number | null
		rateSideHold: number | null
		bellCount: number | null
		totalBellCount: number | null
		damageCount: number | null
		overDamage: number | null
		isTechNewRecord: number | null
		isBattleNewRecord: number | null
		isOverDamageNewRecord: boolean | null
		isFullCombo: number
		isFullBell: number
		isAllBreak: number
		playerRating: number | null
		battlePoint: number | null
		title?: string
		techScoreMax: number
		noteCount: number
		platinumScore: number | null
		platinumScoreMax: number
		platinumScoreStar: number
	}
	export type OngekiScoreTechCount = {
		id: number
		user: number
		levelId: number
		allBreakCount: number | null
		allBreakPlusCount: number | null
	}
	export type OngekiSessionLog = {
		id: number
		user: number | null
		sortNumber: number | null
		placeId: number | null
		playDate: string | null
		userPlayDate: string | null
		isPaid: boolean | null
	}
	export type OngekiStaticCards = {
		id: number
		version: number
		cardId: number
		name: string
		charaId: number
		nickName: string | null
		school: string
		attribute: string
		gakunen: string
		rarity: number
		levelParam: string
		skillId: number
		choKaikaSkillId: number
		cardNumber: string | null
		opt: number | null
		imagePath: string | null
	}
	export type OngekiStaticClientTestmode = {
		id: number
		regionId: number
		placeId: number
		clientId: string
		updateDate: string
		isDelivery: boolean
		groupId: number
		groupRole: number
		continueMode: number
		selectMusicTime: number
		advertiseVolume: number
		eventMode: number
		eventMusicNum: number
		patternGp: number
		limitGp: number
		maxLeverMovable: number
		minLeverMovable: number
	}
	export type OngekiStaticEvents = {
		id: number
		version: number | null
		eventId: number | null
		type: number | null
		name: string | null
		startDate: string | null
		enabled: boolean
		endDate: string
	}
	export type OngekiStaticGachaCards = {
		id: number
		gachaId: number
		cardId: number
		rarity: number
		weight: number
		isPickup: boolean
		isSelect: boolean
	}
	export type OngekiStaticGachas = {
		id: number
		version: number
		gachaId: number
		gachaName: string
		type: number
		kind: number
		isCeiling: boolean
		maxSelectPoint: number
		ceilingCnt: number
		changeRateCnt1: number
		changeRateCnt2: number
		startDate: string | null
		endDate: string | null
		noticeStartDate: string | null
		noticeEndDate: string | null
		convertEndDate: string | null
	}

	export type OngekiStaticGamePoint = {
		id: number
		type: number
		cost: number
		startDate: string
		endDate: string
	}

	export type OngekiStaticMusic = {
		id: number
		version: number | null
		songId: number | null
		chartId: number | null
		title: string | null
		artist: string | null
		genre: string | null
		level: number | null
		jacketPath: string
	}

	export type OngekiStaticMusicRankingList = {
		id: number
		version: number
		musicId: number
		point: number
		userName: string | null
	}

	export type OngekiStaticPresentList = {
		id: number
		version: number
		presentId: number
		presentName: string
		rewardId: number
		stock: number
		message: string | null
		startDate: string
		endDate: string
	}
	export type OngekiStaticRewards = {
		id: number
		version: number
		rewardId: number
		rewardName: string
		itemKind: number
		itemId: number
	}
	export type OngekiStaticTechMusic = {
		id: number
		version: number
		eventId: number
		musicId: number
		level: number
	}
	export type OngekiTechEventRanking = {
		id: number
		user: number
		version: number
		date: string | null
		eventId: number
		rank: number | null
		totalPlatinumScore: number
		totalTechScore: number
	}

	export type OngekiUserBoss = {
		id: number
		user: number | null
		musicId: number | null
		damage: number | null
		isclear: number | null
		eventId: number | null
	}
	export type OngekiUserCard = {
		id: number
		user: number | null
		cardId: number | null
		digitalStock: number | null
		analogStock: number | null
		level: number | null
		maxLevel: number | null
		exp: number | null
		printCount: number | null
		useCount: number | null
		isNew: boolean | null
		kaikaDate: string | null
		choKaikaDate: string | null
		skillId: number | null
		isAcquired: number | null
		created: string | null
	}
	export type OngekiUserChapter = {
		id: number
		user: number | null
		chapterId: number | null
		jewelCount: number | null
		isStoryWatched: boolean | null
		isclear: number | null
		lastPlayMusicId: number | null
		lastPlayMusicCategory: number | null
		lastPlayMusicLevel: number | null
		skipTiming1: number | null
		skipTiming2: number | null
	}
	export type OngekiUserCharacter = {
		id: number
		user: number | null
		characterId: number | null
		costumeId: number | null
		attachmentId: number | null
		playCount: number | null
		intimateLevel: number | null
		intimateCount: number | null
		intimateCountRewarded: number | null
		intimateCountDate: string | null
		isNew: boolean | null
	}

	export type OngekiUserDeck = {
		id: number
		user: number | null
		deckId: number | null
		cardId1: number | null
		cardId2: number | null
		cardId3: number | null
	}
	export type OngekiUserEventMusic = {
		id: number
		user: number | null
		eventId: number | null
		type: number | null
		musicId: number | null
		level: number | null
		techScoreMax: number
		platinumScoreMax: number
		techRecordDate: string | null
		isTechNewRecord: boolean | null
	}
	export type OngekiUserEventPoint = {
		id: number
		user: number | null
		eventId: number | null
		point: number | null
		isRankingRewarded: boolean | null
		version: number
		rank: number | null
		type: number
		date: string | null
	}
	export type OngekiUserGacha = {
		id: number
		user: number
		gachaId: number
		totalGachaCnt: number
		ceilingGachaCnt: number
		selectPoint: number
		useSelectPoint: number
		dailyGachaCnt: number
		fiveGachaCnt: number
		elevenGachaCnt: number
		dailyGachaDate: string
	}

	export type OngekiUserGachaSupply = {
		id: number
		user: number
		cardId: number
	}
	export type OngekiUserItem = {
		id: number
		user: number | null
		itemKind: number | null
		itemId: number | null
		stock: number | null
		isValid: boolean | null
	}
	export type OngekiUserLoginBonus = {
		id: number
		user: number | null
		bonusId: number | null
		bonusCount: number | null
		lastUpdateDate: string | null
	}
	export type OngekiUserMemoryChapter = {
		id: number
		user: number | null
		chapterId: number | null
		gaugeId: number | null
		gaugeNum: number | null
		jewelCount: number | null
		isStoryWatched: boolean | null
		isBossWatched: boolean | null
		isDialogWatched: boolean | null
		isEndingWatched: boolean | null
		isclear: number | null
		lastPlayMusicId: number | null
		lastPlayMusicLevel: number | null
		lastPlayMusicCategory: number | null
	}
	export type OngekiUserMissionPoint = {
		id: number
		user: number | null
		eventId: number | null
		point: number | null
		version: number
	}
	export type OngekiUserMusicItem = {
		id: number
		user: number | null
		musicId: number | null
		status: number | null
	}
	export type OngekiUserPrintDetail = {
		id: number
		user: number
		cardId: number
		cardType: number
		printDate: string
		serialId: string
		placeId: number
		clientId: string
		printerSerialId: string
		isHolograph: boolean
		isAutographed: boolean
		printOption1: boolean
		printOption2: boolean
		printOption3: boolean
		printOption4: boolean
		printOption5: boolean
		printOption6: boolean
		printOption7: boolean
		printOption8: boolean
		printOption9: boolean
		printOption10: boolean
	}
	export type OngekiUserScenario = {
		id: number
		user: number | null
		scenarioId: number | null
		playCount: number | null
	}
	export type OngekiUserStory = {
		id: number
		user: number | null
		storyId: number | null
		jewelCount: number | null
		lastChapterId: number | null
		lastPlayMusicId: number | null
		lastPlayMusicCategory: number | null
		lastPlayMusicLevel: number | null
	}
	export type OngekiUserTechEvent = {
		id: number
		user: number | null
		eventId: number | null
		totalTechScore: number | null
		totalPlatinumScore: number | null
		techRecordDate: string | null
		isRankingRewarded: boolean | null
		isTotalTechNewRecord: boolean | null
		version: number
	}
	export type OngekiUserTradeItem = {
		id: number
		user: number | null
		chapterId: number | null
		tradeItemId: number | null
		tradeCount: number | null
	}

	export type Mai2ItemCard = {
		id: number
		user: number
		cardId: number | null
		cardTypeId: number | null
		charaId: number | null
		mapId: number | null
		startDate: string | null
		endDate: string | null
	}

	export type Mai2ItemCharacter = {
		id: number
		user: number
		characterId: number | null
		level: number | null
		awakening: number | null
		useCount: number | null
		point: number | null
	}

	export type Mai2ItemCharge = {
		id: number
		user: number
		chargeId: number | null
		stock: number | null
		purchaseDate: string | null
		validDate: string | null
	}
	export type Mai2ItemFavorite = {
		id: number
		user: number
		itemKind: number | null
		itemIdList: string | null
	}
	export type Mai2ItemFavoriteMusic = {
		id: number
		user: number
		musicId: number
		orderId: number | null
	}

	export type Mai2ItemFriendSeasonRanking = {
		id: number
		user: number
		seasonId: number | null
		point: number | null
		rank: number | null
		rewardGet: boolean | null
		userName: string | null
		recordDate: string | null
	}

	export type Mai2ItemItem = {
		id: number
		user: number
		itemId: number | null
		itemKind: number | null
		stock: number | null
		isValid: boolean | null
	}

	export type Mai2ItemLoginBonus = {
		id: number
		user: number
		bonusId: number | null
		point: number | null
		isCurrent: boolean | null
		isComplete: number
	}

	export type Mai2ItemMap = {
		id: number
		user: number
		mapId: number | null
		distance: number | null
		isLock: boolean | null
		isclear: number | null
		isComplete: boolean | null
	}

	export type Mai2ItemPresent = {
		id: number
		version: number | null
		user: number | null
		itemKind: number
		itemId: number
		stock: number
		startDate: string | null
		endDate: string | null
	}

	export type Mai2ItemPrintDetail = {
		id: number
		user: number
		orderId: number | null
		printNumber: number | null
		printDate: string | null
		serialId: string | null
		placeId: number | null
		clientId: string | null
		printerSerialId: string | null
		cardRomVersion: number | null
		isHolograph: boolean | null
		printOption1: boolean | null
		printOption2: boolean | null
		printOption3: boolean | null
		printOption4: boolean | null
		printOption5: boolean | null
		printOption6: boolean | null
		printOption7: boolean | null
		printOption8: boolean | null
		printOption9: boolean | null
		printOption10: boolean | null
		created: string | null
	}

	export type Mai2Playlog = {
		id: number
		user: number
		userId: number | null
		orderId: number | null
		playlogId: number | null
		version: number | null
		placeId: number | null
		placeName: string | null
		loginDate: number | null
		playDate: string | null
		userPlayDate: string | null
		type: number | null
		musicId: number | null
		level: number | null
		trackNo: number | null
		vsMode: number | null
		vsUserName: string | null
		vsStatus: number | null
		vsUserRating: number | null
		vsUserAchievement: number | null
		vsUserGradeRank: number | null
		vsRank: number | null
		playerNum: number | null
		playedUserId1: number | null
		playedUserName1: string | null
		playedMusicLevel1: number | null
		playedUserId2: number | null
		playedUserName2: string | null
		playedMusicLevel2: number | null
		playedUserId3: number | null
		playedUserName3: string | null
		playedMusicLevel3: number | null
		characterId1: number | null
		characterLevel1: number | null
		characterAwakening1: number | null
		characterId2: number | null
		characterLevel2: number | null
		characterAwakening2: number | null
		characterId3: number | null
		characterLevel3: number | null
		characterAwakening3: number | null
		characterId4: number | null
		characterLevel4: number | null
		characterAwakening4: number | null
		characterId5: number | null
		characterLevel5: number | null
		characterAwakening5: number | null
		achievement: number | null
		deluxscore: number | null
		scoreRank: number | null
		maxCombo: number | null
		totalCombo: number | null
		maxSync: number | null
		totalSync: number | null
		tapCriticalPerfect: number | null
		tapPerfect: number | null
		tapGreat: number | null
		tapGood: number | null
		tapMiss: number | null
		holdCriticalPerfect: number | null
		holdPerfect: number | null
		holdGreat: number | null
		holdGood: number | null
		holdMiss: number | null
		slideCriticalPerfect: number | null
		slidePerfect: number | null
		slideGreat: number | null
		slideGood: number | null
		slideMiss: number | null
		touchCriticalPerfect: number | null
		touchPerfect: number | null
		touchGreat: number | null
		touchGood: number | null
		touchMiss: number | null
		breakCriticalPerfect: number | null
		breakPerfect: number | null
		breakGreat: number | null
		breakGood: number | null
		breakMiss: number | null
		isTap: boolean | null
		isHold: boolean | null
		isSlide: boolean | null
		isTouch: boolean | null
		isBreak: boolean | null
		isCriticalDisp: boolean | null
		isFastLateDisp: boolean | null
		fastCount: number | null
		lateCount: number | null
		isAchieveNewRecord: boolean | null
		isDeluxscoreNewRecord: boolean | null
		comboStatus: number | null
		syncStatus: number | null
		isclear: number | null
		beforeRating: number | null
		afterRating: number | null
		beforeGrade: number | null
		afterGrade: number | null
		afterGradeRank: number | null
		beforeDeluxRating: number | null
		afterDeluxRating: number | null
		isPlayTutorial: boolean | null
		isEventMode: boolean | null
		isFreedomMode: boolean | null
		playMode: number | null
		isNewFree: boolean | null
		extNum1: number | null
		extNum2: number | null
		extNum4: number | null
		extBool1: boolean | null
		trialPlayAchievement: number | null
	}

	export type Mai2Playlog2p = {
		id: number
		user: number
		userId1: number | null
		userId2: number | null
		userName1: string | null
		userName2: string | null
		regionId: number | null
		placeId: number | null
		user2pPlaylogDetailList: string | null
	}

	export type Mai2ProfileActivity = {
		id: number
		user: number
		kind: number | null
		activityId: number | null
		param1: number | null
		param2: number | null
		param3: number | null
		param4: number | null
		sortNumber: number | null
	}

	export type Mai2ProfileConsecLogins = {
		id: number
		user: number
		version: number
		logins: number | null
	}

	export type Mai2ProfileDetail = {
		id: number
		user: number
		version: number
		userName: string | null
		isNetMember: number | null
		iconId: number | null
		plateId: number | null
		titleId: number | null
		partnerId: number | null
		frameId: number | null
		selectMapId: number | null
		totalAwake: number | null
		gradeRating: number | null
		musicRating: number | null
		playerRating: number | null
		highestRating: number | null
		gradeRank: number | null
		classRank: number | null
		courseRank: number | null
		charaSlot: string | null
		charaLockSlot: string | null
		contentBit: number | null
		playCount: number | null
		currentPlayCount: number | null
		renameCredit: number | null
		mapStock: number | null
		eventWatchedDate: string | null
		lastGameId: string | null
		lastRomVersion: string | null
		lastDataVersion: string | null
		lastLoginDate: string | null
		lastPairLoginDate: string | null
		lastPlayDate: string | null
		lastTrialPlayDate: string | null
		lastPlayCredit: number | null
		lastPlayMode: number | null
		lastPlaceId: number | null
		lastPlaceName: string | null
		lastAllNetId: number | null
		lastRegionId: number | null
		lastRegionName: string | null
		lastClientId: string | null
		lastCountryCode: string | null
		lastSelectEMoney: number | null
		lastSelectTicket: number | null
		lastSelectCourse: number | null
		lastCountCourse: number | null
		firstGameId: string | null
		firstRomVersion: string | null
		firstDataVersion: string | null
		firstPlayDate: string | null
		compatibleCmVersion: string | null
		dailyBonusDate: string | null
		dailyCourseBonusDate: string | null
		playVsCount: number | null
		playSyncCount: number | null
		winCount: number | null
		helpCount: number | null
		comboCount: number | null
		totalDeluxscore: number | null
		totalBasicDeluxscore: number | null
		totalAdvancedDeluxscore: number | null
		totalExpertDeluxscore: number | null
		totalMasterDeluxscore: number | null
		totalReMasterDeluxscore: number | null
		totalSync: number | null
		totalBasicSync: number | null
		totalAdvancedSync: number | null
		totalExpertSync: number | null
		totalMasterSync: number | null
		totalReMasterSync: number | null
		totalAchievement: number | null
		totalBasicAchievement: number | null
		totalAdvancedAchievement: number | null
		totalExpertAchievement: number | null
		totalMasterAchievement: number | null
		totalReMasterAchievement: number | null
		playerOldRating: number | null
		playerNewRating: number | null
		dateTime: number | null
		banState: number | null
		point: number | null
		totalPoint: number | null
		friendRegistSkip: number | null
	}

	export type Mai2ProfileExtend = {
		id: number
		user: number
		version: number
		selectMusicId: number | null
		selectDifficultyId: number | null
		categoryIndex: number | null
		musicIndex: number | null
		extraFlag: number | null
		selectScoreType: number | null
		extendContentBit: number | null
		isPhotoAgree: boolean | null
		isGotoCodeRead: boolean | null
		selectResultDetails: boolean | null
		selectResultScoreViewType: number | null
		sortCategorySetting: number | null
		sortMusicSetting: number | null
		selectedCardList: string | null
		encountMapNpcList: string | null
		playStatusSetting: number | null
	}

	export type Mai2ProfileGhost = {
		id: number
		user: number
		version_int: number
		name: string | null
		iconId: number | null
		plateId: number | null
		titleId: number | null
		rate: number | null
		udemaeRate: number | null
		courseRank: number | null
		classRank: number | null
		classValue: number | null
		playDatetime: string | null
		shopId: number | null
		regionCode: number | null
		typeId: number | null
		musicId: number | null
		difficulty: number | null
		version: number | null
		resultBitList: string | null
		resultNum: number | null
		achievement: number | null
	}

	export type Mai2ProfileOption = {
		id: number
		user: number
		version: number
		selectMusicId: number | null
		optionKind: number | null
		noteSpeed: number | null
		slideSpeed: number | null
		touchSpeed: number | null
		tapDesign: number | null
		tapSe: number | null
		holdDesign: number | null
		slideDesign: number | null
		starType: number | null
		outlineDesign: number | null
		noteSize: number | null
		slideSize: number | null
		touchSize: number | null
		starRotate: number | null
		dispCenter: number | null
		outFrameType: number | null
		dispChain: number | null
		dispRate: number | null
		dispBar: number | null
		touchEffect: number | null
		submonitorAnimation: number | null
		submonitorAchive: number | null
		submonitorAppeal: number | null
		matching: number | null
		trackSkip: number | null
		brightness: number | null
		mirrorMode: number | null
		dispJudge: number | null
		dispJudgePos: number | null
		dispJudgeTouchPos: number | null
		adjustTiming: number | null
		judgeTiming: number | null
		ansVolume: number | null
		tapHoldVolume: number | null
		criticalSe: number | null
		breakSe: number | null
		breakVolume: number | null
		exSe: number | null
		exVolume: number | null
		slideSe: number | null
		slideVolume: number | null
		breakSlideVolume: number | null
		touchVolume: number | null
		touchHoldVolume: number | null
		damageSeVolume: number | null
		headPhoneVolume: number | null
		sortTab: number | null
		sortMusic: number | null
	}

	export type Mai2ProfileRating = {
		id: number
		user: number
		version: number
		rating: number | null
		ratingList: string | null
		newRatingList: string | null
		nextRatingList: string | null
		nextNewRatingList: string | null
		udemae: string | null
	}

	export type Mai2ProfileRegion = {
		id: number
		user: number
		regionId: number | null
		playCount: number | null
		created: string | null
	}

	export type Mai2ScoreBest = {
		id: number
		user: number
		musicId: number | null
		level: number | null
		playCount: number | null
		achievement: number | null
		comboStatus: number | null
		syncStatus: number | null
		deluxscoreMax: number | null
		scoreRank: number | null
		extNum1: number | null
	}

	export type Mai2ScoreCourse = {
		id: number
		user: number
		courseId: number | null
		isLastClear: boolean | null
		totalRestlife: number | null
		totalAchievement: number | null
		totalDeluxscore: number | null
		playCount: number | null
		clearDate: string | null
		lastPlayDate: string | null
		bestAchievement: number | null
		bestAchievementDate: string | null
		bestDeluxscore: number | null
		bestDeluxscoreDate: string | null
	}

	export type Mai2StaticCards = {
		id: number
		version: number
		cardId: number
		cardName: string
		startDate: string | null
		endDate: string | null
		noticeStartDate: string | null
		noticeEndDate: string | null
		enabled: boolean | null
	}

	export type Mai2StaticEvent = {
		id: number
		version: number
		eventId: number | null
		type: number | null
		name: string | null
		startDate: string | null
		enabled: boolean | null
	}

	export type Mai2StaticMusic = {
		id: number
		version: number
		songId: number | null
		chartId: number | null
		title: string | null
		artist: string | null
		genre: string | null
		bpm: number | null
		addedVersion: string | null
		difficulty: number | null
		level: number | null
		noteDesigner: string | null
		jacketPath: string | null
	}

	export type Mai2StaticTicket = {
		id: number
		version: number
		ticketId: number | null
		kind: number | null
		name: string | null
		price: number | null
		enabled: boolean | null
	}

	export type Mai2UserIntimate = {
		id: number
		user: number
		partnerId: number
		intimateLevel: number
		intimateCountRewarded: number
	}

	export type Mai2UserRival = {
		id: number
		user: number
		rival: number
		show: boolean
	}

	export type IdacProfile = {
		id: number
		user: number | null
		version: number
		username: string | null
		country: number | null
		store: number | null
		team_id: number | null
		total_play: number | null
		daily_play: number | null
		day_play: number | null
		mileage: number | null
		asset_version: number | null
		last_play_date: string | null
		mytitle_id: number | null
		mytitle_efffect_id: number | null
		sticker_id: number | null
		sticker_effect_id: number | null
		papercup_id: number | null
		tachometer_id: number | null
		aura_id: number | null
		aura_color_id: number | null
		aura_line_id: number | null
		bgm_id: number | null
		keyholder_id: number | null
		start_menu_bg_id: number | null
		use_car_id: number | null
		use_style_car_id: number | null
		bothwin_count: number | null
		bothwin_score: number | null
		subcard_count: number | null
		vs_history: number | null
		stamp_key_assign_0: number | null
		stamp_key_assign_1: number | null
		stamp_key_assign_2: number | null
		stamp_key_assign_3: number | null
		name_change_category: number | null
		factory_disp: number | null
		create_date: string | null
		cash: number | null
		dressup_point: number | null
		avatar_point: number | null
		total_cash: number | null
	}

	export type IdacProfileConfig = {
		id: number
		user: number | null
		config_id: number | null
		steering_intensity: number | null
		transmission_type: number | null
		default_viewpoint: number | null
		favorite_bgm: number | null
		bgm_volume: number | null
		se_volume: number | null
		master_volume: number | null
		store_battle_policy: number | null
		battle_onomatope_display: number | null
		cornering_guide: number | null
		minimap: number | null
		line_guide: number | null
		ghost: number | null
		race_exit: number | null
		result_skip: number | null
		stamp_select_skip: number | null
		favorite_bgm_list: string | null
		break_flag: number | null
		visible_my_stats: number | null
		visible_rival_stats: number | null
	}

	export type IdacProfileAvatar = {
		id: number
		user: number | null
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

	export type IdacProfileRank = {
		id: number
		user: number | null
		version: number
		story_rank_exp: number | null
		story_rank: number | null
		time_trial_rank_exp: number | null
		time_trial_rank: number | null
		online_battle_rank_exp: number | null
		online_battle_rank: number | null
		store_battle_rank_exp: number | null
		store_battle_rank: number | null
		theory_exp: number | null
		theory_rank: number | null
		pride_group_id: number | null
		pride_point: number | null
		grade_exp: number | null
		grade: number | null
		max_attained_online_battle_rank: number | null
		max_attained_pride_point: number | null
	}

	export type IdacProfileStock = {
		id: number
		user: number | null
		version: number
		mytitle_list: string | null
		avatar_face_list: string | null
		avatar_eye_list: string | null
		avatar_hair_list: string | null
		avatar_body_list: string | null
		avatar_mouth_list: string | null
		avatar_glasses_list: string | null
		avatar_face_accessory_list: string | null
		avatar_body_accessory_list: string | null
		avatar_behind_list: string | null
		avatar_bg_list: string | null
		avatar_effect_list: string | null
		avatar_special_list: string | null
		stamp_list: string | null
		keyholder_list: string | null
		papercup_list: string | null
		tachometer_list: string | null
		aura_list: string | null
		aura_color_list: string | null
		aura_line_list: string | null
		bgm_list: string | null
		dx_color_list: string | null
		start_menu_bg_list: string | null
		under_neon_list: string | null
	}

	export type IdacUserCar = {
		id: number
		user: number | null
		version: number
		car_id: number | null
		style_car_id: number | null
		color: number | null
		bureau: number | null
		kana: number | null
		s_no: number | null
		l_no: number | null
		car_flag: number | null
		tune_point: number | null
		tune_level: number | null
		tune_parts: number | null
		infinity_tune: number | null
		online_vs_win: number | null
		pickup_seq: number | null
		purchase_seq: number | null
		color_stock_list: string | null
		parts_stock_list: string | null
		parts_set_equip_list: string | null
		parts_list: string | null
		equip_parts_count: number | null
		total_car_parts_count: number | null
		use_count: number | null
		story_use_count: number | null
		timetrial_use_count: number | null
		vs_use_count: number | null
		net_vs_use_count: number | null
		theory_use_count: number | null
		car_mileage: number | null
	}

	export type IdacUserTimeTrial = {
		id: number
		user: number | null
		version: number
		style_car_id: number | null
		course_id: number | null
		eval_id: number | null
		goal_time: number | null
		section_time_1: number | null
		section_time_2: number | null
		section_time_3: number | null
		section_time_4: number | null
		mission: number | null
		play_dt: string | null
	}

	export type CozynetStaticIdacCar = {
		id: number
		version: number
		carId: number
		makerId: number
		makerName: string | null
		name: string
		shortName: string
		imagePath: string | null
	}

	export type CozynetStaticIdacCarColor = {
		id: number
		version: number
		carId: number
		colorNumber: number
		category: string
		colorId: number
		name: string
	}

	export type CozynetStaticIdacCarPart = {
		id: number
		version: number
		carId: number
		partId: number
		name: string
		isSet: number
		categoryId: number | null
		makerId: number
	}

	export type CozynetStaticIdacCourse = {
		id: number
		version: number
		courseId: number
		name: string
		shortName: string
		direction: string
		distance: string
		layout: string
		sortOrder: number
		imagePath: string | null
	}

	export type CozynetStaticIdacAvatar = {
		id: number
		version: number
		category: string
		itemId: number
		name: string
		rarity: string
		imagePath: string | null
	}

	export type CozynetStaticIdacTitle = {
		id: number
		version: number
		titleId: number
		name: string
		explainText: string
		imagePath: string | null
	}

	export type CozynetStaticIdacMusic = {
		id: number
		version: number
		musicId: number
		rewardId: number | null
		title: string
		artist: string
		imagePath: string | null
	}

	export type CozynetStaticIdacChapter = {
		id: number
		version: number
		chapterId: number
		name: string
		imagePath: string | null
	}

	export type CozynetStaticIdacEpisode = {
		id: number
		version: number
		episodeId: number
		number: string
		name: string
	}

	export type CozynetStaticIdacItem = {
		id: number
		version: number
		category: string
		itemId: number
		name: string | null
		minValue: number | null
		imagePath: string | null
	}
}

// Probably a better way of doing this...
// Going to map over these keys for getting user versions without needing
// to know each game version key
export enum DaphnisUserOptionVersionKey {
	Chunithm = "chunithm_version",
	Ongeki = "ongeki_version",
	MaimaiDX = "maimaidx_version",
	Idac = "idac_version"
}

/**
 * The set of keys for cozynet_user_option table
 */
export enum DaphnisUserOptionKey {
	OngekiVersion = DaphnisUserOptionVersionKey.Ongeki,
	ChunithmVersion = DaphnisUserOptionVersionKey.Chunithm,
	MaimaiDXVersion = DaphnisUserOptionVersionKey.MaimaiDX,
	IdacVersion = DaphnisUserOptionVersionKey.Idac,
	hasAdmin = "has_admin",
	hasUpload = "has_upload",
	hasDownload = "has_download",
	hasSpecial = "has_special",
	MaxTickets = "max_tickets",
	UnlockAllSongs = "unlock_all_songs",
	PopnForceUnlockSongs = "popn_force_unlock_songs",
	PopnMusicPhase = "popn_music_phase",
	PopnExtraStagePhase = "popn_extra_stage_phase",
	PopnTataitePonponPhase = "popn_tataite_ponpon_phase",
	PopnForceUnlockDeco = "popn_force_unlock_deco",
	PopnEnableTimePlayMode = "popn_enable_time_play_mode",
	PopnEnableLicenses = "popn_enable_licenses",
	HideAimeCard = "hide_aime_card"
}
