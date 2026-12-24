package idac

import (
	"cmp"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"path"
	"slices"
	"strconv"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/unreal"
)

const pakRoot = "GameProject/Content/IND/"

// placeholders are textures the game has only the word "dummy" in: of chapters
// that came out under other numbers, and of makers without a logo.
var placeholders = []string{
	"T_Special_mode_VSType_BG_12", "T_Special_mode_VSType_BG_13", "T_Special_mode_VSType_BG_14",
	"shop_logo_01_017", "shop_logo_01_109",
}

// courseNumbers is the client's ECourseID.
var courseNumbers = map[string]int64{
	"AkinaLake": 0, "Myogi": 1, "Akagi": 2, "Akina": 3, "Irohazaka": 4, "Tsukuba": 5, "Happo": 6, "Nagao": 7,
	"Tsubaki": 8, "Usui": 9, "Sadamine": 10, "Tsuchisaka": 11, "AkinaSnow": 12, "Hakone": 13, "Momiji": 14,
	"Nanamagari": 15, "Gunsai": 16, "Odawara": 17, "TsukubaSnow": 18, "Coute101": 19, "TsuchisakaSnow": 20,
	"Coute103": 21, "Coute104": 22, "Coute102": 23, "Coute107": 24, "Coute105": 25,
}

// avatarTables maps the columns of idac_profile_avatar to the game's tables
// of items and icons, and to the colors that tint the icons.
var avatarTables = []struct{ category, items, icons, colors string }{
	{"face", "Face", "Face", "SkinColor"}, {"eye", "Eye", "Eye", "EyeColor"}, {"mouth", "Mouth", "Mouse", ""},
	{"hair", "Hair", "Hair", "HairColor"}, {"glasses", "Glasses", "Glasses", ""},
	{"face_accessory", "FaceAccessory", "FaceAccessory", ""}, {"body", "Body", "Body", ""},
	{"body_accessory", "BodyAccessory", "BodyAccessory", ""}, {"behind", "Behind", "Behind", ""},
	{"bg", "BG", "BG", ""}, {"effect", "Effect", "Effect", ""}, {"special", "Special", "Special", ""},
}

// gameFiles is an unreal.Game.
type gameFiles interface {
	DataTable(path string) ([]unreal.Row, error)
	StringTable(path string) (map[string]string, error)
	Layers(path string) ([]unreal.Layer, error)
}

// gameData collects the static tables and the pictures they name.
type gameData struct {
	game     gameFiles
	hmacKey  string
	tables   []*nameTable
	pictures map[string]picture // by folder/file
	makers   map[int64]bool     // of car parts
	failed   error
}

// readGame reads all tables. What the game does not have is an error, so that
// the website never meets an id without a name.
func readGame(game gameFiles, hmacKey string) (*gameData, error) {
	g := &gameData{game: game, hmacKey: hmacKey, pictures: map[string]picture{}, makers: map[int64]bool{}}
	g.cars()
	g.courses()
	g.avatars()
	g.titles()
	g.music()
	g.story()
	g.items()
	return g, g.failed
}

func (g *gameData) fail(err error) { g.failed = errors.Join(g.failed, err) }

func (g *gameData) table(name string) *nameTable {
	t := &nameTable{name: name}
	g.tables = append(g.tables, t)
	return t
}

func (g *gameData) rows(table string) []unreal.Row {
	rows, err := g.game.DataTable(pakRoot + table)
	if err != nil {
		g.fail(err)
	}
	return rows
}

// byName is a DataTable by the name of its rows.
func (g *gameData) byName(table string) map[string]unreal.Row {
	rows := map[string]unreal.Row{}
	for _, r := range g.rows(table) {
		rows[r.Name] = r
	}
	return rows
}

// add appends a row unless its name is empty or a dummy's.
func (t *nameTable) add(kv ...any) {
	row := jsonx.O(kv...)
	for _, k := range []string{"name", "title"} {
		if v, ok := row.Lookup(k); ok && v != nil {
			name := strings.TrimSpace(jsonx.ToStr(v))
			if isDummy(name) {
				return
			}
			row.Set(k, name)
		}
	}
	t.rows = append(t.rows, row)
}

func isDummy(name string) bool {
	return name == "" || strings.EqualFold(name, "dummy") || name == "ダミー"
}

