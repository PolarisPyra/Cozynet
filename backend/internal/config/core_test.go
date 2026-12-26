package config

import "testing"

func TestTitleHostAndPortHelpers(t *testing.T) {
	t.Run("defaults", func(t *testing.T) {
		c := NewCore(FromMap("core", nil))
		if got := c.Server.TitleHostname(); got != "localhost" {
			t.Errorf("TitleHostname = %q, want localhost", got)
		}
		if c.Server.UseHTTPS() || c.Server.SSLEnable() {
			t.Errorf("expected UseHTTPS=false, SSLEnable=false by default")
		}
		if got := c.TitlePort(); got != 80 {
			t.Errorf("TitlePort = %d, want 80", got)
		}
		if got := c.TitlePortSSL(); got != 443 {
			t.Errorf("TitlePortSSL = %d, want 443", got)
		}
		if got := c.TitleOrigin(false); got != "http://localhost" {
			t.Errorf("TitleOrigin(false) = %q", got)
		}
		if got := c.TitleOrigin(true); got != "https://localhost" {
			t.Errorf("TitleOrigin(true) = %q", got)
		}
		if got := c.TitleHostPort(false); got != "localhost" {
			t.Errorf("TitleHostPort(false) = %q", got)
		}
		if got := c.TitleHostPort(true); got != "localhost" {
			t.Errorf("TitleHostPort(true) = %q", got)
		}
	})

	t.Run("dedicated title_hostname with nginx proxy on 443", func(t *testing.T) {
		c := NewCore(FromMap("core", map[string]any{
			"server": map[string]any{
				"hostname":       "allnet.example.com",
				"title_hostname": "title.example.com",
				"port":           8080,
				"use_https":      true,
				"is_using_proxy": true,
				"proxy_port":     0,
				"proxy_port_ssl": 443,
			},
		}))
		if got := c.Server.TitleHostname(); got != "title.example.com" {
			t.Errorf("TitleHostname = %q, want title.example.com", got)
		}
		if !c.Server.UseHTTPS() {
			t.Errorf("UseHTTPS = false, want true")
		}
		if got := c.TitlePort(); got != 80 {
			t.Errorf("TitlePort = %d, want 80 when proxied with proxy_port=0", got)
		}
		if got := c.TitlePortSSL(); got != 443 {
			t.Errorf("TitlePortSSL = %d, want 443", got)
		}
		if got := c.TitleOrigin(true); got != "https://title.example.com" {
			t.Errorf("TitleOrigin(true) = %q", got)
		}
		if got := c.TitleOrigin(false); got != "http://title.example.com" {
			t.Errorf("TitleOrigin(false) = %q", got)
		}
		if got := c.FormatOrigin("matching.example.com", true); got != "https://matching.example.com" {
			t.Errorf("FormatOrigin = %q", got)
		}
	})

	t.Run("native dual-port TLS on custom port", func(t *testing.T) {
		c := NewCore(FromMap("core", map[string]any{
			"server": map[string]any{
				"hostname":   "title.example.com",
				"port":       8080,
				"ssl_enable": true,
				"ssl_port":   8443,
			},
		}))
		if !c.Server.SSLEnable() {
			t.Errorf("SSLEnable = false, want true")
		}
		if got := c.TitleOrigin(false); got != "http://title.example.com:8080" {
			t.Errorf("TitleOrigin(false) = %q", got)
		}
		if got := c.TitleOrigin(true); got != "https://title.example.com:8443" {
			t.Errorf("TitleOrigin(true) = %q", got)
		}
		if got := c.TitleHostPort(true); got != "title.example.com:8443" {
			t.Errorf("TitleHostPort(true) = %q", got)
		}
	})

	t.Run("proxied custom ports", func(t *testing.T) {
		c := NewCore(FromMap("core", map[string]any{
			"server": map[string]any{
				"hostname":       "title.example.com",
				"port":           80,
				"is_using_proxy": true,
				"proxy_port":     8081,
				"proxy_port_ssl": 8444,
			},
		}))
		if got := c.TitleOrigin(false); got != "http://title.example.com:8081" {
			t.Errorf("TitleOrigin(false) = %q", got)
		}
		if got := c.TitleOrigin(true); got != "https://title.example.com:8444" {
			t.Errorf("TitleOrigin(true) = %q", got)
		}
	})
}
