package cdn

import (
	"bufio"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"fmt"
	"io"
	"math/big"
	"net"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeFTP is an in-memory FTP server with the commands Client uses.
type fakeFTP struct {
	t       *testing.T
	ln      net.Listener
	tlsConf *tls.Config
	mu      sync.Mutex
	files   map[string][]byte
	dirs    map[string]bool
	stors   int
	noMLSD  bool
}

func newFakeFTP(t *testing.T, withTLS bool) *fakeFTP {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeFTP{t: t, ln: ln, files: map[string][]byte{}, dirs: map[string]bool{"/": true}}
	if withTLS {
		f.tlsConf = selfSigned(t)
	}
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go f.serve(c)
		}
	}()
	t.Cleanup(func() { ln.Close() })
	return f
}

func (f *fakeFTP) port() int { return f.ln.Addr().(*net.TCPAddr).Port }

func (f *fakeFTP) serve(c net.Conn) {
	defer c.Close()
	r, w := bufio.NewReader(c), c
	reply := func(s string) { fmt.Fprintf(w, "%s\r\n", s) }
	reply("220-fake\r\n220 ready")
	var dataLn net.Listener
	prot := false
	cwd := "/"
	accept := func() net.Conn {
		dc, err := dataLn.Accept()
		dataLn.Close()
		if err != nil {
			return nil
		}
		if prot {
			return tls.Server(dc, f.tlsConf)
		}
		return dc
	}
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		verb, arg, _ := strings.Cut(strings.TrimRight(line, "\r\n"), " ")
		switch verb {
		case "AUTH":
			reply("234 go")
			tc := tls.Server(c, f.tlsConf)
			c, r, w = tc, bufio.NewReader(tc), tc
		case "PBSZ":
			reply("200 ok")
		case "PROT":
			prot = true
			reply("200 ok")
		case "USER":
			reply("331 pass")
		case "PASS":
			if arg != "secret" {
				reply("530 no")
				continue
			}
			reply("230 in")
		case "TYPE":
			reply("200 ok")
		case "EPSV":
			dataLn, _ = net.Listen("tcp", "127.0.0.1:0")
			reply(fmt.Sprintf("229 Entering Extended Passive Mode (|||%d|)", dataLn.Addr().(*net.TCPAddr).Port))
		case "FEAT":
			if f.noMLSD {
				reply("211-Extensions supported:\r\n UTF8\r\n211 End")
			} else {
				reply("211-Extensions supported:\r\n MLST type*;size*;\r\n211 End")
			}
		case "CWD":
			f.mu.Lock()
			ok := f.dirs[arg]
			f.mu.Unlock()
			if !ok {
				reply("550 Directory Not Found")
				continue
			}
			cwd = arg
			reply("250 directory changed")
		case "MLSD", "LIST":
			// Like Bunny: no path arguments, and no MLSD when noMLSD.
			if arg != "" || (verb == "MLSD" && f.noMLSD) {
				dataLn.Close()
				reply("450 Requested file action not taken")
				continue
			}
			f.mu.Lock()
			var names []string
			for p := range f.files {
				if path.Dir(p) == cwd {
					names = append(names, path.Base(p))
				}
			}
			f.mu.Unlock()
			reply("150 here")
			dc := accept()
			for _, n := range names {
				if verb == "MLSD" {
					fmt.Fprintf(dc, "type=file;size=1; %s\r\n", n)
				} else {
					fmt.Fprintf(dc, "-rwxrwxrwx    2 2003     2003         2964 Sep 28  2025 %s\r\n", n)
				}
			}
			dc.Close()
			reply("226 done")
		case "MKD":
			f.mu.Lock()
			exists := f.dirs[arg]
			parent := f.dirs[path.Dir(arg)]
			if !exists && parent {
				f.dirs[arg] = true
			}
			f.mu.Unlock()
			switch {
			case exists:
				reply("550 exists")
			case !parent:
				reply("550 no parent")
			default:
				reply("257 created")
			}
		case "STOR":
			if !f.dirs[path.Dir(arg)] {
				dataLn.Close()
				reply("550 no dir")
				continue
			}
			reply("150 send")
			dc := accept()
			b, _ := io.ReadAll(dc)
			dc.Close()
			f.mu.Lock()
			f.files[arg] = b
			f.stors++
			f.mu.Unlock()
			reply("226 stored")
		case "QUIT":
			reply("221 bye")
			return
		default:
			reply("502 not implemented")
		}
	}
}

func selfSigned(t *testing.T) *tls.Config {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tmpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "127.0.0.1"},
		IPAddresses: []net.IP{net.ParseIP("127.0.0.1")}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	return &tls.Config{Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}}}
}

type testLog struct{ t *testing.T }

func (l testLog) Infof(f string, a ...any) { l.t.Logf(f, a...) }
func (l testLog) Warnf(f string, a ...any) { l.t.Logf(f, a...) }

