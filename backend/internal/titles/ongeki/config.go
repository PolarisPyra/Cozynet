package ongeki

import (
	"strconv"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// Config is OngekiConfig: a view over ongeki.yaml (with CFG_ongeki_* overrides).
type Config struct {
	T *config.Tree
}

// NewConfig wraps a loaded tree (nil = all defaults).
func NewConfig(t *config.Tree) *Config {
	if t == nil {
		t = config.FromMap("ongeki", nil)
	}
	return &Config{T: t}
}

// ServerEnable is server.enable.
func (c *Config) ServerEnable() bool { return c.T.Bool(true, "server", "enable") }

// ServerLoglevel is server.loglevel.
func (c *Config) ServerLoglevel() logging.Level {
	return logging.ParseLevel(c.T.Str("info", "server", "loglevel"))
}

// ServerUseHTTPS is server.use_https.
func (c *Config) ServerUseHTTPS() bool { return c.T.Bool(false, "server", "use_https") }

// GachasEnabledGachas is gachas.enabled_gachas.
func (c *Config) GachasEnabledGachas() []any { return c.T.List("gachas", "enabled_gachas") }

// Version is version.version(v): the {"card_maker": ...} mapping for an
// ONGEKI version, or nil when absent. YAML int keys are looked up as strings.
func (c *Config) Version(v int) map[string]any {
	m := c.T.Map("version")
	x, _ := m[strconv.Itoa(v)].(map[string]any)
	return x
}

// CryptoKeys is crypto.keys: internal version (string key) to
// [key, iv, salt] hex strings.
func (c *Config) CryptoKeys() map[string]any { return c.T.Map("crypto", "keys") }

// CryptoEncryptedOnly is crypto.encrypted_only.
func (c *Config) CryptoEncryptedOnly() bool { return c.T.Bool(false, "crypto", "encrypted_only") }

// ReadAssetHmacKey is read.asset_hmac_key (nil = None).
func (c *Config) ReadAssetHmacKey() *string { return c.T.OptStr("read", "asset_hmac_key") }
