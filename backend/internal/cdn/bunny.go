package cdn

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"
)

// BunnyClient talks to the Bunny Storage HTTP API over HTTP/2.
// A single client is safe for concurrent use by multiple goroutines.
type BunnyClient struct {
	baseURL  string
	zone     string
	password string
	http     *http.Client
	tr       *http.Transport
}

// NewBunny creates a Bunny Storage HTTP/2 client.
func NewBunny(o Options) (*BunnyClient, error) {
	base := strings.TrimRight(strings.TrimSpace(o.BaseURL), "/")
	if base == "" {
		host := strings.TrimSpace(o.Host)
		if host == "" {
			return nil, errors.New("bunny: host is empty")
		}
		if strings.HasPrefix(host, "http://") || strings.HasPrefix(host, "https://") {
			base = strings.TrimRight(host, "/")
		} else {
			base = "https://" + host
		}
	}
	timeout := o.Timeout
	if timeout == 0 {
		timeout = 30 * time.Second
	}
	tr := &http.Transport{
		ForceAttemptHTTP2:   true,
		MaxIdleConns:        maxConns * 2,
		MaxIdleConnsPerHost: maxConns * 2,
		MaxConnsPerHost:     maxConns * 2,
		IdleConnTimeout:     90 * time.Second,
		TLSHandshakeTimeout: timeout,
		TLSClientConfig:     o.TLSConfig,
	}
	return &BunnyClient{
		baseURL:  base,
		zone:     strings.Trim(strings.TrimSpace(o.User), "/"),
		password: o.Password,
		http:     &http.Client{Transport: tr, Timeout: max(timeout*4, 2*time.Minute)},
		tr:       tr,
	}, nil
}

// Close releases idle HTTP connections.
func (b *BunnyClient) Close() error {
	b.tr.CloseIdleConnections()
	return nil
}

// MkdirAll is a no-op: Bunny Storage creates intermediate directories on PUT.
func (b *BunnyClient) MkdirAll(string) error { return nil }

func (b *BunnyClient) urlFor(remote string, trailingSlash bool) (string, error) {
	if strings.ContainsAny(remote, "\r\n\x00") {
		return "", errors.New("bunny: path contains CR/LF or NUL")
	}
	clean := path.Clean("/" + strings.TrimSpace(remote))
	if b.zone != "" && clean != "/"+b.zone && !strings.HasPrefix(clean, "/"+b.zone+"/") {
		clean = path.Join("/"+b.zone, clean)
	}
	var segs []string
	for _, s := range strings.Split(clean, "/") {
		if s == "" {
			continue
		}
		segs = append(segs, url.PathEscape(s))
	}
	u := b.baseURL + "/" + strings.Join(segs, "/")
	if trailingSlash && !strings.HasSuffix(u, "/") {
		u += "/"
	}
	return u, nil
}

type bunnyObject struct {
	ObjectName  string `json:"ObjectName"`
	Length      int64  `json:"Length"`
	Checksum    string `json:"Checksum"`
	IsDirectory bool   `json:"IsDirectory"`
}

// ListEntries returns the objects in dir. A missing folder returns an empty map.
func (b *BunnyClient) ListEntries(dir string) (map[string]Entry, error) {
	target, err := b.urlFor(dir, true)
	if err != nil {
		return nil, err
	}
	var body []byte
	err = b.retry(func() (bool, error) {
		req, err := http.NewRequest(http.MethodGet, target, nil)
		if err != nil {
			return false, err
		}
		req.Header.Set("AccessKey", b.password)
		req.Header.Set("Accept", "application/json")
		resp, err := b.http.Do(req)
		if err != nil {
			return true, err
		}
		defer resp.Body.Close()
		if resp.StatusCode == http.StatusNotFound {
			body = nil
			return false, nil
		}
		data, rerr := io.ReadAll(resp.Body)
		if resp.StatusCode != http.StatusOK {
			return retryableStatus(resp.StatusCode), bunnyStatusError("GET", dir, resp.StatusCode, data)
		}
		if rerr != nil {
			return true, rerr
		}
		body = data
		return false, nil
	})
	if err != nil {
		return nil, err
	}
	entries := map[string]Entry{}
	if len(body) == 0 {
		return entries, nil
	}
	var raw []bunnyObject
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, fmt.Errorf("bunny: decoding listing for %s: %w", dir, err)
	}
	for _, o := range raw {
		if o.ObjectName == "" || o.ObjectName == "." || o.ObjectName == ".." {
			continue
		}
		entries[o.ObjectName] = Entry{
			Size:   o.Length,
			SHA256: strings.ToUpper(strings.TrimSpace(o.Checksum)),
			IsDir:  o.IsDirectory,
		}
	}
	return entries, nil
}

