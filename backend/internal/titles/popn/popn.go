// Package popn is titles/popn: pop'n music (M39) from Usaneko to Hi☆Cheers on
// the e-amusement servlet.
package popn

import (
	"context"
	"path/filepath"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse"
	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse/eaapi"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// Constants is PopnConstants.
const (
	GameCode   = "M39"
	ConfigName = "popn.yaml"

	VerBase     = 0
	VerUsaneko  = 24
	VerPeace    = 25
	VerKaimei   = 26
	VerUnilab   = 27
	VerJamFizz  = 28
	VerHiCheers = 29

	// PublicDataVersion is the strict n-1 public version cap for pop'n music:
	// Jam&Fizz (28) is public; High☆Cheers!! (29) requires preview or explicit grant.
	PublicDataVersion = VerJamFizz
)

// VersionNames is PopnConstants.VERSION_NAMES.
var VersionNames = []string{
	"Pop'n Music",
	"Pop'n Music 2",
	"Pop'n Music 3",
	"Pop'n Music 4",
	"Pop'n Music 5",
	"Pop'n Music 6",
	"Pop'n Music 7",
	"Pop'n Music 8",
	"Pop'n Music 9",
	"Pop'n Music 10",
	"Pop'n Music 11",
	"Pop'n Music 12 いろは",
	"Pop'n Music 13 CARNIVAL",
	"Pop'n Music 14 FEVER",
	"Pop'n Music 15 ADVENTURE",
	"Pop'n Music 16 PARTY",
	"Pop'n Music 17 THE MOVIE",
	"Pop'n Music 18 せんごく列伝",
	"Pop'n Music 19 TUNE STREET",
	"HELLO! POP'N MUSIC",
	"Pop'n Music 20 fantasia",
	"Pop'n Music Sunny Park",
	"Pop'n Music ラピストリア",
	"Pop'n Music Éclale",
	"Pop'n Music うさぎと猫と少年の夢",
	"Pop'n Music peace",
	"Pop'n Music 解明リドルズ",
	"Pop'n Music UniLab",
	"Pop'n Music Jam&Fizz",
	"Pop'n Music High☆Cheers!!",
}

// GameVerToString is PopnConstants.game_ver_to_string.
func GameVerToString(ver int) string { return VersionNames[ver] }

// Config is PopnConfig.
type Config struct{ T *config.Tree }

// LoadConfig reads popn.yaml from cfgDir (a missing file means defaults).
func LoadConfig(cfgDir string) (*Config, error) {
	t, err := config.Load("popn", filepath.Join(cfgDir, ConfigName))
	if err != nil {
		return nil, err
	}
	return &Config{T: t}, nil
}

// Enable is server.enable.
func (c *Config) Enable() bool { return c.T.Bool(true, "server", "enable") }

// Loglevel is server.loglevel.
func (c *Config) Loglevel() logging.Level {
	return logging.ParseLevel(c.T.Str("info", "server", "loglevel"))
}

func init() {
	eamuse.Register(eamuse.Module{
		Name:      "popn",
		GameCodes: []string{GameCode},
		IsEnabled: func(_ string, _ *config.Core, cfgDir string) bool {
			c, err := LoadConfig(cfgDir)
			return err == nil && c.Enable()
		},
		New: func(env *title.Env) (eamuse.Dispatcher, error) { return New(env) },
	})
	title.RegisterReader([]string{GameCode}, Read)
}

// Dispatcher is PopnDispatch.
type Dispatcher struct {
	env  *title.Env
	cfg  *Config
	log  *logging.Logger
	data *Data
}

// New builds the dispatcher.
func New(env *title.Env) (*Dispatcher, error) {
	cfg, err := LoadConfig(env.CfgDir)
	if err != nil {
		return nil, err
	}
	return &Dispatcher{
		env: env, cfg: cfg,
		log:  env.Logger("popn", "Pop'n Music", cfg.Loglevel()),
		data: NewData(env.Data),
	}, nil
}

// GameVersion is get_game_version: the internal version by datecode.
func (d *Dispatcher) GameVersion(p *eamuse.Protocol) int {
	dc := p.Model.Ext
	switch {
	case dc < 2016121400:
		return -1
	case dc <= 2018082100:
		return VerUsaneko
	case dc <= 2020092800:
		return VerPeace
	case dc <= 2022090500:
		return VerKaimei
	case dc < 2024010100:
		return VerUnilab
	case dc < 2025010100:
		return VerJamFizz
	}
	return VerHiCheers
}

// Handler builds the version's handler for one request (the handler classes
// of index.py); nil when the version has none.
func (d *Dispatcher) Handler(p *eamuse.Protocol, ver int) any {
	b := Base{
		Base: eamuse.Base{
			Core: d.env.Core, Data: d.env.Data, Log: d.log, Proto: p,
			Game: GameCode, Version: ver,
			ExtraServices: []eamuse.Service{{Name: "local2"}, {Name: "lobby2"}},
		},
		Cfg: d.cfg, DB: d.data,
	}
	var h interface {
		eamuse.Hooks
		setSelf(eamuse.Hooks)
	}
	switch ver {
	case VerUsaneko:
		h = &Usaneko{b}
	case VerPeace:
		h = &Peace{Usaneko{b}}
	case VerKaimei:
		h = &Kaimei{Peace{Usaneko{b}}}
	case VerUnilab:
		h = &Unilab{Kaimei{Peace{Usaneko{b}}}}
	case VerJamFizz:
		h = &JamFizz{Unilab{Kaimei{Peace{Usaneko{b}}}}}
	case VerHiCheers:
		hc := &HiCheers{JamFizz{Unilab{Kaimei{Peace{Usaneko{b}}}}}}
		// self.extra_services.update(local, lobby, local2, local3, lobby2)
		// on Usaneko's {local2, lobby2}.
		hc.ExtraServices = append(hc.ExtraServices,
			eamuse.Service{Name: "local"}, eamuse.Service{Name: "lobby"}, eamuse.Service{Name: "local3"})
		h = hc
	default:
		return nil
	}
	h.setSelf(h)
	return h
}

func (d *Dispatcher) checkMachineVersion(ctx context.Context, p *eamuse.Protocol, ver int) bool {
	if d.env == nil || d.env.Core == nil || d.env.Core.Server.AllowUnregisteredSerials() {
		return true
	}
	if d.env.Data == nil || d.env.Data.DB == nil || d.env.Data.DB.Pool == nil || d.env.Data.Perm == nil {
		return true
	}
	machine := d.env.Data.Arcade.GetBemaniMachine(ctx, p.PCBID)
	if machine == nil {
		policy := d.env.Data.Perm.GetGameVersionPolicy(ctx, "popn", PublicDataVersion)
		if !policy.EnforceCabinetGate || ver <= policy.PublicMaxROMVersion {
			return true
		}
		d.log.Warnf("Unrecognized PCBID %s attempted connecting to Pop'n v%d", p.PCBID, ver)
		return false
	}
	allowed, maxAllowed, valid := d.env.Data.Perm.HasCabinetVersionAccess(
		ctx, machine, "popn", ver, ver, PublicDataVersion, "max_popn_version",
	)
	if !valid {
		d.log.Warnf("PCBID %s has invalid max_popn_version in machine data", p.PCBID)
		return false
	}
	if !allowed {
		d.log.Warnf("PCBID %s attempted connecting to Pop'n v%d above allowed version (%d)", p.PCBID, ver, maxAllowed)
		return false
	}
	return true
}

// Dispatch is dispatch.
func (d *Dispatcher) Dispatch(ctx context.Context, p *eamuse.Protocol, ver int) (*eaapi.Node, error) {
	if !d.checkMachineVersion(ctx, p, ver) {
		return nil, nil
	}
	h := d.Handler(p, ver)
	if h == nil {
		d.log.Errorf("Pop'n version %d has no implemented handler", ver)
		return nil, nil
	}
	n, found, err := eamuse.Call(ctx, h, p)
	if !found {
		d.log.Warnf("%s does not dispatch %s", p.Model.GameCode, p.Method)
		return nil, nil
	}
	return n, err
}
