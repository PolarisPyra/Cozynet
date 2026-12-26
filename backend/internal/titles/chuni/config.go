package chuni

import (
	"fmt"
	"path/filepath"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/titles/chuni/chuniconst"
)

// ChuniConfig is titles/chuni/config.py ChuniConfig: chuni.yaml with the
// same sections, getters and defaults.
type ChuniConfig struct {
	T        *config.Tree
	Server   ChuniServerConfig
	Team     ChuniTeamConfig
	Mods     ChuniModsConfig
	Version  ChuniVersionConfig
	Crypto   ChuniCryptoConfig
	Matching ChuniMatchingConfig
}

// NewChuniConfig wraps a parsed chuni.yaml.
func NewChuniConfig(t *config.Tree) *ChuniConfig {
	if t == nil {
		t = config.FromMap("chuni", nil)
	}
	return &ChuniConfig{
		T:        t,
		Server:   ChuniServerConfig{t},
		Team:     ChuniTeamConfig{t},
		Mods:     ChuniModsConfig{t},
		Version:  ChuniVersionConfig{t},
		Crypto:   ChuniCryptoConfig{t},
		Matching: ChuniMatchingConfig{t},
	}
}

// LoadChuniConfig reads <cfgDir>/chuni.yaml; a missing file gives the
// defaults, like the Python servlet that only updated the config when the
// file existed.
func LoadChuniConfig(cfgDir string) (*ChuniConfig, error) {
	t, err := config.Load("chuni", filepath.Join(cfgDir, chuniconst.ConfigName))
	if err != nil {
		return nil, err
	}
	return NewChuniConfig(t), nil
}

// ChuniServerConfig is the server section.
type ChuniServerConfig struct{ t *config.Tree }

// Enable is server.enable (default true).
func (c ChuniServerConfig) Enable() bool { return c.t.Bool(true, "server", "enable") }

// Loglevel is server.loglevel (default "info") through str_to_loglevel.
func (c ChuniServerConfig) Loglevel() logging.Level {
	return logging.ParseLevel(c.t.Str("info", "server", "loglevel"))
}

// NewsMsg is server.news_msg (default "").
func (c ChuniServerConfig) NewsMsg() string { return c.t.Str("", "server", "news_msg") }

// UseHTTPS is server.use_https (default false).
func (c ChuniServerConfig) UseHTTPS() bool { return c.t.Bool(false, "server", "use_https") }

// ChuniTeamConfig is the team section.
type ChuniTeamConfig struct{ t *config.Tree }

// TeamName is team.name (default "").
func (c ChuniTeamConfig) TeamName() string { return c.t.Str("", "team", "name") }

// RankScale is team.rank_scale (default the string "False").
func (c ChuniTeamConfig) RankScale() string { return c.t.Str("False", "team", "rank_scale") }

// ChuniModsConfig is the mods section.
type ChuniModsConfig struct{ t *config.Tree }

// UseLoginBonus is mods.use_login_bonus (default true).
func (c ChuniModsConfig) UseLoginBonus() bool { return c.t.Bool(true, "mods", "use_login_bonus") }

// StockTickets is mods.stock_tickets (default None = nil).
func (c ChuniModsConfig) StockTickets() *string { return c.t.OptStr("mods", "stock_tickets") }

// StockCount is mods.stock_count (default 99).
func (c ChuniModsConfig) StockCount() int { return c.t.Int(99, "mods", "stock_count") }

// ChuniVersionConfig is the version section.
type ChuniVersionConfig struct{ t *config.Tree }

// Version is version.version(v): the {rom, data} mapping configured for an
// internal version. Like the Python dict lookup it panics (KeyError) when
// the version is not configured.
func (c ChuniVersionConfig) Version(version int64) map[string]any {
	m := c.t.Map("version")
	v, ok := m[fmt.Sprint(version)]
	if !ok {
		panic(fmt.Sprintf("KeyError: %d", version))
	}
	vm, ok := v.(map[string]any)
	if !ok {
		panic(fmt.Sprintf("TypeError: version %d is not a mapping", version))
	}
	return vm
}

// ChuniCryptoConfig is the crypto section.
type ChuniCryptoConfig struct{ t *config.Tree }

// Keys is crypto.keys: internal version ("11", "13_int", ...) to
// [key, iv, salt?, iterations?], hex strings (default {}).
func (c ChuniCryptoConfig) Keys() map[string]any { return c.t.Map("crypto", "keys") }

// EncryptedOnly is crypto.encrypted_only (default false).
func (c ChuniCryptoConfig) EncryptedOnly() bool { return c.t.Bool(false, "crypto", "encrypted_only") }

// ChuniMatchingConfig is the matching section.
type ChuniMatchingConfig struct{ t *config.Tree }

// Enable is matching.enable (default false).
func (c ChuniMatchingConfig) Enable() bool { return c.t.Bool(false, "matching", "enable") }

// MatchTimeLimit is matching.match_time_limit (default 60). The raw config
// value is returned because Python put it into the response as-is.
func (c ChuniMatchingConfig) MatchTimeLimit() any { return c.t.Get(60, "matching", "match_time_limit") }

// MatchErrorLimit is matching.match_error_limit (default 9999), raw like
// MatchTimeLimit.
func (c ChuniMatchingConfig) MatchErrorLimit() any {
	return c.t.Get(9999, "matching", "match_error_limit")
}

// MatchingURI is matching.matching_uri (optional override for matchingUri/matchingUriX).
func (c ChuniMatchingConfig) MatchingURI() string { return c.t.Str("", "matching", "matching_uri") }

// UDPHolePunchURI is matching.udp_hole_punch_uri (optional override).
func (c ChuniMatchingConfig) UDPHolePunchURI() string {
	return c.t.Str("", "matching", "udp_hole_punch_uri")
}

// ReflectorURI is matching.reflector_uri (optional override).
func (c ChuniMatchingConfig) ReflectorURI() string { return c.t.Str("", "matching", "reflector_uri") }
