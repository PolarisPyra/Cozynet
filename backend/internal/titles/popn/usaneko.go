package popn

import (
	"context"
	"fmt"

	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse/eaapi"
)

// Usaneko is PopnUsaneko (pop'n music 24).
type Usaneko struct{ Base }

// Peace is PopnPeace; it only changes the version.
type Peace struct{ Usaneko }

// Kaimei is PopnKaimei; it only changes the version.
type Kaimei struct{ Peace }

// Unilab is PopnUnilab; it only changes the version.
type Unilab struct{ Kaimei }

// JamFizz is PopnJamFizz; it only changes the version.
type JamFizz struct{ Unilab }

func usanekoPhases() []*eaapi.Node {
	var out []*eaapi.Node
	for _, p := range [][2]int{{0, 255}, {1, 4}, {2, 0}, {3, 1}, {4, 1}, {5, 1}} {
		evt := eaapi.V("phase")
		evt.Add("event_id", eaapi.S16, p[0])
		evt.Add("phase", eaapi.S16, p[1])
		out = append(out, evt)
	}
	return out
}

func (h *Usaneko) HandlePcb24Boot(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("pcb24"), nil
}

func (h *Usaneko) HandleInfo24Common(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("info24").Append(usanekoPhases()...), nil
}

func (h *Usaneko) HandlePlayer24New(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	root := eaapi.V("player24")
	root.Add("result", eaapi.U8, 2)
	return root, nil
}

func (h *Usaneko) HandlePlayer24Start(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	root, _ := h.HandleInfo24Common(ctx, req)
	root.Add("play_id", eaapi.S32, 1)
	return root, nil
}

func (h *Usaneko) HandlePlayer24ReadScore(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	root := eaapi.V("player24")
	root.Add("con_flg", eaapi.Bool, false)
	return root, nil
}

