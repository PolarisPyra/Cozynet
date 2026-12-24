// Package ongeki is the O.N.G.E.K.I. title (titles/ongeki).
package ongeki

// Constants from const.py (OngekiConstants).
const (
	GameCode   = "SDDT"
	ConfigName = "ongeki.yaml"

	VerOngeki             = 0
	VerOngekiPlus         = 1
	VerOngekiSummer       = 2
	VerOngekiSummerPlus   = 3
	VerOngekiRed          = 4
	VerOngekiRedPlus      = 5
	VerOngekiBright       = 6
	VerOngekiBrightMemory = 7
	VerOngekiRefresh      = 8
	VerOngekiRefreshAct2  = 9 // not in ARTEMiS
)

// EvtTypes is the EVT_TYPES enum: name to value (Enum numbering starts at 1).
var EvtTypes = enumFrom1(
	"None",
	"Announcement",
	"Movie",
	"AddMyList",
	"UnlockChapter",
	"JewelEvent",
	"RankingEvent",
	"AcceptRankingEvent",
	"UnlockMusic",
	"UnlockCard",
	"UnlockTrophy",
	"UnlockNamePlate",
	"UnlockLimitBreakItem",
	"MissionEvent",
	"DailyBonus",
	"UnlockBossLockEarly",
	"UnlockPurchaseItem",
	"TechChallengeEvent",
	"AcceptTechChallengeEvent",
	"SilverJewelEvent",
	"MapEvent",
	"Max",
)

// RewardTypes is the REWARD_TYPES enum (numbering starts at 1).
var RewardTypes = enumFrom1(
	"Card",
	"NamePlate",
	"Trophy",
	"LimitBreakItem",
	"AlmightyJewel",
	"Money",
	"Music",
	"ProfileVoice",
	"Present",
	"ChapterJewel",
	"GachaTicket",
	"KaikaItem",
	"ExpUpItem",
	"IntimateUpItem",
	"BookItem",
	"SystemVoice",
	"Costume",
	"Medal",
	"Attachment",
	"UnlockItem",
	"Sizuku",
	"Max",
	"None",
)

func enumFrom1(names ...string) map[string]int64 {
	m := make(map[string]int64, len(names))
	for i, n := range names {
		m[n] = int64(i + 1)
	}
	return m
}

// CMGachaKinds is CM_GACHA_KINDS.
var CMGachaKinds = map[string]int64{
	"Normal":              0,
	"Pickup":              1,
	"BonusRestored":       2,
	"Free":                3,
	"PickupBonusRestored": 4,
}

// RarityTypes is RARITY_TYPES.
var RarityTypes = map[string]int64{
	"N":      0,
	"R":      1,
	"SR":     2,
	"SSR":    3,
	"SRPlus": 12,
}

// DiffName is DIFF_NAME. The game expects the server to give Lunatic an ID
// of 10, while the game uses 4 internally... except in Music.xml.
var DiffName = map[string]int64{
	"Basic":    0,
	"Advanced": 1,
	"Expert":   2,
	"Master":   3,
	"Lunatic":  10,
}

// VersionNames is VERSION_NAMES.
var VersionNames = []string{
	"ONGEKI",
	"ONGEKI +",
	"ONGEKI SUMMER",
	"ONGEKI SUMMER +",
	"ONGEKI R.E.D.",
	"ONGEKI R.E.D. +",
	"ONGEKI bright",
	"ONGEKI bright MEMORY",
	"ONGEKI Re:Fresh",
	"ONGEKI Re:Fresh Act.2",
}

// GameVerToString is game_ver_to_string. Like the Python tuple index it
// panics on an out of range version.
func GameVerToString(ver int) string { return VersionNames[ver] }
