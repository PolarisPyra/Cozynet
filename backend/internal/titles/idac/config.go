package idac

import (
	"path/filepath"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// Constants is IDACConstants.
const (
	GameCode   = "SDGT"
	ConfigName = "idac.yaml"

	VerSeason1 = 0 // 1.05 - 1.31 (ROM < 140)
	VerSeason2 = 1 // 1.40 - 1.70 (ROM 140 - 199)
	VerSeason3 = 2 // 2.00 - 2.31 (ROM 200 - 239)
	VerSeason4 = 3 // 2.40 - 2.80 (ROM 240 - 299)
	VerSeason5 = 4 // 3.00 - 3.21 (ROM 300 - 329, retail n-1)
	VerSeason6 = 5 // 3.30 - 3.41 (ROM 330 - 349, retail n-0)
)

// VersionNames holds the versions that can be imported into.
var VersionNames = map[int]string{
	VerSeason1: "Initial D THE ARCADE Season 1",
	VerSeason2: "Initial D THE ARCADE Season 2",
	VerSeason3: "Initial D THE ARCADE Season 3",
	VerSeason4: "Initial D THE ARCADE Season 4",
	VerSeason5: "Initial D THE ARCADE Season 5",
	VerSeason6: "Initial D THE ARCADE Season 6",
}

// InternalVersion maps the version in the URL (150 = 1.50, 321 = 3.21, 341 = 3.41)
// to its retail season index (season id minus one).
func InternalVersion(ver int) int {
	switch {
	case ver < 140:
		return VerSeason1
	case ver < 200:
		return VerSeason2
	case ver < 240:
		return VerSeason3
	case ver < 300:
		return VerSeason4
	case ver < 330:
		return VerSeason5
	case ver < 350:
		return VerSeason6
	}
	return -1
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

// UseHTTPS is server.use_https.
func (c *Config) UseHTTPS() bool { return c.T.Bool(false, "server", "use_https") }

// MatchingDomain is server.matching_domain: optional domain (or full URL)
// returned as domain_matching in boot/getconfigdata. When empty, Diana uses
// server.title_hostname / server.hostname.
func (c *Config) MatchingDomain() string {
	return strings.TrimSpace(c.T.Str("", "server", "matching_domain"))
}

// MatchingHost is server.matching_host.
func (c *Config) MatchingHost() string { return c.T.Str("127.0.0.1", "server", "matching_host") }

// Echo1 is server.port_echo1.
func (c *Config) Echo1() int { return c.T.Int(20001, "server", "port_echo1") }

// Echo2 is server.port_echo2.
func (c *Config) Echo2() int { return c.T.Int(20002, "server", "port_echo2") }

// MatchingP2P is server.port_matching_p2p.
func (c *Config) MatchingP2P() int { return c.T.Int(20003, "server", "port_matching_p2p") }

// AnnounceURL is server.announce_url: an optional base URL for time-release
// announcement pictures (defaults to <cdn.public_url>/idac/assets/pictures).
func (c *Config) AnnounceURL() string { return c.T.Str("", "server", "announce_url") }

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