// Store uploads r to remote with a SHA-256 Checksum header verified by Bunny.
func (b *BunnyClient) Store(remote string, r io.Reader) error {
	target, err := b.urlFor(remote, false)
	if err != nil {
		return err
	}
	var (
		size     int64
		checksum string
		openBody func() (io.Reader, error)
	)
	if rs, ok := r.(io.ReadSeeker); ok {
		start, err := rs.Seek(0, io.SeekCurrent)
		if err != nil {
			return err
		}
		h := sha256.New()
		n, err := io.Copy(h, rs)
		if err != nil {
			return err
		}
		size = n
		checksum = strings.ToUpper(hex.EncodeToString(h.Sum(nil)))
		openBody = func() (io.Reader, error) {
			if _, err := rs.Seek(start, io.SeekStart); err != nil {
				return nil, err
			}
			return io.NopCloser(rs), nil
		}
	} else {
		data, err := io.ReadAll(r)
		if err != nil {
			return err
		}
		sum := sha256.Sum256(data)
		size = int64(len(data))
		checksum = strings.ToUpper(hex.EncodeToString(sum[:]))
		openBody = func() (io.Reader, error) { return bytes.NewReader(data), nil }
	}

	return b.retry(func() (bool, error) {
		body, err := openBody()
		if err != nil {
			return false, err
		}
		req, err := http.NewRequest(http.MethodPut, target, body)
		if err != nil {
			return false, err
		}
		req.ContentLength = size
		req.Header.Set("AccessKey", b.password)
		req.Header.Set("Content-Type", "application/octet-stream")
		req.Header.Set("Checksum", checksum)
		resp, err := b.http.Do(req)
		if err != nil {
			return true, err
		}
		defer resp.Body.Close()
		data, _ := io.ReadAll(resp.Body)
		if resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusCreated {
			return false, nil
		}
		return retryableStatus(resp.StatusCode), bunnyStatusError("PUT", remote, resp.StatusCode, data)
	})
}

// Delete removes remote from Bunny Storage. A missing file (404) is not an error.
func (b *BunnyClient) Delete(remote string) error {
	target, err := b.urlFor(remote, false)
	if err != nil {
		return err
	}
	return b.retry(func() (bool, error) {
		req, err := http.NewRequest(http.MethodDelete, target, nil)
		if err != nil {
			return false, err
		}
		req.Header.Set("AccessKey", b.password)
		resp, err := b.http.Do(req)
		if err != nil {
			return true, err
		}
		defer resp.Body.Close()
		data, _ := io.ReadAll(resp.Body)
		if resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusNoContent || resp.StatusCode == http.StatusNotFound {
			return false, nil
		}
		return retryableStatus(resp.StatusCode), bunnyStatusError("DELETE", remote, resp.StatusCode, data)
	})
}

func retryableStatus(code int) bool {
	return code == http.StatusTooManyRequests || code == http.StatusRequestTimeout || code >= 500
}

func bunnyStatusError(method, remote string, code int, body []byte) error {
	if code == http.StatusUnauthorized || code == http.StatusForbidden {
		return fmt.Errorf("bunny %s %s: %d unauthorized (check cdn.username and cdn.password)", method, remote, code)
	}
	msg := strings.TrimSpace(string(body))
	if len(msg) > 200 {
		msg = msg[:200]
	}
	if msg != "" {
		return fmt.Errorf("bunny %s %s: HTTP %d: %s", method, remote, code, msg)
	}
	return fmt.Errorf("bunny %s %s: HTTP %d", method, remote, code)
}

func (b *BunnyClient) retry(fn func() (retryable bool, err error)) error {
	var err error
	for try := range 3 {
		var retryable bool
		retryable, err = fn()
		if err == nil || !retryable || try == 2 {
			return err
		}
		time.Sleep(time.Duration(try+1) * 250 * time.Millisecond)
	}
	return err
}
