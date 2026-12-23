package httpx

import (
	"net/http/httptest"
	"testing"
)

func TestClientIPProxyTrust(t *testing.T) {
	defer SetTrustProxy(false)

	// Proxy trust off: ignore X-Forwarded-For even from loopback.
	SetTrustProxy(false)
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "127.0.0.1:4321"
	r.Header.Set("X-Forwarded-For", "203.0.113.10")
	if got := ClientIP(r); got != "127.0.0.1" {
		t.Fatalf("trust off: got %q, want 127.0.0.1", got)
	}

	// Proxy trust on, public direct peer: ignore spoofed X-Forwarded-For.
	SetTrustProxy(true)
	r = httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "198.51.100.7:4321"
	r.Header.Set("X-Forwarded-For", "10.0.0.1")
	if got := ClientIP(r); got != "198.51.100.7" {
		t.Fatalf("public peer: got %q, want 198.51.100.7", got)
	}

	// Proxy trust on, loopback proxy peer: take rightmost valid IP (added by proxy).
	r = httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "127.0.0.1:4321"
	r.Header.Add("X-Forwarded-For", "1.2.3.4, 203.0.113.55")
	if got := ClientIP(r); got != "203.0.113.55" {
		t.Fatalf("loopback peer: got %q, want 203.0.113.55", got)
	}

	// Multiple X-Forwarded-For headers from private proxy peer: take rightmost header's last IP.
	r = httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "10.0.0.2:4321"
	r.Header.Add("X-Forwarded-For", "1.2.3.4")
	r.Header.Add("X-Forwarded-For", "198.51.100.99")
	if got := ClientIP(r); got != "198.51.100.99" {
		t.Fatalf("multi header: got %q, want 198.51.100.99", got)
	}
}
