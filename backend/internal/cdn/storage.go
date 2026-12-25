package cdn

import (
	"fmt"
	"io"
	"strings"
)

// Entry describes one object in a remote CDN directory.
type Entry struct {
	Size   int64  // -1 if the server did not report a size
	SHA256 string // uppercase hex SHA-256, or "" if the transport does not provide one
	IsDir  bool
}

// Storage is a remote CDN folder store (Bunny Storage HTTP/2 API or FTP/FTPS).
type Storage interface {
	ListEntries(dir string) (map[string]Entry, error)
	MkdirAll(dir string) error
	Store(remote string, r io.Reader) error
	Delete(remote string) error
	Close() error
}

// IsBunnyHost reports whether host is a Bunny Storage endpoint.
func IsBunnyHost(host string) bool {
	h := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(host), "."))
	return h == "storage.bunnycdn.com" || strings.HasSuffix(h, ".bunnycdn.com")
}

// ResolveProtocol returns "bunny" or "ftp" for o.
func ResolveProtocol(o Options) (string, error) {
	switch strings.ToLower(strings.TrimSpace(o.Protocol)) {
	case "", "auto":
		if o.BaseURL != "" || IsBunnyHost(o.Host) {
			return "bunny", nil
		}
		return "ftp", nil
	case "bunny", "http", "https":
		return "bunny", nil
	case "ftp", "ftps":
		return "ftp", nil
	default:
		return "", fmt.Errorf("unknown cdn.protocol %q (expected bunny or ftp)", o.Protocol)
	}
}

// Open connects to the configured CDN storage and returns the Storage client
// along with a short label for logging (e.g. "Bunny HTTP/2", "FTPS", "FTP").
func Open(o Options) (Storage, string, error) {
	proto, err := ResolveProtocol(o)
	if err != nil {
		return nil, "", err
	}
	if proto == "bunny" {
		b, err := NewBunny(o)
		if err != nil {
			return nil, "", err
		}
		return b, "Bunny HTTP/2", nil
	}
	c, err := Dial(o)
	if err != nil {
		return nil, "", err
	}
	label := "FTP"
	if o.TLS {
		label = "FTPS"
	}
	return c, label, nil
}
