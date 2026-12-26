package config

import (
	"fmt"
	"path/filepath"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// Core mirrors core/config.py CoreConfig. Field accessors keep the Python
// names and defaults.
type Core struct {
	T        *Tree
	Server   ServerConfig
	Title    TitleConfig
	Database DatabaseConfig
	Allnet   AllnetConfig
	Billing  BillingConfig
	Aimedb   AimedbConfig
	Chimedb  ChimedbConfig
	Mucha    MuchaConfig
	Cdn      CdnConfig
	Eamuse   EamuseConfig
}

// LoadCore reads <dir>/core.yaml.
func LoadCore(dir string) (*Core, error) {
	t, err := Load("core", filepath.Join(dir, "core.yaml"))
	if err != nil {
		return nil, err
	}
	return NewCore(t), nil
}

// NewCore wraps a tree.
func NewCore(t *Tree) *Core {
	return &Core{T: t, Server: ServerConfig{t}, Title: TitleConfig{t}, Database: DatabaseConfig{t},
		Allnet: AllnetConfig{t}, Billing: BillingConfig{t},
		Aimedb: AimedbConfig{t}, Chimedb: ChimedbConfig{t}, Mucha: MuchaConfig{t}, Cdn: CdnConfig{t}, Eamuse: EamuseConfig{t}}
}

// CdnConfig is the storage diana-read uploads extracted images to
// (Diana only; Python has no such section).
type CdnConfig struct{ t *Tree }

func (c CdnConfig) Enable() bool { return c.t.Bool(false, "cdn", "enable") }

// Protocol selects the CDN transport: "bunny" (Bunny Storage HTTP/2 API),
// "ftp" (FTP/FTPS), or "" to auto-detect ("bunny" for *.bunnycdn.com, else "ftp").
func (c CdnConfig) Protocol() string { return c.t.Str("", "cdn", "protocol") }
func (c CdnConfig) Host() string     { return c.t.Str("", "cdn", "host") }
func (c CdnConfig) Port() int        { return c.t.Int(21, "cdn", "port") }
func (c CdnConfig) Username() string { return c.t.Str("", "cdn", "username") }
func (c CdnConfig) Password() string { return c.t.Str("", "cdn", "password") }

// TLS is explicit FTPS (AUTH TLS); on by default, as in FileZilla.
func (c CdnConfig) TLS() bool { return c.t.Bool(true, "cdn", "tls") }

// Path is the remote folder for the images of a title module (chuni,
// ongeki, mai2, idac).
func (c CdnConfig) Path(module string) string { return c.t.Str("", "cdn", "paths", module) }

// AssetHmacKey hashes the file names of every game's images.
func (c CdnConfig) AssetHmacKey() string { return c.t.Str("", "cdn", "asset_hmac_key") }

// PublicURL is the public base URL of the folder that holds each game's
// <game>/assets directory (matching Cozynet's CDN_URL, e.g. https://cdn.example.com/client).
func (c CdnConfig) PublicURL() string { return c.t.Str("", "cdn", "public_url") }

type ServerConfig struct{ t *Tree }

func (c ServerConfig) ListenAddress() string { return c.t.Str("127.0.0.1", "server", "listen_address") }
func (c ServerConfig) Hostname() string      { return c.t.Str("localhost", "server", "hostname") }

// TitleHostname is server.title_hostname, falling back to server.hostname.
// Lets operators point title/matching URLs at a dedicated domain while
// keeping server.hostname unchanged if needed.
func (c ServerConfig) TitleHostname() string {
	if h := strings.TrimSpace(c.t.Str("", "server", "title_hostname")); h != "" {
		return h
	}
	return c.Hostname()
}
func (c ServerConfig) Port() int       { return c.t.Int(80, "server", "port") }
func (c ServerConfig) UseHTTPS() bool  { return c.t.Bool(false, "server", "use_https") }
func (c ServerConfig) SSLEnable() bool { return c.t.Bool(false, "server", "ssl_enable") }
func (c ServerConfig) SSLPort() int    { return c.t.Int(443, "server", "ssl_port") }
func (c ServerConfig) SSLKey() string  { return c.t.Str("cert/title.key", "server", "ssl_key") }
func (c ServerConfig) SSLCert() string { return c.t.Str("cert/title.pem", "server", "ssl_cert") }
func (c ServerConfig) AllowUserRegistration() bool {
	return c.t.Bool(true, "server", "allow_user_registration")
}
func (c ServerConfig) AllowUnregisteredSerials() bool {
	return c.t.Bool(true, "server", "allow_unregistered_serials")
}
func (c ServerConfig) Name() string           { return c.t.Str("Diana", "server", "name") }
func (c ServerConfig) IsDevelop() bool        { return c.t.Bool(false, "server", "is_develop") }
func (c ServerConfig) IsUsingProxy() bool     { return c.t.Bool(false, "server", "is_using_proxy") }
func (c ServerConfig) ProxyPort() int         { return c.t.Int(0, "server", "proxy_port") }
func (c ServerConfig) ProxyPortSSL() int      { return c.t.Int(0, "server", "proxy_port_ssl") }
func (c ServerConfig) LogDir() string         { return c.t.Str("logs", "server", "log_dir") }
func (c ServerConfig) CheckArcadeIP() bool    { return c.t.Bool(false, "server", "check_arcade_ip") }
func (c ServerConfig) StrictIPChecking() bool { return c.t.Bool(false, "server", "strict_ip_checking") }

type TitleConfig struct{ t *Tree }

func (c TitleConfig) Loglevel() logging.Level {
	return logging.ParseLevel(c.t.Str("info", "title", "loglevel"))
}
func (c TitleConfig) RebootStartTime() string { return c.t.Str("", "title", "reboot_start_time") }
func (c TitleConfig) RebootEndTime() string   { return c.t.Str("", "title", "reboot_end_time") }

// DatabaseConfig keeps the Python keys. protocol/port defaults are changed
// for Postgres: port 5432 unless set; a 3306 port in an old config is
// treated as "not migrated yet" and replaced with 5432.
type DatabaseConfig struct{ t *Tree }

func (c DatabaseConfig) Host() string     { return c.t.Str("localhost", "database", "host") }
func (c DatabaseConfig) Username() string { return c.t.Str("aime", "database", "username") }
func (c DatabaseConfig) Password() string { return c.t.Str("aime", "database", "password") }
func (c DatabaseConfig) Name() string     { return c.t.Str("aime", "database", "name") }
func (c DatabaseConfig) Port() int {
	p := c.t.Int(5432, "database", "port")
	if p == 3306 && c.Protocol() != "postgres" {
		return 5432
	}
	return p
}

// SSHHost is the host diana-read reaches the database through (empty: directly).
func (c DatabaseConfig) SSHHost() string  { return c.t.Str("", "database", "ssh_host") }
func (c DatabaseConfig) Protocol() string { return c.t.Str("postgres", "database", "protocol") }
func (c DatabaseConfig) SSLEnabled() bool { return c.t.Bool(false, "database", "ssl_enabled") }
func (c DatabaseConfig) SSLMode() string {
	if m := c.t.Str("", "database", "ssl_mode"); m != "" {
		return m
	}
	if c.SSLEnabled() {
		return "require"
	}
	return "disable"
}
func (c DatabaseConfig) MaxConns() int { return c.t.Int(8, "database", "max_connections") }
func (c DatabaseConfig) Loglevel() logging.Level {
	return logging.ParseLevel(c.t.Str("info", "database", "loglevel"))
}

type AllnetConfig struct{ t *Tree }

func (c AllnetConfig) Standalone() bool { return c.t.Bool(false, "allnet", "standalone") }
func (c AllnetConfig) Port() int        { return c.t.Int(80, "allnet", "port") }
func (c AllnetConfig) Loglevel() logging.Level {
	return logging.ParseLevel(c.t.Str("info", "allnet", "loglevel"))
}
func (c AllnetConfig) AllowOnlineUpdates() bool {
	return c.t.Bool(false, "allnet", "allow_online_updates")
}
func (c AllnetConfig) UpdateCfgFolder() string { return c.t.Str("", "allnet", "update_cfg_folder") }
func (c AllnetConfig) SaveBilling() bool       { return c.t.Bool(false, "allnet", "save_billing") }
func (c AllnetConfig) AllnetLiteKeys() map[string]any {
	return c.t.Map("allnet", "allnet_lite_keys")
}

type BillingConfig struct{ t *Tree }

func (c BillingConfig) Standalone() bool { return c.t.Bool(true, "billing", "standalone") }
func (c BillingConfig) Loglevel() logging.Level {
	return logging.ParseLevel(c.t.Str("info", "billing", "loglevel"))
}
func (c BillingConfig) Port() int       { return c.t.Int(8443, "billing", "port") }
func (c BillingConfig) SSLKey() string  { return c.t.Str("cert/server.key", "billing", "ssl_key") }
func (c BillingConfig) SSLCert() string { return c.t.Str("cert/server.pem", "billing", "ssl_cert") }
func (c BillingConfig) SigningKey() string {
	return c.t.Str("cert/billing.key", "billing", "signing_key")
}

type AimedbConfig struct{ t *Tree }

func (c AimedbConfig) Enable() bool          { return c.t.Bool(true, "aimedb", "enable") }
func (c AimedbConfig) ListenAddress() string { return c.t.Str("", "aimedb", "listen_address") }
func (c AimedbConfig) Loglevel() logging.Level {
	return logging.ParseLevel(c.t.Str("info", "aimedb", "loglevel"))
}
func (c AimedbConfig) Port() int              { return c.t.Int(22345, "aimedb", "port") }
func (c AimedbConfig) Key() string            { return c.t.Str("", "aimedb", "key") }
func (c AimedbConfig) IDSecret() string       { return c.t.Str("", "aimedb", "id_secret") }
func (c AimedbConfig) IDLifetimeSeconds() int { return c.t.Int(86400, "aimedb", "id_lifetime_seconds") }

type ChimedbConfig struct{ t *Tree }

func (c ChimedbConfig) Enable() bool { return c.t.Bool(true, "chimedb", "enable") }
func (c ChimedbConfig) Loglevel() logging.Level {
	return logging.ParseLevel(c.t.Str("info", "chimedb", "loglevel"))
}
func (c ChimedbConfig) Key() string { return c.t.Str("", "chimedb", "key") }

type MuchaConfig struct{ t *Tree }

func (c MuchaConfig) Loglevel() logging.Level {
	return logging.ParseLevel(c.t.Str("info", "mucha", "loglevel"))
}

// EamuseConfig is the eamuse section (e-amusement network for Konami games).
type EamuseConfig struct{ t *Tree }

func (c EamuseConfig) Enable() bool   { return c.t.Bool(true, "eamuse", "enable") }
func (c EamuseConfig) UseHTTPS() bool { return c.t.Bool(false, "eamuse", "use_https") }
func (c EamuseConfig) Loglevel() logging.Level {
	return logging.ParseLevel(c.t.Str("info", "eamuse", "loglevel"))
}

// SharedSecret is the hex RC4 secret mixed into each packet key.
func (c EamuseConfig) SharedSecret() string { return c.t.Str("", "eamuse", "shared_secret") }

// CardKey is the 24-character key for converting card UIDs to card ids.
func (c EamuseConfig) CardKey() string { return c.t.Str("", "eamuse", "card_key") }
func (c EamuseConfig) KeepaliveGatewayAddr() string {
	return c.t.Str("127.0.0.1", "eamuse", "keepalive_gateway_addr")
}
func (c EamuseConfig) KeepaliveCenterAddr() string {
	return c.t.Str("127.0.0.1", "eamuse", "keepalive_center_addr")
}
func (c EamuseConfig) GlobalPaseliBalances() bool {
	return c.t.Bool(true, "eamuse", "global_paseli_balances")
}
func (c EamuseConfig) GlobalInfinitePaseli() bool {
	return c.t.Bool(true, "eamuse", "global_infinite_paseli")
}

// TitlePort is Utils.get_title_port.
func (c *Core) TitlePort() int {
	if c.Server.IsUsingProxy() {
		if p := c.Server.ProxyPort(); p != 0 {
			return p
		}
		return 80
	}
	return c.Server.Port()
}

// TitlePortSSL is Utils.get_title_port_ssl.
func (c *Core) TitlePortSSL() int {
	if c.Server.IsUsingProxy() {
		if p := c.Server.ProxyPortSSL(); p != 0 {
			return p
		}
		return 443
	}
	if p := c.Server.SSLPort(); p != 0 {
		return p
	}
	return 443
}

// FormatHostPort formats host with the active HTTP or HTTPS title port,
// omitting the default port (80 for HTTP, 443 for HTTPS).
func (c *Core) FormatHostPort(host string, https bool) string {
	if https {
		if p := c.TitlePortSSL(); p != 0 && p != 443 {
			return fmt.Sprintf("%s:%d", host, p)
		}
		return host
	}
	if p := c.TitlePort(); p != 0 && p != 80 {
		return fmt.Sprintf("%s:%d", host, p)
	}
	return host
}

// FormatOrigin returns "http(s)://<host>[:port]" using the active title port.
func (c *Core) FormatOrigin(host string, https bool) string {
	if https {
		return "https://" + c.FormatHostPort(host, true)
	}
	return "http://" + c.FormatHostPort(host, false)
}

// TitleHostPort returns "<title_hostname>[:port]" for the active HTTP or HTTPS
// title server, omitting default ports 80 and 443.
func (c *Core) TitleHostPort(https bool) string {
	return c.FormatHostPort(c.Server.TitleHostname(), https)
}

// TitleOrigin returns "http(s)://<title_hostname>[:port]" for title URLs.
func (c *Core) TitleOrigin(https bool) string {
	return c.FormatOrigin(c.Server.TitleHostname(), https)
}
