package server

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"math/big"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func writeSelfSignedCert(t *testing.T, certPath, keyPath string, serial int64, modTime time.Time) {
	t.Helper()
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(serial),
		Subject:      pkix.Name{CommonName: "title.example.com"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(24 * time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		DNSNames:     []string{"title.example.com", "localhost"},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &priv.PublicKey, priv)
	if err != nil {
		t.Fatal(err)
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyDER, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		t.Fatal(err)
	}
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER})
	if err := os.WriteFile(certPath, certPEM, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(keyPath, keyPEM, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(certPath, modTime, modTime); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(keyPath, modTime, modTime); err != nil {
		t.Fatal(err)
	}
}

func TestMainTLSConfigAndReload(t *testing.T) {
	dir := t.TempDir()
	certPath := filepath.Join(dir, "title.pem")
	keyPath := filepath.Join(dir, "title.key")

	t1 := time.Now().Add(-2 * time.Minute).Truncate(time.Second)
	writeSelfSignedCert(t, certPath, keyPath, 1001, t1)

	tlsCfg, err := MainTLSConfig(certPath, keyPath)
	if err != nil {
		t.Fatalf("MainTLSConfig: %v", err)
	}
	if tlsCfg.MinVersion != tls.VersionTLS12 {
		t.Errorf("MinVersion = %#x, want TLS 1.2 (%#x)", tlsCfg.MinVersion, tls.VersionTLS12)
	}
	if len(tlsCfg.NextProtos) != 1 || tlsCfg.NextProtos[0] != "http/1.1" {
		t.Errorf("NextProtos = %v, want [http/1.1]", tlsCfg.NextProtos)
	}

	ln, err := tls.Listen("tcp", "127.0.0.1:0", tlsCfg)
	if err != nil {
		t.Fatalf("tls.Listen: %v", err)
	}
	srv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("ok"))
		}),
	}
	go srv.Serve(ln)
	defer srv.Close()
	url := "https://" + ln.Addr().String()

	fetchSerial := func() (*big.Int, string) {
		t.Helper()
		client := &http.Client{
			Transport: &http.Transport{
				TLSClientConfig: &tls.Config{
					InsecureSkipVerify: true,
					// Offer h2 + http/1.1 to verify the server forces http/1.1.
					NextProtos: []string{"h2", "http/1.1"},
				},
				// Disable keep-alives so each request performs a fresh TLS handshake.
				DisableKeepAlives: true,
			},
		}
		resp, err := client.Get(url)
		if err != nil {
			t.Fatalf("GET %s: %v", url, err)
		}
		defer resp.Body.Close()
		if resp.TLS == nil || len(resp.TLS.PeerCertificates) == 0 {
			t.Fatal("missing peer certificate")
		}
		return resp.TLS.PeerCertificates[0].SerialNumber, resp.TLS.NegotiatedProtocol
	}

	serial1, proto1 := fetchSerial()
	if serial1.Int64() != 1001 {
		t.Fatalf("initial cert serial = %d, want 1001", serial1.Int64())
	}
	if proto1 != "http/1.1" {
		t.Fatalf("negotiated ALPN = %q, want http/1.1", proto1)
	}

	// Simulate Certbot replacing cert/key with a newer mtime.
	t2 := t1.Add(time.Minute)
	writeSelfSignedCert(t, certPath, keyPath, 2002, t2)

	serial2, _ := fetchSerial()
	if serial2.Int64() != 2002 {
		t.Fatalf("reloaded cert serial = %d, want 2002", serial2.Int64())
	}

	// Missing files should fail on initial load.
	if _, err := MainTLSConfig(filepath.Join(dir, "missing.pem"), keyPath); err == nil {
		t.Error("expected error for missing cert file")
	}
}
