package idac

import (
	"context"
	"errors"
	"fmt"
	"image"
	"image/color"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/assetname"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/unreal"
)

// fakeGame has made-up tables. The ones it does not have are empty.
type fakeGame struct {
	tables   map[string][]unreal.Row
	layers   map[string][]unreal.Layer
	textures map[string]*image.NRGBA
	missing  string
}

func (g *fakeGame) DataTable(path string) ([]unreal.Row, error) {
	name, ok := strings.CutPrefix(path, pakRoot)
	if !ok || name == g.missing {
		return nil, fmt.Errorf("%s: %w", path, fs.ErrNotExist)
	}
	return g.tables[name], nil
}

func (g *fakeGame) StringTable(path string) (map[string]string, error) {
	switch strings.TrimPrefix(path, pakRoot+"StringTable/Reward/") {
	case "Reward_PaperCupName":
		return map[string]string{"0": "No cup", "10": "Tea", "2": "Water", "3": "Never came out", "x": "?"}, nil
	case "Reward_AuraShapeName":
		return map[string]string{"0": "Flame", "1": "Dummy"}, nil
	}
	return nil, nil
}

func (g *fakeGame) Layers(path string) ([]unreal.Layer, error) {
	if l, ok := g.layers[path]; ok {
		return l, nil
	}
	return nil, fmt.Errorf("%s: %w", path, fs.ErrNotExist)
}

func (g *fakeGame) Texture(path string) (*image.NRGBA, error) {
	if t, ok := g.textures[path]; ok {
		c := *t
		c.Pix = slices.Clone(t.Pix)
		return &c, nil
	}
	return nil, fmt.Errorf("%s: %w", path, fs.ErrNotExist)
}

func fields(kv ...any) map[string]any {
	m := map[string]any{}
	for i := 0; i < len(kv); i += 2 {
		if n, ok := kv[i+1].(int); ok {
			kv[i+1] = int64(n)
		}
		m[kv[i].(string)] = kv[i+1]
	}
	return m
}

func row(name string, kv ...any) unreal.Row { return unreal.Row{Name: name, Values: fields(kv...)} }