func (g *gameData) cars() {
	car := g.table("car")
	color := g.table("car_color")
	part := g.table("car_part")
	pictures := g.byName("UI/DataTable/Select/CarModel/DT_WidgetSetting_CarThumbnail")
	makers := g.rows("DataTable/Car/Tables/DT_MakerInfo") // in the order of the maker's number
	for _, r := range g.rows("DataTable/Car/Tables/Etc/DT_CarList") {
		id, maker, code := r.Int("CarId"), r.Int("Maker"), r.Str("AbbrName")
		if maker < 0 || maker >= int64(len(makers)) {
			g.fail(fmt.Errorf("car %d has no maker %d", id, maker))
			continue
		}
		picture, drivable := pictures[strconv.FormatInt(id, 10)] // the others are rivals' cars
		car.add("carId", id, "makerId", maker, "makerName", makers[maker].Str("AbbrName"), "name", r.Str("FormalName"),
			"shortName", code, "imagePath", g.picture("car", picture.Str("TexLarge_Right")))
		if !drivable {
			continue
		}
		if code != "" && code[0] >= '0' && code[0] <= '9' {
			code = "P" + code
		}
		tables := "DataTable/Car/Tables/" + code
		for _, c := range g.rows(tables + "_car_color_info") {
			if number, err := strconv.Atoi(c.Name); err == nil {
				color.add("carId", id, "colorNumber", number, "category", enum(c.Str("ColorCategory")),
					"colorId", c.Int("ColorID"), "name", c.Str("ColorName"))
			}
		}
		category := map[int64]any{} // of the parts that are for sale
		for _, p := range g.rows(tables + "_shop_parts_info") {
			category[p.Int("PartsID")] = partCategory(p.Str("ItemCategory"))
		}
		for i, table := range []string{"_car_parts_info", "_car_partsset_info"} {
			for _, p := range g.rows(tables + table) {
				number := p.Int("PartsID")
				g.makers[p.Int("PartsMakerID")] = true
				part.add("carId", id, "partId", number, "name", p.Str("FormalName"), "isSet", i == 1,
					"categoryId", category[number], "makerId", p.Int("PartsMakerID"))
			}
		}
	}
}

// partCategory is the number in EDressupItemCategory::e04_Wheel.
func partCategory(v string) any {
	number, _, _ := strings.Cut(strings.TrimPrefix(enum(v), "e"), "_")
	if n, err := strconv.Atoi(number); err == nil {
		return n
	}
	return nil
}

func (g *gameData) courses() {
	course := g.table("course")
	directions := map[string]unreal.Row{}
	for _, r := range g.rows("DataTable/Course/Tables/DT_CourseDirectionName") {
		directions[r.Str("DirType")] = r
	}
	infos := g.byName("UI/DataTable/Common/CourseInfo/DT_SelectCourse_CourseInfo_WidgetSetting")
	pictures := g.byName("UI/DataTable/Select/Course/DT_WidgetSetting_SelectCourse_CourseImage")
	for _, r := range g.rows("DataTable/Course/Tables/DT_CourseInfo") {
		key := r.Str("CourseID")
		number, ok := courseNumbers[enum(key)]
		if !ok {
			g.fail(fmt.Errorf("the number of the course %s is not known: add it to courseNumbers", key))
			continue
		}
		info := infos[key]
		// course_id is the course, the direction and the weather (always dry).
		for i, way := range []struct{ name, picture string }{
			{"FormalNameFoward", "BackGroungImage_Forward_Sunny_Day"},
			{"FormalNameBackward", "BackGroungImage_Backward_Sunny_Day"},
		} {
			course.add("courseId", number*4+int64(i)*2, "name", r.Str("FormalName"), "shortName", r.Str("AbbrName"),
				"direction", directions[r.Str("CourseType")].Str(way.name), "distance", info.Str("km"),
				"layout", enum(info.Str("LayoutAttribute")), "sortOrder", r.Int("CourseDisplayIndex"),
				"imagePath", g.picture("course", pictures[key].Str(way.picture)))
		}
	}
}

