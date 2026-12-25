// Package mai2 is the port of titles/mai2 (maimai and maimai DX).
package mai2

// Mai2Constants (const.py).
const (
	DateTimeFormat = "%Y-%m-%d %H:%M:%S"

	GameCode         = "SBXL"
	GameCodeGreen    = "SBZF"
	GameCodeOrange   = "SDBM"
	GameCodePink     = "SDCQ"
	GameCodeMurasaki = "SDDK"
	GameCodeMilk     = "SDDZ"
	GameCodeFinale   = "SDEY"
	GameCodeDX       = "SDEZ"
	GameCodeDXInt    = "SDGA"
	GameCodeDXCN     = "SDGB"

	ConfigName = "mai2.yaml"

	VerMaimai             = 0
	VerMaimaiPlus         = 1
	VerMaimaiGreen        = 2
	VerMaimaiGreenPlus    = 3
	VerMaimaiOrange       = 4
	VerMaimaiOrangePlus   = 5
	VerMaimaiPink         = 6
	VerMaimaiPinkPlus     = 7
	VerMaimaiMurasaki     = 8
	VerMaimaiMurasakiPlus = 9
	VerMaimaiMilk         = 10
	VerMaimaiMilkPlus     = 11
	VerMaimaiFinale       = 12

	VerMaimaiDX             = 13
	VerMaimaiDXPlus         = 14
	VerMaimaiDXSplash       = 15
	VerMaimaiDXSplashPlus   = 16
	VerMaimaiDXUniverse     = 17
	VerMaimaiDXUniversePlus = 18
	VerMaimaiDXFestival     = 19
	VerMaimaiDXFestivalPlus = 20
	VerMaimaiDXBuddies      = 21
	VerMaimaiDXBuddiesPlus  = 22
	VerMaimaiDXPrism        = 23
	VerMaimaiDXPrismPlus    = 24
	VerMaimaiDXCircle       = 25
	VerMaimaiDXCirclePlus   = 26
	VerMaimaiDXMagical      = 27
)

// Grade is Mai2Constants.GRADE.
var Grade = map[string]int{
	"D": 0, "C": 1, "B": 2, "BB": 3, "BBB": 4, "A": 5, "AA": 6, "AAA": 7,
	"S": 8, "S+": 9, "SS": 10, "SS+": 11, "SSS": 12, "SSS+": 13,
}

// FC is Mai2Constants.FC.
var FC = map[string]int{"None": 0, "FC": 1, "FC+": 2, "AP": 3, "AP+": 4}

// Sync is Mai2Constants.SYNC.
var Sync = map[string]int{"None": 0, "FS": 1, "FS+": 2, "FDX": 3, "FDX+": 4}

// KaleidxscopeKeyCondition is Mai2Constants.KALEIDXSCOPE_KEY_CONDITION.
var KaleidxscopeKeyCondition = map[int][]int64{
	1: {
		11009, 11008, 11100, 11097, 11098, 11099, 11163, 11162, 11161, 11228,
		11229, 11231, 11463, 11464, 11465, 11538, 11539, 11541, 11620, 11622,
		11623, 11737, 11738, 11164, 11230, 11466, 11540, 11621, 11739,
	},
	// 青の扉: Played 29 songs
	2: {11102, 11234, 11300, 11529, 11542, 11612},
	// 白の扉: set Frame as "Latent Kingdom" (459504), play 3 or 4 songs by the composer 大国奏音 in 1 pc
	3: {},
	// 紫の扉: JP: need to enter redeem code 51090942171709440000
	4: {11023, 11106, 11221, 11222, 11300, 11374, 11458, 11523, 11619, 11663, 11746},
	// 黑の扉: Played 11 songs
	5: {11003, 11095, 11152, 11224, 11296, 11375, 11452, 11529, 11608, 11669, 11736, 11806},
	// 黄の扉: Use random selection to play one of the songs
	6: {212, 213, 337, 270, 271, 11504, 339, 453, 11336, 11852},
	// 赤の扉: Played 10 songs
	7: {},
	// PRISM TOWER: Get the key after clearing six doors.
	8: {},
	// KALEIDXSCOPE_FIRST_STAGE: Clear Prism Tower
	9: {},
	// 希望の扉: CLEAR KALEIDXSCOPE_FIRST_STAGE
	10: {},
	// KALEIDXSCOPE_SECOND_STAGE: JP: scan the DXPASS of 希望の鍵, will automatically unlock after clearing 希望の扉 in artemis
}

// VersionString is Mai2Constants.VERSION_STRING.
var VersionString = []string{
	"maimai",
	"maimai PLUS",
	"maimai GreeN",
	"maimai GreeN PLUS",
	"maimai ORANGE",
	"maimai ORANGE PLUS",
	"maimai PiNK",
	"maimai PiNK PLUS",
	"maimai MURASAKi",
	"maimai MURASAKi PLUS",
	"maimai MiLK",
	"maimai MiLK PLUS",
	"maimai FiNALE",
	"maimai DX",
	"maimai DX PLUS",
	"maimai DX Splash",
	"maimai DX Splash PLUS",
	"maimai DX UNiVERSE",
	"maimai DX UNiVERSE PLUS",
	"maimai DX FESTiVAL",
	"maimai DX FESTiVAL PLUS",
	"maimai DX BUDDiES",
	"maimai DX BUDDiES PLUS",
	"maimai DX PRiSM",
	"maimai DX PRiSM PLUS",
	"maimai DX CiRCLE",
	"maimai DX CiRCLE PLUS",
	"maimai DX MAGiCAL",
}

// GameVerToString is Mai2Constants.game_ver_to_string. Like the Python tuple
// index it panics for an out of range version.
func GameVerToString(ver int) string { return VersionString[ver] }