func testGame(carName string) *fakeGame {
	icon := func(texture, mask string) map[string]any { return fields("BaseTexture", texture, "MaskATexture", mask) }
	tint := func(v float32) unreal.Row { return row("", "BaseColor", unreal.Color{v, v, v, 1}) }
	const sticker = "/Game/UI/Sticker/"
	return &fakeGame{
		tables: map[string][]unreal.Row{
			"DataTable/Car/Tables/DT_MakerInfo": {row("A", "AbbrName", "MAKER A"), row("B", "AbbrName", "MAKER B")},
			"DataTable/Car/Tables/Etc/DT_CarList": {
				row("X1", "CarId", 257, "Maker", 1, "FormalName", carName, "AbbrName", "X1"),
				row("9Y", "CarId", 3, "Maker", 0, "FormalName", "Car Y", "AbbrName", "9Y"),
				row("Z", "CarId", 2048, "Maker", 0, "FormalName", "Rival", "AbbrName", "Z"),
			},
			"UI/DataTable/Select/CarModel/DT_WidgetSetting_CarThumbnail": {row("257", "TexLarge_Right", "/Game/UI/T_X1"), row("3")},
			"DataTable/Car/Tables/X1_car_color_info": {
				row("1", "ColorCategory", "ECarColorCategory::N", "ColorID", 40, "ColorName", "White"), row("New", "ColorName", "?"),
			},
			"DataTable/Car/Tables/P9Y_car_color_info": {row("1", "ColorCategory", "ECarColorCategory::EX", "ColorID", 2, "ColorName", "EX Black")},
			"DataTable/Car/Tables/X1_shop_parts_info": {row("a", "PartsID", 7, "ItemCategory", "EDressupItemCategory::e04_Wheel")},
			"DataTable/Car/Tables/X1_car_parts_info": {
				row("a", "PartsID", 7, "FormalName", "Rim", "PartsMakerID", 5), row("b", "PartsID", 8, "FormalName", "Wing", "PartsMakerID", 17),
			},
			"DataTable/Car/Tables/X1_car_partsset_info": {row("a", "PartsID", 9, "FormalName", "Kit", "PartsMakerID", 5)},
			"DataTable/Course/Tables/DT_CourseDirectionName": {
				row("NewRow", "DirType", "ECourseType::Touge", "FormalNameFoward", "Down", "FormalNameBackward", "Up"),
			},
			"DataTable/Course/Tables/DT_CourseInfo": {
				row("1", "CourseID", "ECourseID::Akina", "FormalName", "Hill", "AbbrName", "H", "CourseDisplayIndex", 6, "CourseType", "ECourseType::Touge"),
			},
			"UI/DataTable/Common/CourseInfo/DT_SelectCourse_CourseInfo_WidgetSetting": {
				row("ECourseID::Akina", "km", "3.1km", "LayoutAttribute", "ECourseLayout::DownHill"),
			},
			"UI/DataTable/Select/Course/DT_WidgetSetting_SelectCourse_CourseImage": {
				row("ECourseID::Akina", "BackGroungImage_Forward_Sunny_Day", "/Game/UI/T_Hill", "BackGroungImage_Backward_Sunny_Day", "None"),
			},
			"DataTable/Avatar/DataTable/DT_AvatarSystemItem_ColorSetData": {
				row("HairColor", "ColorSet", fields("ColorSets", []unreal.Row{tint(0), tint(1)})),
			},
			"DataTable/Avatar/DataTable/DT_AvatarSystemItem_Hair": {
				row("U0000", "ItemDescription", "Dummy", "SubItemName", "\"\""),
				row("M0001_00", "ItemDescription", "Black hair", "SubItemName", "Short", "Rarity", "EnumAvatarSystemItemRarity::Rare"),
				row("M0001_01", "ItemDescription", "ダミー", "SubItemName", "White hair", "Rarity", "EnumAvatarSystemItemRarity::Rare"),
			},
			"DataTable/Avatar/DataTable/IconAssetData/DT_AvatarIcon_AssetData_Hair": {
				row("M0001", "TextureSetting", icon("/Game/UI/T_Hair", "/Game/UI/T_HairMask")),
			},
			"DataTable/Avatar/DataTable/DT_AvatarSystemItem_Glasses": {row("U0000", "ItemDescription", "Dummy", "SubItemName", "None")},
			"DataTable/Title/Table/DT_TitleData":                     {row("7", "TitleID", 12, "TitleName", "Racer", "Description", "Race", "PlateID", 2), row("8", "TitleID", 13)},
			"DataTable/Title/Table/DT_TitlePlateData":                {row("2", "PlateTexture", "/Game/UI/T_Plate")},
			"Blueprint/Sound/DataTable/DT_SoundReference_BGM_Race": {
				row("R", "BGMCustomID", -1, "曲名", "RANDOM"),
				row("A", "BGMCustomID", 0, "報酬用ID", -1, "曲名", "Song", "アーティスト名", "Band", "ジャケット画像（大）", "/Game/UI/T_Song"),
				row("B", "BGMCustomID", 1, "報酬用ID", 0, "曲名", "Song 2", "アーティスト名", "Band"),
			},
			"UI/DataTable/Select/Story/Select_Chapter/DT_WidgetSetting_SelectStory_Chapter_PanelInfo": {
				row("Chapter_4", "ChapterName", "Start", "KeyVisual", "/Game/UI/T_Start"),
				row("Chapter_36", "ChapterName", "Moved", "KeyVisual", "/Game/UI/T_Special_mode_VSType_BG_12"),
			},
			"UI/DataTable/Select/Story/Select_Episode/DT_WidgetSetting_SelectStory_Episode_PanelInfo": {
				row("Episode_9", "EpisodeNoText", "1", "SubTitleText", "First"),
			},
			"UI/DataTable/Factory/Customize/CupCustom/DT_WidgetSetting_Factory_CustomizeCup": {
				row("0", "MeterIcon", "/Game/UI/cup_00"), row("2", "MeterIcon", "/Game/UI/cup_02"), row("3", "MeterIcon", "None"), row("10", "MeterIcon", "/Game/UI/cup_10"),
			},
			"UI/DataTable/Factory/Customize/AuraCustom/DT_WidgetSetting_Factory_CustomizeAuraShape_PanelInfo": {
				row("Fire", "RewardTexture", "/Game/UI/aura"), row("Dummy", "RewardTexture", "/Game/UI/dummy"),
			},
			"DataTable/CahtStamp/DT_ChatStamp":            {row("0", "スタンプID", 0, "スタンプ名", "Hi!", "画像名", "/Game/UI/hi")},
			"DataTable/DriverGrade/Tables/DT_DriverGrade": {row("a", "Grade", 1, "GradeName", "E3", "ExperienceMin", 100)},
			"DataTable/DriverGrade/Tables/ModeRankStory/DT_StoryRank": {
				row("a", "Rank", 0, "RankName", "Guest"), row("b", "Rank", 1, "RankName", "Rookie", "ExperienceRequired", 50),
			},
			"UI/DataTable/Common/RankIcon/DT_WidgetSetting_Common_RankIcon_Story":         {row("1", "RankKey", "K")},
			"UI/DataTable/Common/RankIcon/DT_WidgetSetting_Common_RankIcon_Texture_Story": {row("K", "Icon", "/Game/UI/rank")},
			"UI/DataTable/Common/Hyoka/DT_WidgetSetting_Common_Hyoka": {
				row("EHyoka::None", "B", "EPlate::None"), row("EHyoka::Rookie", "B", "EPlate::Rookie"),
				row("EHyoka::Master_1", "B", "EPlate::Master"), row("EHyoka::Master_2", "B", "EPlate::Master"),
			},
			"DataTable/MirrorAccessory/DT_MirrorAccessory": {
				row("4", "Name", "Bell", "KeyHolderIconSoftRef", "/Game/UI/bell"), row("5", "Name", "予備", "KeyHolderIconSoftRef", "None"),
			},
			"UI/DataTable/Common/Car/PartsMaker/DT_WidgetSetting_PartsMaker_Design": {
				row("pm005", "Image", "/Game/UI/shop_logo_01_005"), row("pm006", "Image", "/Game/UI/unused"),
				row("pm017", "Image", "/Game/UI/shop_logo_01_017"),
			},
			"DataTable/Team/Logo/DT_TeamLogoList": {
				row("a", "TeamLogoId", 1, "TeamLogoName", "Own", "TeamLogo", sticker+"WBP_TeamLogo_001"),
				row("b", "TeamLogoId", 2, "TeamLogoName", "Prize", "TeamLogo", sticker+"WBP_TeamLogo_002"),
				row("c", "TeamLogoId", 3, "TeamLogoName", "Plain", "TeamLogo", sticker+"WBP_TeamLogo_003"),
				row("d", "TeamLogoId", 4, "TeamLogoName", "dummy", "TeamLogo", sticker+"WBP_TeamLogo_004"),
			},
		},
		layers: map[string][]unreal.Layer{
			sticker + "WBP_TeamLogo_001": {{Image: sticker + "Texture/T_TeamLogo_001"}, {Image: sticker + "Texture/Other"}},
			sticker + "WBP_TeamLogo_002": {{Image: sticker + "Texture/Cup"}, {Image: "/Game/Font/M_Text"}, {Image: sticker + "Texture/Badge", Top: 40}},
		},
	}
}