// HandlePlayer24Read is the static profile usaneko.py sends to everyone.
func (h *Usaneko) HandlePlayer24Read(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	root := eaapi.V("player24")
	root.Add("result", eaapi.U8, 0)

	acct := eaapi.V("account")
	acct.Add("g_pm_id", eaapi.Str, "123456789012")
	acct.Add("name", eaapi.Str, "ＨＡＹ１ＴＳ")
	acct.Add("tutorial", eaapi.S16, 308)
	acct.Add("area_id", eaapi.S16, 0)
	acct.Add("use_navi", eaapi.S16, 0)
	acct.Add("read_news", eaapi.S16, 0)
	acct.Add("staff", eaapi.S8, 0)
	acct.Add("item_type", eaapi.S16, 0)
	acct.Add("item_id", eaapi.S16, 0)
	acct.Add("is_conv", eaapi.S8, 0)
	acct.Add("active_fr_num", eaapi.U8, 0)
	acct.Add("total_play_cnt", eaapi.S16, 2)
	acct.Add("today_play_cnt", eaapi.S16, 1)
	acct.Add("consecutive_days", eaapi.S16, 1)
	acct.Add("total_days", eaapi.S16, 1)
	acct.Add("interval_day", eaapi.S16, 0)
	acct.Add("my_best", eaapi.S16, fill(20, -1))
	acct.Add("latest_music", eaapi.S16, fill(10, -1))
	acct.Add("nice", eaapi.S16, fill(30, -1))
	acct.Add("favorite_chara", eaapi.S16, fill(20, -1))
	acct.Add("special_area", eaapi.S16, fill(8, -1))
	acct.Add("chocolate_charalist", eaapi.S16, fill(5, -1))
	acct.Add("chocolate_sp_chara", eaapi.S32, 0)
	acct.Add("chocolate_pass_cnt", eaapi.S32, 0)
	acct.Add("chocolate_hon_cnt", eaapi.S32, 0)
	acct.Add("teacher_setting", eaapi.S16, fill(10, -1))
	acct.Add("license_data", eaapi.S16, fill(20, -1))
	acct.Add("welcom_pack", eaapi.Bool, false)
	acct.Add("ranking_node", eaapi.S32, 0)
	acct.Add("chara_ranking_kind_id", eaapi.S32, 0)
	acct.Add("navi_evolution_flg", eaapi.S8, 0)
	acct.Add("ranking_news_last_no", eaapi.S32, 0)
	acct.Add("power_point", eaapi.S32, 0)
	acct.Add("player_point", eaapi.S32, 300)
	acct.Add("power_point_list", eaapi.S32, fill(20, -1))
	acct.Add("sp_riddles_id", eaapi.S16, 0)

	info := eaapi.V("info")
	info.Add("ep", eaapi.U16, 0)

	eaappli := eaapi.V("eaappli")
	eaappli.Add("relation", eaapi.S8, 1)

	cfg := eaapi.V("config")
	cfg.Add("mode", eaapi.U8, 0)
	cfg.Add("chara", eaapi.S16, -1)
	cfg.Add("music", eaapi.S16, -1)
	cfg.Add("sheet", eaapi.U8, 0)
	cfg.Add("category", eaapi.S8, -1)
	cfg.Add("sub_category", eaapi.S8, -1)
	cfg.Add("chara_category", eaapi.S8, -1)
	cfg.Add("course_id", eaapi.S16, 0)
	cfg.Add("course_folder", eaapi.S8, 0)
	cfg.Add("ms_banner_disp", eaapi.S8, 0)
	cfg.Add("ms_down_info", eaapi.S8, 0)
	cfg.Add("ms_side_info", eaapi.S8, 0)
	cfg.Add("ms_raise_type", eaapi.S8, 0)
	cfg.Add("ms_rnd_type", eaapi.S8, 0)
	cfg.Add("banner_sort", eaapi.S8, 0)

	opt := eaapi.V("option")
	opt.Add("hispeed", eaapi.S16, 10)
	opt.Add("popkun", eaapi.U8, 0)
	opt.Add("hidden", eaapi.Bool, false)
	opt.Add("hidden_rate", eaapi.S16, -1)
	opt.Add("sudden", eaapi.Bool, false)
	opt.Add("sudden_rate", eaapi.S16, -1)
	opt.Add("randmir", eaapi.S8, 0)
	opt.Add("gauge_type", eaapi.S8, 0)
	opt.Add("ojama_0", eaapi.U8, 0)
	opt.Add("ojama_1", eaapi.U8, 0)
	opt.Add("forever_0", eaapi.Bool, false)
	opt.Add("forever_1", eaapi.Bool, false)
	opt.Add("full_setting", eaapi.Bool, true)
	opt.Add("judge", eaapi.U8, 1)
	opt.Add("guide_se", eaapi.S8, 0)
	opt.Add("lift", eaapi.Bool, false)
	opt.Add("lift_rate", eaapi.S16, -1)

	cate := eaapi.V("custom_cate")
	cate.Add("valid", eaapi.S8, 0)
	for _, f := range []string{"lv_min", "lv_max", "medal_min", "medal_max", "friend_no", "score_flg"} {
		cate.Add(f, eaapi.S8, -1)
	}

	custom := eaapi.V("customize")
	for _, f := range []string{"effect_left", "effect_center", "effect_right", "hukidashi", "comment_1", "comment_2"} {
		custom.Add(f, eaapi.U16, 0)
	}

	netvs := eaapi.V("netvs")
	netvs.Add("record", eaapi.S16, fill(6, 0))
	for range 6 {
		netvs.Add("dialog", eaapi.Str, "")
	}
	netvs.Add("ojama_condition", eaapi.S8, fill(74, 0))
	netvs.Add("set_ojama", eaapi.S8, fill(3, 0))
	netvs.Add("set_recommend", eaapi.S8, fill(3, 0))
	netvs.Add("netvs_play_cnt", eaapi.U32, 0)

	stamp := eaapi.V("stamp")
	stamp.Add("stamp_id", eaapi.S16, 0)
	stamp.Add("cnt", eaapi.S16, 0)

	evt2021 := eaapi.V("event2021")
	evt2021.Add("point", eaapi.U32, 0)
	evt2021.Add("step", eaapi.U8, 0)
	evt2021.Add("quest_point", eaapi.U32, fill(8, 0))
	evt2021.Add("step_nos", eaapi.U8, 0)
	evt2021.Add("quest_point_nos", eaapi.U32, fill(13, 0))

	evt27 := eaapi.V("event_p27")
	evt27.Add("team_id", eaapi.S16, 0)
	evt27.Add("first_play", eaapi.Bool, true)
	evt27.Add("select_battery_id", eaapi.S16, 0)
	evt27.Add("elem_first_play", eaapi.Bool, true)
	evt27.Add("today_first_play", eaapi.Bool, true)
	for x := range 8 {
		team := evt27.AddVoid("team")
		team.Add("team_id", eaapi.S16, x)
		team.Add("ex_no", eaapi.S16, 0)
		team.Add("point", eaapi.U32, 0)
		team.Add("is_cleared", eaapi.Bool, false)
	}

	return root.Append(acct, cfg, opt, cate, custom, eaappli, info, netvs, stamp, evt2021, evt27), nil
}

// HandleLobby24GetList: usaneko.py builds a list node but never appends it.
func (h *Usaneko) HandleLobby24GetList(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("lobby24"), nil
}

// HandleLobby24Entry echoes the entry back as lobby 1.
func (h *Usaneko) HandleLobby24Entry(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	root := eaapi.V("lobby24")
	root.Add("no", eaapi.U32, 1)
	for _, f := range []struct {
		name string
		t    *eaapi.Type
	}{
		{"time", eaapi.U32}, {"ip", eaapi.U32}, {"port", eaapi.U16}, {"local_ip", eaapi.U32},
		{"music", eaapi.S16}, {"sheet", eaapi.U8}, {"is_ojama", eaapi.U8},
	} {
		n := req.Path("lobby24/" + f.name)
		if n == nil {
			return nil, fmt.Errorf("lobby24.entry: no lobby24/%s", f.name)
		}
		root.Add(f.name, f.t, n.Int())
	}
	return root, nil
}

func (h *Usaneko) HandlePlayer24Write(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("player24"), nil
}

func (h *Usaneko) HandlePlayer24WriteMusic(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return eaapi.V("player24"), nil
}
