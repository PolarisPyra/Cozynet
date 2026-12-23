package popn

import (
	"context"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse"
)

// Base is PopnBase: the hooks every pop'n version shares.
type Base struct {
	eamuse.Base
	Cfg *Config
	DB  *Data
}

func (b *Base) setSelf(h eamuse.Hooks) { b.Self = h }

// CheckProfile is check_profile.
func (b *Base) CheckProfile(ctx context.Context, refid string) bool {
	user, ok := b.DB.User.GetUserIdByRefid(ctx, refid)
	if !ok {
		return false
	}
	return b.DB.GetProfile(ctx, user) != nil
}

// CheckSuccessionProfile is check_succession_profile.
func (b *Base) CheckSuccessionProfile(ctx context.Context, refid string) bool {
	return b.CheckProfile(ctx, refid)
}

// PreviousVersions is get_previous_versions: every older pop'n version.
func (b *Base) PreviousVersions() []eamuse.GameVer {
	var out []eamuse.GameVer
	for v := b.Version - 1; v >= VerBase; v-- {
		out = append(out, eamuse.GameVer{Game: b.Game, Version: v})
	}
	return out
}

var pcbeventNames = map[string]string{
	"M39.light":             "Pop'n Light Start",
	"M39.first.free":        "Pop'n First Play Free",
	"M39.standard.ec":       "Pop'n Standard Start w/ Paseli",
	"M39.pdata.w":           "Pop'n Player Data Write Failed",
	"M39.pdata.r":           "Pop'n Player Data Read Failed",
	"M39.mode.o":            "Pop'n Online Mode",
	"M39.mode.l":            "Pop'n Local Mode",
	"M39.match.o":           "Pop'n Online Match",
	"M39.match.l":           "Pop'n Local Match",
	"M39.single.o":          "Pop'n Online Solo",
	"M39.single.l":          "Pop'n Local Solo",
	"M39.tutorial.o":        "Pop'n Online Tutorial",
	"M39.tutorial.l":        "Pop'n Local Tutorial",
	"M39.tutorial.skip":     "Pop'n Tutorial Skip",
	"pp.M39.c.play":         "Pop'n Participation Credit Play",
	"pp.M39.p.play":         "Pop'n Participation Paseli Play",
	"pp.M39.p.premiumplay":  "Pop'n Participation Paseli Premium Play",
	"pp.M39.p.option":       "Pop'n Participation Paseli Beast Play",
	"pp.M39A.c.play":        "Pop'n (A) Participation Credit Play",
	"pp.M39A.p.play":        "Pop'n (A) Participation Paseli Play",
	"pp.M39A.p.premiumplay": "Pop'n (A) Participation Paseli Premium Play",
	"pp.M39A.p.option":      "Pop'n (A) Participation Paseli Beast Play",
	"pt.M39.play":           "Pop'n PT Credit Play",
}

// DecodePcbevent is decode_pcbevent. Python compares only the leading
// fields (M39.light.anything is still Light Start); the prefixes below do the
// same, and events too short for Python (an IndexError there) fall back.
func (b *Base) DecodePcbevent(event string, value int64) string {
	sp := strings.Split(event, ".")
	for n := min(len(sp), 4); n >= 2; n-- {
		if ret, ok := pcbeventNames[strings.Join(sp[:n], ".")]; ok {
			return ret
		}
	}
	return b.Base.DecodePcbevent(event, value)
}

var paseliItemNames = map[string]string{
	"start":          "4-Stage Start",
	"start_c":        "4-Stage Continue",
	"pstart":         "Premium Start",
	"pstart_c":       "Premium Continue",
	"normal_start":   "3-Stage Start",
	"normal_start_c": "3-Stage Continue",
	"pbstart":        "Beast Start",
	"pbstart_c":      "Beast Continue",
	"option":         "Option Start",
	"option_c":       "Option Continue",
}

// DecodePaseliItem is decode_paseli_item.
func (b *Base) DecodePaseliItem(event string) string {
	if event == "" {
		return "Unknown"
	}
	sp := strings.Split(event, "/")
	if sp[0] == "" {
		sp = sp[1:]
	}
	if len(sp) >= 2 && sp[0] == "eacoin" {
		if ret, ok := paseliItemNames[sp[1]]; ok {
			return ret
		}
	}
	return b.Base.DecodePaseliItem(event)
}