func TestReadGame(t *testing.T) {
	data, err := readGame(testGame("Car X "), "key")
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, table := range data.tables {
		s := ""
		for _, r := range table.rows {
			for _, k := range r.Keys() {
				s += fmt.Sprintf("%v|", r.Get(k))
			}
			s += "\n"
		}
		got[table.name] = s
	}
	want := map[string]string{
		"car":       "257|1|MAKER B|Car X|X1|T_X1.webp|\n3|0|MAKER A|Car Y|9Y|<nil>|\n2048|0|MAKER A|Rival|Z|<nil>|\n",
		"car_color": "257|1|N|40|White|\n3|1|EX|2|EX Black|\n",
		"car_part":  "257|7|Rim|false|4|5|\n257|8|Wing|false|<nil>|17|\n257|9|Kit|true|<nil>|5|\n",
		"course":    "12|Hill|H|Down|3.1km|DownHill|6|T_Hill.webp|\n14|Hill|H|Up|3.1km|DownHill|6|<nil>|\n",
		"avatar":    "hair|1|Black hair|Rare|T_Hair_00.webp|\nhair|2|White hair|Rare|T_Hair_01.webp|\nglasses|0|None||<nil>|\n",
		"title":     "12|Racer|Race|T_Plate.webp|\n",
		"music":     "0|<nil>|Song|Band|T_Song.webp|\n1|0|Song 2|Band|<nil>|\n",
		"chapter":   "4|Start|T_Start.webp|\n",
		"episode":   "9|1|First|\n",
		"item": "papercup|0|No cup|<nil>|cup_00.webp|\npapercup|2|Water|<nil>|cup_02.webp|\npapercup|10|Tea|<nil>|cup_10.webp|\n" +
			"aura|0|Flame|<nil>|aura.webp|\nstamp|0|Hi!|<nil>|hi.webp|\ngrade|1|E3|100|<nil>|\n" +
			"story_rank|0|Guest|0|<nil>|\nstory_rank|1|Rookie|50|rank.webp|\n" +
			"eval|0|None|<nil>|<nil>|\neval|1|Rookie|<nil>|hyoka_01.webp|\neval|2|Master 1|<nil>|hyoka_02.webp|\neval|3|Master 2|<nil>|hyoka_02.webp|\n" +
			"keyholder|4|Bell|<nil>|bell.webp|\nparts_maker|5|<nil>|<nil>|shop_logo_01_005.webp|\n" +
			"team_sticker|1|Own|<nil>|T_TeamLogo_001.webp|\nteam_sticker|2|Prize|<nil>|T_TeamLogo_002.webp|\nteam_sticker|3|Plain|<nil>|T_TeamLogo_003.webp|\n",
	}
	picture := regexp.MustCompile(`\w+\.webp`)
	hash := func(name string) string { return assetname.Hash("key", name) }
	for name, want := range want {
		if want = picture.ReplaceAllStringFunc(want, hash); got[name] != want {
			t.Errorf("%s:\n got %q\nwant %q", name, got[name], want)
		}
	}
	if len(got) != len(want) {
		t.Errorf("%d tables, want %d", len(got), len(want))
	}
	if p := data.pictures["avatar/"+hash("T_Hair_01.webp")]; p.mask != "/Game/UI/T_HairMask" || p.colors[0][0] != 1 {
		t.Errorf("hair in the second color: %+v", p)
	}
	if p := data.pictures["team_sticker/"+hash("T_TeamLogo_002.webp")]; len(p.layers) != 2 || p.layers[1].Top != 40 {
		t.Errorf("sticker of a prize: %+v", p)
	}
	for _, p := range data.pictures {
		if strings.Contains(p.texture, "dummy") || strings.Contains(p.texture, "unused") || strings.Contains(p.texture, "BG_12") {
			t.Errorf("%s is saved for nothing", p.texture)
		}
	}
}