func writeTree(t *testing.T, files map[string]string) string {
	dir := t.TempDir()
	for p, s := range files {
		full := filepath.Join(dir, p)
		os.MkdirAll(filepath.Dir(full), 0o755)
		if err := os.WriteFile(full, []byte(s), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func TestSync(t *testing.T) {
	for _, tc := range []struct {
		name        string
		tls, noMLSD bool
	}{{"plain", false, false}, {"ftps", true, false}, {"list", false, true}, {"ftps-list", true, true}} {
		t.Run(tc.name, func(t *testing.T) {
			srv := newFakeFTP(t, tc.tls)
			srv.noMLSD = tc.noMLSD
			// One file already on the server, with other content: kept.
			srv.dirs["/cdn"], srv.dirs["/cdn/chunithm"], srv.dirs["/cdn/chunithm/avatar"] = true, true, true
			srv.files["/cdn/chunithm/avatar/a.webp"] = []byte("old")
			local := writeTree(t, map[string]string{
				"avatar/a.webp": "new", "avatar/b.webp": "bbb", "jacket/c.webp": "ccc",
			})
			o := Options{Host: "127.0.0.1", Port: srv.port(), User: "zone", Password: "secret", TLS: tc.tls, Timeout: 5 * time.Second}
			if tc.tls {
				pool := x509.NewCertPool()
				cert, _ := x509.ParseCertificate(srv.tlsConf.Certificates[0].Certificate[0])
				pool.AddCert(cert)
				o.TLSConfig = &tls.Config{RootCAs: pool, ServerName: "127.0.0.1"}
			}
			c, err := Dial(o)
			if err != nil {
				t.Fatal(err)
			}
			dry, err := Sync(c, local, "/cdn/chunithm", true, testLog{t})
			if err != nil || dry.Uploaded != 2 || dry.Skipped != 1 || srv.stors != 0 {
				t.Fatalf("dry run: %+v %v stors=%d", dry, err, srv.stors)
			}
			st, err := Sync(c, local, "/cdn/chunithm", false, testLog{t})
			if err != nil {
				t.Fatal(err)
			}
			if st.Uploaded != 2 || st.Skipped != 1 {
				t.Fatalf("stats %+v", st)
			}
			if got := string(srv.files["/cdn/chunithm/avatar/a.webp"]); got != "old" {
				t.Fatalf("existing file overwritten: %q", got)
			}
			if got := string(srv.files["/cdn/chunithm/jacket/c.webp"]); got != "ccc" {
				t.Fatalf("jacket/c.webp = %q", got)
			}
			again, err := Sync(c, local, "/cdn/chunithm", false, testLog{t})
			if err != nil || again.Uploaded != 0 || again.Skipped != 3 {
				t.Fatalf("second run: %+v %v", again, err)
			}
			c.Close()
		})
	}
}

func TestBadPassword(t *testing.T) {
	srv := newFakeFTP(t, false)
	_, err := Dial(Options{Host: "127.0.0.1", Port: srv.port(), User: "zone", Password: "wrong", Timeout: 5 * time.Second})
	if err == nil || !strings.Contains(err.Error(), "login failed") || strings.Contains(err.Error(), "wrong") {
		t.Fatalf("got %v", err)
	}
}

func TestRejectsCommandInjection(t *testing.T) {
	srv := newFakeFTP(t, false)
	c, err := Dial(Options{Host: "127.0.0.1", Port: srv.port(), User: "zone", Password: "secret", Timeout: 5 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if _, err := c.List("/dir\r\nDELE /victim"); err == nil {
		t.Fatal("expected CRLF injection in List to fail")
	}
	if err := c.MkdirAll("/dir\nQUIT"); err == nil {
		t.Fatal("expected LF injection in MkdirAll to fail")
	}
	if err := c.Store("/file\r\nQUIT", strings.NewReader("x")); err == nil {
		t.Fatal("expected CRLF injection in Store to fail")
	}
}

func TestParseListLine(t *testing.T) {
	for line, want := range map[string]string{
		"-rwxrwxrwx    2 2003     2003         2964 Sep 28  2025 000680285abb4648844e25efc63b6cf2.webp": "000680285abb4648844e25efc63b6cf2.webp",
		"drwxrwxrwx    2 2003     2003         4096 Apr 28  2025 client":                                "client",
		"-rw-r--r-- 1 u g 10 Jan 1 12:00 name with spaces.png":                                          "name with spaces.png",
		"lrwxrwxrwx 1 u g 4 Jan 1 12:00 link -> target":                                                 "link",
		"total 12": "",
	} {
		if got := parseListLine(line); got != want {
			t.Errorf("parseListLine(%q) = %q, want %q", line, got, want)
		}
	}
}