func (g *gameData) avatars() {
	avatar := g.table("avatar")
	const tables = "DataTable/Avatar/DataTable/"
	colors := g.byName(tables + "DT_AvatarSystemItem_ColorSetData")
	for _, t := range avatarTables {
		icons := g.byName(tables + "IconAssetData/DT_AvatarIcon_AssetData_" + t.icons)
		sets := colors[t.colors].Struct("ColorSet").Rows("ColorSets")
		for i, r := range g.rows(tables + "DT_AvatarSystemItem_" + t.items) {
			// The description is the full name. Item 0 is a dummy or "nothing worn".
			name := r.Str("ItemDescription")
			if isDummy(name) {
				if name = strings.Trim(r.Str("SubItemName"), `"`); isDummy(name) {
					continue
				}
			}
			row, number, _ := strings.Cut(r.Name, "_") // M0001_03 is icon M0001 in color 3
			icon := icons[row].Struct("TextureSetting")
			image := g.picture("avatar", icon.Str("BaseTexture"))
			if mask := icon.Str("MaskATexture"); t.colors != "" && image != nil {
				n, err := strconv.Atoi(number)
				if err != nil || n < 0 || n >= len(sets) || !isPicture(mask) {
					g.fail(fmt.Errorf("avatar %s %s has no color", t.category, r.Name))
					continue
				}
				image = g.add("avatar", path.Base(icon.Str("BaseTexture"))+"_"+number, picture{
					texture: icon.Str("BaseTexture"), mask: mask,
					colors: [3]unreal.Color{colorOf(sets[n], "BaseColor"), colorOf(sets[n], "LightColor"), colorOf(sets[n], "ShadowColor")},
				})
			}
			avatar.add("category", t.category, "itemId", i, "name", name, "rarity", enum(r.Str("Rarity")), "imagePath", image)
		}
	}
}

func colorOf(r unreal.Row, name string) unreal.Color { c, _ := r.Values[name].(unreal.Color); return c }

func (g *gameData) titles() {
	title := g.table("title")
	plates := g.byName("DataTable/Title/Table/DT_TitlePlateData")
	for _, r := range g.rows("DataTable/Title/Table/DT_TitleData") {
		plate := plates[strconv.FormatInt(r.Int("PlateID"), 10)].Str("PlateTexture")
		title.add("titleId", r.Int("TitleID"), "name", r.Str("TitleName"), "explainText", r.Str("Description"),
			"imagePath", g.picture("title", plate))
	}
}

func (g *gameData) music() {
	music := g.table("music")
	for _, r := range g.rows("Blueprint/Sound/DataTable/DT_SoundReference_BGM_Race") {
		if id := r.Int("BGMCustomID"); id >= 0 { // the others are "random" and the like
			var reward any // null for the music everybody has
			if n := r.Int("報酬用ID"); n >= 0 {
				reward = n
			}
			music.add("musicId", id, "rewardId", reward, "title", r.Str("曲名"), "artist", r.Str("アーティスト名"),
				"imagePath", g.picture("music", r.Str("ジャケット画像（大）")))
		}
	}
}

func (g *gameData) story() {
	chapter := g.table("chapter")
	episode := g.table("episode")
	const tables = "UI/DataTable/Select/Story/"
	for _, r := range g.rows(tables + "Select_Chapter/DT_WidgetSetting_SelectStory_Chapter_PanelInfo") {
		if id, ok := suffix(r.Name, "Chapter_"); ok {
			if image := g.picture("chapter", r.Str("KeyVisual")); image != nil {
				chapter.add("chapterId", id, "name", r.Str("ChapterName"), "imagePath", image)
			}
		}
	}
	for _, r := range g.rows(tables + "Select_Episode/DT_WidgetSetting_SelectStory_Episode_PanelInfo") {
		if id, ok := suffix(r.Name, "Episode_"); ok {
			episode.add("episodeId", id, "number", r.Str("EpisodeNoText"), "name", r.Str("SubTitleText"))
		}
	}
}