// An id the website could meet without a name is an error.
func TestReadGameFails(t *testing.T) {
	for name, change := range map[string]func(g *fakeGame){
		"a missing table": func(g *fakeGame) { g.missing = "DataTable/Title/Table/DT_TitleData" },
		"a car without its maker": func(g *fakeGame) {
			g.tables["DataTable/Car/Tables/DT_MakerInfo"] = nil
		},
		"an unknown course": func(g *fakeGame) {
			g.tables["DataTable/Course/Tables/DT_CourseInfo"] = []unreal.Row{row("1", "CourseID", "ECourseID::New", "FormalName", "?")}
		},
		"hair without its color": func(g *fakeGame) {
			g.tables["DataTable/Avatar/DataTable/DT_AvatarSystemItem_ColorSetData"] = nil
		},
		"two pictures of one name": func(g *fakeGame) {
			const cups = "UI/DataTable/Factory/Customize/CupCustom/DT_WidgetSetting_Factory_CustomizeCup"
			g.tables[cups][0] = row("0", "MeterIcon", "/Game/Other/cup_02")
		},
	} {
		g := testGame("x")
		change(g)
		if _, err := readGame(g, ""); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

func TestSaveNames(t *testing.T) {
	d := testServlet(t, true).env.Data.DB
	ctx := context.Background()
	const version = 9999 // no names of a real import
	tables := func(car string) []*nameTable {
		data, err := readGame(testGame(car), "")
		if err != nil {
			t.Fatal(err)
		}
		return data.tables
	}
	clear := func() {
		for _, table := range tables("x") {
			d.Run(ctx, "DELETE FROM cozynet_static_idac_"+table.name+" WHERE version = $1", version)
		}
	}
	clear()
	t.Cleanup(clear)
	for _, name := range []string{"Old name", "New name"} { // importing again replaces
		if err := saveNames(ctx, d, logging.Nop(), version, tables(name)); err != nil {
			t.Fatal(err)
		}
		cars := d.All(ctx, `SELECT name FROM cozynet_static_idac_car WHERE version = $1 ORDER BY "carId"`, version)
		if len(cars) != 3 || cars[1].Str("name") != name {
			t.Errorf("cars: %v, want %q second", cars, name)
		}
	}
	if m := d.One(ctx, `SELECT "rewardId" FROM cozynet_static_idac_music WHERE version = $1 AND "musicId" = 0`, version); m == nil || !m.IsNil("rewardId") {
		t.Errorf("reward of a free song: %v", m)
	}
	again, skip := db.SkipUnchanged(ctx)
	if err := saveNames(again, d, logging.Nop(), version, tables("New name")); err != nil {
		t.Fatal(err)
	}
	if created, changed, same := skip.Counts(); created != 0 || changed != 0 || same == 0 {
		t.Errorf("the same names again: %d new, %d changed, %d same", created, changed, same)
	}
	broken := tables("Third name")
	broken[len(broken)-1].rows = nil
	if err := saveNames(ctx, d, logging.Nop(), version, broken); err == nil {
		t.Error("an empty table was accepted")
	}
	if c := d.One(ctx, `SELECT name FROM cozynet_static_idac_car WHERE version = $1 AND "carId" = 257`, version); c == nil || c.Str("name") != "New name" {
		t.Errorf("a failed import changed the cars: %v", c)
	}
}

func TestReadNamesFolder(t *testing.T) {
	for name, c := range map[string]struct {
		files []string
		want  string
	}{
		"no game":     {[]string{"idac_timerelease_v0341_r001.json", "Movies.pak"}, ""},
		"only update": {[]string{"GameProject-WindowsNoEditor_0_P.pak"}, "only has the update"},
		"two games":   {[]string{"a/GameProject-WindowsNoEditor.pak", "b/GameProject-WindowsNoEditor.pak"}, "more than one game"},
		"broken pak":  {[]string{"GameProject-WindowsNoEditor.pak"}, "not a pak file"},
	} {
		dir := t.TempDir()
		for _, f := range c.files {
			f = filepath.Join(dir, f)
			if err := errors.Join(os.MkdirAll(filepath.Dir(f), 0o755), os.WriteFile(f, []byte("x"), 0o600)); err != nil {
				t.Fatal(err)
			}
		}
		err := readNames(context.Background(), nil, logging.Nop(), dir, VerSeason6, "")
		if c.want == "" && err != nil || c.want != "" && (err == nil || !strings.Contains(err.Error(), c.want)) {
			t.Errorf("%s: %v, want %q", name, err, c.want)
		}
	}
}

func filled(w, h int, c color.NRGBA) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for i := range w * h {
		img.SetNRGBA(i%w, i/w, c)
	}
	return img
}

func TestDrawPictures(t *testing.T) {
	white, black, clear := color.NRGBA{255, 255, 255, 255}, color.NRGBA{0, 0, 0, 255}, color.NRGBA{}
	icon := filled(2, 2, clear)
	icon.SetNRGBA(0, 0, black) // the line art
	mask := filled(2, 1, color.NRGBA{0, 0, 255, 255})
	mask.SetNRGBA(1, 0, color.NRGBA{255, 0, 255, 255}) // light on the right
	game := &fakeGame{textures: map[string]*image.NRGBA{
		"icon": icon, "mask": mask, "back": filled(4, 6, white), "badge": filled(2, 2, black),
	}}
	img, err := picture{texture: "icon", mask: "mask", colors: [3]unreal.Color{{1, 0, 0, 1}, {0, 1, 0, 1}, {}}}.draw(game)
	if err != nil {
		t.Fatal(err)
	}
	for at, want := range map[image.Point]color.NRGBA{{}: black, {X: 1}: {0, 255, 0, 255}, {Y: 1}: {255, 0, 0, 255}, {X: 1, Y: 1}: {0, 255, 0, 255}} {
		if got := img.NRGBAAt(at.X, at.Y); got != want {
			t.Errorf("tinted %v: %v, want %v", at, got, want)
		}
	}
	img, err = picture{layers: []unreal.Layer{{Image: "back", Top: 10}, {Image: "badge", Top: 11}}}.draw(game)
	if err != nil {
		t.Fatal(err)
	}
	for at, want := range map[image.Point]color.NRGBA{{X: 1, Y: 2}: white, {X: 1, Y: 3}: black, {X: 2, Y: 4}: black, {X: 3, Y: 3}: white, {X: 1, Y: 5}: white} {
		if got := img.NRGBAAt(at.X, at.Y); got != want {
			t.Errorf("stacked %v: %v, want %v", at, got, want)
		}
	}
	half := filled(2, 2, color.NRGBA{200, 100, 0, 255})
	half.SetNRGBA(0, 0, clear) // must not darken the others
	if got := halve(half); got.Rect.Dx() != 1 || got.NRGBAAt(0, 0) != (color.NRGBA{200, 100, 0, 191}) {
		t.Errorf("halved: %v", got.NRGBAAt(0, 0))
	}
}

func TestSavePictures(t *testing.T) {
	t.Chdir(t.TempDir())
	game := testGame("x")
	game.textures = map[string]*image.NRGBA{"/Game/UI/T_X1": filled(maxWidth+2, 4, color.NRGBA{1, 2, 3, 255})}
	data, err := readGame(game, "key")
	if err != nil {
		t.Fatal(err)
	}
	name, _ := data.tables[0].rows[0].Get("imagePath").(string)
	if len(name) != len("0123456789abcdef0123456789abcdef.webp") {
		t.Fatalf("hashed name: %q", name)
	}
	car := map[string]picture{"car/" + name: data.pictures["car/"+name]}
	if err := savePictures(context.Background(), logging.Nop(), game, car); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(pictureDir, "car", name))
	if err != nil || len(b) < 25 || string(b[8:16]) != "WEBPVP8L" {
		t.Fatalf("%q, %v", b, err)
	}
	if width := (int(b[21])|int(b[22])<<8)&0x3fff + 1; width != maxWidth/2+1 {
		t.Errorf("%d pixels wide", width)
	}
	if err := savePictures(context.Background(), logging.Nop(), game, data.pictures); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a missing texture: %v", err)
	}
}
