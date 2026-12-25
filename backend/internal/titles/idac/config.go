package idac

import (
	"path/filepath"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// Constants is IDACConstants.
const (
	GameCode   = "SDGT"
	ConfigName = "idac.yaml"

	VerSeason1 = 0
	VerSeason2 = 1
	// VerSeason6 is not in ARTEMiS. It serves 2.00 and later (Season 3-6) in
	// the 3.41 format; the number follows "season id minus one", which the past
	// season requests rely on.
	VerSeason6 = 5

	// PublicDataVersion is the highest SDGT version allowed for cabinets
	// without a per-machine max_idac_version override (3.40; 3.41 is current).
	PublicDataVersion = 340
)

// VersionNames holds the versions that can be imported into.
var VersionNames = map[int]string{
	VerSeason1: "Initial D THE ARCADE Season 1",
	VerSeason2: "Initial D THE ARCADE Season 2",
	VerSeason6: "Initial D THE ARCADE Season 6",
}

// InternalVersion maps the version in the URL (150 = 1.50) to a season.
func InternalVersion(ver int) int {
	switch {
	case ver < 140:
		return VerSeason1
	case ver < 200:
		return VerSeason2
	}
	return VerSeason6
}

// Config is IDACConfig.
type Config struct{ T *config.Tree }

// LoadConfig reads idac.yaml from cfgDir (a missing file means defaults).
func LoadConfig(cfgDir string) (*Config, error) {
	t, err := config.Load("idac", filepath.Join(cfgDir, ConfigName))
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

// MatchingHost is server.matching_host.
func (c *Config) MatchingHost() string { return c.T.Str("127.0.0.1", "server", "matching_host") }

// Echo1 is server.port_echo1.
func (c *Config) Echo1() int { return c.T.Int(20001, "server", "port_echo1") }

// Echo2 is server.port_echo2.
func (c *Config) Echo2() int { return c.T.Int(20002, "server", "port_echo2") }

// MatchingP2P is server.port_matching_p2p.
func (c *Config) MatchingP2P() int { return c.T.Int(20003, "server", "port_matching_p2p") }

// Stamps is stamp.enabled_stamps, empty when stamp.enable is off. The game
// shows at most three.
func (c *Config) Stamps() []string {
	if !c.T.Bool(true, "stamp", "enable") {
		return nil
	}
	var out []string
	for _, v := range c.T.List("stamp", "enabled_stamps") {
		if s, ok := v.(string); ok && s != "" && len(out) < 3 {
			out = append(out, s)
		}
	}
	return out
}

// TimeTrial is timetrial.enabled_timetrial, "" when timetrial.enable is off.
func (c *Config) TimeTrial() string {
	if !c.T.Bool(true, "timetrial", "enable") {
		return ""
	}
	return c.T.Str("", "timetrial", "enabled_timetrial")
}

// TeamMaxMembers is team.max_members (3.x).
func (c *Config) TeamMaxMembers() int64 { return int64(max(1, c.T.Int(10, "team", "max_members"))) }
