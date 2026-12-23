// Package httpx has the response helpers that match what the Python
// handlers sent (Starlette Response, PlainTextResponse, JSONResponse).
package httpx

import (
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// Raw writes body with status 200 and no Content-Type, like
// starlette.responses.Response(body).
func Raw(w http.ResponseWriter, body []byte) { RawStatus(w, http.StatusOK, body) }

// RawStatus writes body with a status code and no Content-Type.
func RawStatus(w http.ResponseWriter, status int, body []byte) {
	w.Header()["Content-Type"] = nil // stop net/http sniffing one
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

// Typed writes body with a media type.
func Typed(w http.ResponseWriter, status int, mediaType string, body []byte) {
	w.Header().Set("Content-Type", mediaType)
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

// Text is PlainTextResponse.
func Text(w http.ResponseWriter, status int, s string) {
	Typed(w, status, "text/plain; charset=utf-8", []byte(s))
}

// JSON is JSONResponse / JSONResponseNoASCII (both keep insertion order;
// non-ASCII text is written as UTF-8).
func JSON(w http.ResponseWriter, status int, v any) {
	Typed(w, status, "application/json", jsonx.MustMarshal(v))
}

// Empty is Response() with a status code.
func Empty(w http.ResponseWriter, status int) { RawStatus(w, status, nil) }

// Body reads the whole request body. On an error (including a body over
// MaxBody) it returns no data, so callers that ignore the error see an empty
// request rather than a truncated one.
func Body(r *http.Request) ([]byte, error) {
	defer r.Body.Close()
	var b []byte
	var err error
	if r.ContentLength > 0 && r.ContentLength <= MaxBody {
		// Known length: one allocation instead of io.ReadAll's doubling.
		b = make([]byte, r.ContentLength)
		_, err = io.ReadFull(r.Body, b)
	} else {
		b, err = io.ReadAll(r.Body)
	}
	if err != nil {
		return nil, err
	}
	return b, nil
}

var trustProxy atomic.Bool

// SetTrustProxy controls whether ClientIP honors X-Forwarded-For headers from
// loopback or private reverse-proxy peers (server.is_using_proxy).
func SetTrustProxy(v bool) { trustProxy.Store(v) }

func isTrustedProxyPeer(host string) bool {
	ip := net.ParseIP(host)
	return ip != nil && (ip.IsLoopback() || ip.IsPrivate())
}

// ClientIP returns the verified client IP address. X-Forwarded-For is only
// honored when proxy trust is enabled and the direct peer is loopback or
// private, taking the rightmost valid IP added by the proxy.
func ClientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if trustProxy.Load() && isTrustedProxyPeer(host) {
		vals := r.Header.Values("X-Forwarded-For")
		for vi := len(vals) - 1; vi >= 0; vi-- {
			parts := strings.Split(vals[vi], ",")
			for i := len(parts) - 1; i >= 0; i-- {
				cand := strings.TrimSpace(parts[i])
				if net.ParseIP(cand) != nil {
					return cand
				}
			}
		}
	}
	return host
}

// PathInt returns an int path parameter (router converts {x:int}).
func PathInt(r *http.Request, name string) int {
	n, _ := strconv.Atoi(r.PathValue(name))
	return n
}
