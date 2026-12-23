package mai2

import (
	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// Config is Mai2Config: a view over mai2.yaml (with CFG_mai2_* overrides).
type Config struct {
	T *config.Tree
}

// NewConfig wraps a loaded tree (nil = all defaults).
func NewConfig(t *config.Tree) *Config {
	if t == nil {
		t = config.FromMap("mai2", nil)
	}
	return &Config{T: t}
}

// ServerEnable is server.enable.
func (c *Config) ServerEnable() bool { return c.T.Bool(true, "server", "enable") }

// ServerLoglevel is server.loglevel.
func (c *Config) ServerLoglevel() logging.Level {
	return logging.ParseLevel(c.T.Str("info", "server", "loglevel"))
}

// DeliverEnable is deliver.enable.
func (c *Config) DeliverEnable() bool { return c.T.Bool(false, "deliver", "enable") }

// DeliverUdbdlEnable is deliver.udbdl_enable.
func (c *Config) DeliverUdbdlEnable() bool { return c.T.Bool(false, "deliver", "udbdl_enable") }

// DeliverContentFolder is deliver.content_folder.
func (c *Config) DeliverContentFolder() string { return c.T.Str("", "deliver", "content_folder") }

// UploadsPhotos is uploads.photos.
func (c *Config) UploadsPhotos() bool { return c.T.Bool(false, "uploads", "photos") }

// UploadsPhotosDir is uploads.photos_dir.
func (c *Config) UploadsPhotosDir() string { return c.T.Str("", "uploads", "photos_dir") }

// UploadsMovies is uploads.movies.
func (c *Config) UploadsMovies() bool { return c.T.Bool(false, "uploads", "movies") }

// UploadsMoviesDir is uploads.movies_dir.
func (c *Config) UploadsMoviesDir() string { return c.T.Str("", "uploads", "movies_dir") }

// CryptoKeys is crypto.keys: internal version (string key, as YAML int keys
// are normalised) to [key, iv, salt]; key and iv are hex strings.
func (c *Config) CryptoKeys() map[string]any { return c.T.Map("crypto", "keys") }

// CryptoEncryptedOnly is crypto.encrypted_only.
func (c *Config) CryptoEncryptedOnly() bool { return c.T.Bool(false, "crypto", "encrypted_only") }

// ReadAssetHmacKey is read.asset_hmac_key (nil = None).
func (c *Config) ReadAssetHmacKey() *string { return c.T.OptStr("read", "asset_hmac_key") }

// ChartsEnable is chart_deliver.enable.
func (c *Config) ChartsEnable() bool { return c.T.Bool(false, "chart_deliver", "enable") }

// ChartsChartFolder is chart_deliver.chart_folder.
func (c *Config) ChartsChartFolder() string { return c.T.Str("", "chart_deliver", "chart_folder") }