// items reads what is only an id with a name, a picture or both. The
// categories have the names of the columns the ids are saved in.
func (g *gameData) items() {
	t := g.table("item")
	// name is nil when the game has none for the whole category, and from the
	// amount of points a level starts at.
	add := func(category string, id int64, name, from any, texture string) {
		if s, ok := name.(string); ok && isDummy(s) {
			return // before its picture is saved
		}
		if image := g.picture(category, texture); name != nil || image != nil {
			t.add("category", category, "itemId", id, "name", name, "minValue", from, "imagePath", image)
		}
	}

	const customize = "UI/DataTable/Factory/Customize/"
	for _, c := range []struct{ category, names, icons, column string }{
		{"papercup", "Reward_PaperCupName", "CupCustom/DT_WidgetSetting_Factory_CustomizeCup", "MeterIcon"},
		{"tachometer", "Reward_MeterName", "MeterCustom/DT_WidgetSetting_Factory_CustomizeMeter", "MeterIcon"},
		{"start_menu_bg", "Reward_StartMenuBG", "MenuCustom/DT_WidgetSetting_Factory_CustomizeMenu", "MenuIcon"},
		{"aura", "Reward_AuraShapeName", "AuraCustom/DT_WidgetSetting_Factory_CustomizeAuraShape_PanelInfo", "RewardTexture"},
		{"aura_color", "Reward_AuraColorName", "AuraCustom/DT_WidgetSetting_Factory_CustomizeAuraColor_PanelInfo", "BaseTexture"},
		{"dx_color", "Reward_CarBodyDXColorName", "", ""},
	} {
		names, err := g.game.StringTable(pakRoot + "StringTable/Reward/" + c.names)
		if err != nil {
			g.fail(err)
		}
		icons := map[string]string{}
		if c.icons != "" {
			for i, r := range g.rows(customize + c.icons) {
				key := r.Name
				if strings.HasPrefix(c.category, "aura") { // named, in the order of the ids
					key = strconv.Itoa(i)
				}
				icons[key] = r.Str(c.column)
			}
		}
		for _, key := range slices.SortedFunc(maps.Keys(names), func(a, b string) int {
			return cmp.Or(cmp.Compare(len(a), len(b)), cmp.Compare(a, b))
		}) {
			id, err := strconv.ParseInt(key, 10, 64)
			if err != nil || c.category == "papercup" && !isPicture(icons[key]) { // cups that never came out
				continue
			}
			add(c.category, id, names[key], nil, icons[key])
		}
	}
	for _, r := range g.rows("DataTable/CahtStamp/DT_ChatStamp") {
		add("stamp", r.Int("スタンプID"), r.Str("スタンプ名"), nil, r.Str("画像名"))
	}
	for _, c := range []struct{ category, table, id, name, from, texture string }{
		{"under_neon", "DataTable/Car/Tables/DT_NeonTableInfo", "UnderNeonId", "UnderNeonName", "", ""},
		{"reward_category", "DataTable/RewardIcon/DT_ReceiveRewardData", "", "CategoryName", "", "IconTexture"},
		{"store_battle_policy", "DataTable/InstoreBattlePolicy/DT_InstoreBattlePolicy", "", "InvitationMessage", "", ""},
		{"fellowship_lv", "DataTable/Theory/DT_TheoryMode_FellowshipLevel_DisplayName", "", "FellowshipLevelName", "", ""},
		{"course_reputation", "DataTable/Theory/DT_TheoryMode_CourseReputation", "", "ReputationText", "RunNumMin", "Texture"},
		{"grade", "DataTable/DriverGrade/Tables/DT_DriverGrade", "Grade", "GradeName", "ExperienceMin", ""},
		{"pride_group", "UI/DataTable/Common/RankIcon/DT_WidgetSetting_Common_PrideRankIcon", "", "", "", "Icon"},
	} {
		for _, r := range g.rows(c.table) {
			id := r.Int(c.id)
			if c.id == "" {
				var err error
				if id, err = strconv.ParseInt(r.Name, 10, 64); err != nil {
					continue
				}
			}
			var from any
			if c.from != "" {
				from = r.Int(c.from)
			}
			var name any
			if c.name != "" {
				name = r.Str(c.name)
			}
			add(c.category, id, name, from, r.Str(c.texture))
		}
	}
	const grades = "DataTable/DriverGrade/Tables/"
	for i, r := range g.rows(grades + "ModeRankTrial/DT_CourseSkillLevel") {
		add("skill_level", int64(i), r.Str("LevelName"), r.Int("ExperienceRequired"), "")
	}
	for _, c := range []struct{ category, table, icons string }{
		{"story_rank", "ModeRankStory/DT_StoryRank", "Story"},
		{"time_trial_rank", "ModeRankTrial/DT_TrialRank", "TimeTrial"},
		{"online_battle_rank", "ModeRankOnline/DT_OnlineRank", "WanBattle"},
		{"store_battle_rank", "ModeRankInstore/DT_InstoreRank", "LanBattle"},
		{"theory_rank", "ModeRankTheory/DT_TheoryRank", "Theory"},
	} {
		const icons = "UI/DataTable/Common/RankIcon/DT_WidgetSetting_Common_RankIcon_"
		keys, textures := g.byName(icons+c.icons), g.byName(icons+"Texture_"+c.icons)
		for _, r := range g.rows(grades + c.table) {
			if name := r.Str("RankName"); !isDummy(name) {
				id := r.Int("Rank")
				icon := textures[keys[strconv.FormatInt(id, 10)].Str("RankKey")]
				add(c.category, id, name, r.Int("ExperienceRequired"), icon.Str("Icon"))
			}
		}
	}
	var plates []string // Rookie to Legend, with stars: MasterPlus_1 is the first of MasterPlus
	for i, r := range g.rows("UI/DataTable/Common/Hyoka/DT_WidgetSetting_Common_Hyoka") {
		plate := ""
		if group := enum(r.Str("B")); group != "None" {
			if !slices.Contains(plates, group) {
				plates = append(plates, group)
			}
			plate = fmt.Sprintf("/Game/IND/UI/Common/Hyoka/Texture/hyoka_%02d", slices.Index(plates, group)+1)
		}
		add("eval", int64(i), strings.ReplaceAll(enum(r.Name), "_", " "), nil, plate)
	}
	for _, r := range g.rows("DataTable/MirrorAccessory/DT_MirrorAccessory") {
		id, ok := suffix(r.Name, "")
		if icon := r.Str("KeyHolderIconSoftRef"); ok && isPicture(icon) { // the others are spare numbers
			add("keyholder", int64(id), r.Str("Name"), nil, icon)
		}
	}
	for i, r := range g.rows("DataTable/Team/LeagueIcon/DT_LeagueIconList") {
		add("league_rank", int64(i), strings.TrimSuffix(enum(r.Str("TeamLeagueRankId")), "LeagueRank"), nil, r.Str("Texture"))
	}
	faces := map[string]string{}
	for _, r := range g.rows("DataTable/Theory/DT_TheoryMode_PartnerTexture") {
		faces[r.Str("PartnerId")] = r.Str("NormalTexture")
	}
	for _, r := range g.rows("DataTable/Theory/DT_TheoryMode_PartnerList") {
		if id, ok := suffix(r.Name, ""); ok && !isDummy(r.Str("PartnerName")) {
			add("partner", int64(id), r.Str("PartnerName"), nil, faces[r.Str("PartnerCharacterId")])
		}
	}
	for _, r := range g.rows("UI/DataTable/Factory/DressUp/DT_WidgetSetting_Factory_DressUpCategory_Design") {
		if id, ok := partCategory(r.Name).(int); ok {
			add("part_category", int64(id), strings.ReplaceAll(r.Str("TextName"), "\n", ""), nil, "")
		}
	}
	for _, r := range g.rows("UI/DataTable/Common/Car/PartsMaker/DT_WidgetSetting_PartsMaker_Design") {
		if id, ok := suffix(r.Name, "pm"); ok && g.makers[int64(id)] {
			add("parts_maker", int64(id), nil, nil, r.Str("Image"))
		}
	}
	for _, r := range g.rows("DataTable/Team/Logo/DT_TeamLogoList") {
		id, name, widget := r.Int("TeamLogoId"), strings.TrimSpace(r.Str("TeamLogoName")), r.Str("TeamLogo")
		if !isDummy(name) && isPicture(widget) {
			t.add("category", "team_sticker", "itemId", id, "name", name, "minValue", nil, "imagePath", g.sticker(widget))
		}
	}
}

// sticker is the picture of a team sticker, without the texts the game writes
// on it: a texture of its own, or the shared one of a prize and its badge.
func (g *gameData) sticker(widget string) any {
	code := strings.TrimPrefix(path.Base(widget), "WBP_TeamLogo_")
	own := path.Dir(widget) + "/Texture/T_TeamLogo_" + code
	layers, err := g.game.Layers(widget)
	if errors.Is(err, fs.ErrNotExist) { // built like the others
		return g.picture("team_sticker", own)
	}
	if err != nil {
		g.fail(err)
		return nil
	}
	layers = slices.DeleteFunc(layers, func(l unreal.Layer) bool { return !strings.Contains(l.Image, "/Texture/") })
	if len(layers) == 0 || slices.ContainsFunc(layers, func(l unreal.Layer) bool { return l.Image == own }) {
		return g.picture("team_sticker", own)
	}
	return g.add("team_sticker", "T_TeamLogo_"+code, picture{layers: layers})
}

// enum cuts the type off EType::Value.
func enum(v string) string {
	if _, value, ok := strings.Cut(v, "::"); ok {
		return value
	}
	return v
}

func suffix(name, prefix string) (int, bool) {
	s, ok := strings.CutPrefix(name, prefix)
	n, err := strconv.Atoi(s)
	return n, ok && err == nil
}
