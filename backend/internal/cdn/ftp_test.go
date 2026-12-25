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

	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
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
	abort   int // cut off this many uploads halfway
	noMLSD  bool
	conns   int // open now
	most    int // open at the same time
	limit   int // refuse more connections than this
	drop    int // close this many connections in the middle of an upload
}

func newFakeFTP(t *testing.T, withTLS bool) *fakeFTP {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeFTP{t: t, ln: ln, files: map[string][]byte{}, dirs: map[string]bool{"/": true}}
	if withTLS {
		f.tlsConf = selfSigned(t)
		// Makes Go send its session tickets after the handshake, as
		// OpenSSL does.
		f.tlsConf.ClientAuth = tls.RequestClientCert
		f.tlsConf.UnwrapSession = func([]byte, tls.ConnectionState) (*tls.SessionState, error) { return nil, nil }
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
	f.mu.Lock()
	full := f.limit > 0 && f.conns >= f.limit
	if !full {
		f.conns++
		f.most = max(f.most, f.conns)
	}
	f.mu.Unlock()
	if full {
		reply("421 Too many connections from this IP, please try again later")
		return
	}
	defer func() {
		f.mu.Lock()
		f.conns--
		f.mu.Unlock()
	}()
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
			tc := tls.Server(dc, f.tlsConf)
			_ = tc.Handshake() // also for an empty listing
			return tc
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
			names := map[string]int{}
			for p, b := range f.files {
				if path.Dir(p) == cwd {
					names[path.Base(p)] = len(b)
				}
			}
			f.mu.Unlock()
			reply("150 here")
			dc := accept()
			for n, size := range names {
				if verb == "MLSD" {
					fmt.Fprintf(dc, "type=file;size=%d; %s\r\n", size, n)
				} else {
					fmt.Fprintf(dc, "-rwxrwxrwx    2 2003     2003     %8d Sep 28  2025 %s\r\n", size, n)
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
			f.mu.Lock()
			ok, drop := f.dirs[path.Dir(arg)], f.drop > 0
			if drop {
				f.drop--
			}
			f.mu.Unlock()
			if drop {
				dataLn.Close()
				return
			}
			if !ok {
				dataLn.Close()
				reply("550 no dir")
				continue
			}
			reply("150 send")
			dc := accept()
			b, err := io.ReadAll(dc)
			if tc, ok := dc.(*tls.Conn); ok && err == nil {
				// The TCP connection must end cleanly too, not with a reset.
				_, err = io.Copy(io.Discard, tc.NetConn())
			}
			if cerr := dc.Close(); err == nil {
				err = cerr
			}
			f.mu.Lock()
			f.stors++
			if err == nil && f.abort > 0 {
				f.abort--
				b, err = b[:len(b)/2], io.ErrUnexpectedEOF
			}
			f.files[arg] = b
			f.mu.Unlock()
			if err != nil {
				reply("426\tConnection closed; transfer aborted.") // the tab is Bunny's
				continue
			}
			reply("226 stored")
		case "DELE":
			f.mu.Lock()
			_, ok := f.files[arg]
			if ok {
				delete(f.files, arg)
			}
			f.mu.Unlock()
			if !ok {
				reply("550 not found")
				continue
			}
			reply("250 deleted")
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

func dialFake(t *testing.T, srv *fakeFTP) *Client {
	o := Options{Host: "127.0.0.1", Port: srv.port(), User: "zone", Password: "secret", TLS: srv.tlsConf != nil, Timeout: 5 * time.Second}
	if o.TLS {
		pool := x509.NewCertPool()
		cert, _ := x509.ParseCertificate(srv.tlsConf.Certificates[0].Certificate[0])
		pool.AddCert(cert)
		o.TLSConfig = &tls.Config{RootCAs: pool, ServerName: "127.0.0.1"}
	}
	c, err := Dial(o)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	return c
}

// Closing an upload while the server's TLS session tickets are unread
// resets the connection, and the server aborts the transfer (426).
func TestUploadIsNotReset(t *testing.T) {
	srv := newFakeFTP(t, true)
	c := dialFake(t, srv)
	data := strings.Repeat("x", 20000)
	for i := range 300 {
		name := fmt.Sprintf("/%d.webp", i)
		if err := c.Store(name, strings.NewReader(data)); err != nil {
			t.Fatalf("file %d: %v", i, err)
		}
		if got := len(srv.files[name]); got != len(data) {
			t.Fatalf("file %d: %d bytes", i, got)
		}
	}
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
				"jacket/.d.webp.part": "half written",
			})
			c := dialFake(t, srv)
			dry, err := Sync(c, local, "/cdn/chunithm", SyncOptions{DryRun: true}, testLog{t}, nil)
			if err != nil || dry.Uploaded != 2 || dry.Skipped != 1 || srv.stors != 0 {
				t.Fatalf("dry run: %+v %v stors=%d", dry, err, srv.stors)
			}
			st, err := Sync(c, local, "/cdn/chunithm", SyncOptions{}, testLog{t}, nil)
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
			out, err := os.Create(filepath.Join(t.TempDir(), "bar"))
			if err != nil {
				t.Fatal(err)
			}
			defer out.Close()
			bar := progress.New(out)
			bar.Start("Uploading")
			again, err := Sync(c, local, "/cdn/chunithm", SyncOptions{}, testLog{t}, bar)
			bar.Stop()
			if err != nil || again.Uploaded != 0 || again.Skipped != 3 {
				t.Fatalf("second run: %+v %v", again, err)
			}
			if b, _ := os.ReadFile(out.Name()); !strings.Contains(string(b), "100%  3/3") {
				t.Errorf("nothing to upload is not 100%%: %q", b)
			}
		})
	}
}

func TestSyncAbortedUploads(t *testing.T) {
	srv := newFakeFTP(t, true)
	srv.noMLSD = true
	c := dialFake(t, srv)
	local := writeTree(t, map[string]string{"a.webp": "aaaa", "b.webp": "bbbb"})

	// One abort: the file is sent again in the same run.
	srv.abort = 1
	if st, err := Sync(c, local, "/", SyncOptions{}, testLog{t}, nil); err != nil || st.Uploaded != 2 || string(srv.files["/a.webp"]) != "aaaa" {
		t.Fatalf("%+v %v %q", st, err, srv.files["/a.webp"])
	}

	// It keeps failing: the reply is in the error, and the next run
	// replaces the half file instead of skipping it.
	delete(srv.files, "/b.webp")
	srv.abort = 3
	_, err := Sync(c, local, "/", SyncOptions{}, testLog{t}, nil)
	if err == nil || !strings.Contains(err.Error(), "426 Connection closed") || string(srv.files["/b.webp"]) != "bb" {
		t.Fatalf("%v %q", err, srv.files["/b.webp"])
	}
	if st, err := Sync(c, local, "/", SyncOptions{}, testLog{t}, nil); err != nil || st.Uploaded != 1 || st.Skipped != 1 || string(srv.files["/b.webp"]) != "bbbb" {
		t.Fatalf("%+v %v %q", st, err, srv.files["/b.webp"])
	}
}

func TestSyncSmallerAndForce(t *testing.T) {
	srv := newFakeFTP(t, true)
	srv.dirs["/cdn"], srv.dirs["/cdn/jacket"] = true, true
	srv.files["/cdn/jacket/a.webp"] = []byte("larger-lossless-old")
	srv.files["/cdn/jacket/b.webp"] = []byte("same")
	local := writeTree(t, map[string]string{
		"jacket/a.webp": "small", // re-encoded smaller than remote
		"jacket/b.webp": "diff",  // same byte length, different bytes
	})
	c := dialFake(t, srv)
	st, err := Sync(c, local, "/cdn", SyncOptions{}, testLog{t}, nil)
	if err != nil || st.Uploaded != 1 || st.Changed != 1 || st.Skipped != 1 {
		t.Fatalf("smaller re-encode: %+v %v", st, err)
	}
	if got := string(srv.files["/cdn/jacket/a.webp"]); got != "small" {
		t.Fatalf("a.webp = %q, want small", got)
	}
	if got := string(srv.files["/cdn/jacket/b.webp"]); got != "same" {
		t.Fatalf("b.webp overwritten without force: %q", got)
	}

	// Force re-uploads even same-size files.
	st, err = Sync(c, local, "/cdn", SyncOptions{Force: true}, testLog{t}, nil)
	if err != nil || st.Uploaded != 2 || st.Skipped != 0 {
		t.Fatalf("force: %+v %v", st, err)
	}
	if got := string(srv.files["/cdn/jacket/b.webp"]); got != "diff" {
		t.Fatalf("b.webp after force = %q, want diff", got)
	}
}

func TestFTPDelete(t *testing.T) {
	srv := newFakeFTP(t, false)
	srv.files["/a.webp"] = []byte("hello")
	c := dialFake(t, srv)
	if err := c.Delete("/a.webp"); err != nil {
		t.Fatalf("Delete existing: %v", err)
	}
	if _, ok := srv.files["/a.webp"]; ok {
		t.Fatal("file still present after Delete")
	}
	if err := c.Delete("/missing.webp"); err != nil {
		t.Fatalf("Delete missing should succeed: %v", err)
	}
	if err := c.Delete("/bad\r\nQUIT"); err == nil {
		t.Fatal("expected CRLF injection in Delete to fail")
	}
}

// Files go over several connections, and over fewer if the server refuses
// some or closes them.
func TestSyncConnections(t *testing.T) {
	for _, tc := range []struct{ files, limit, drop int }{{300, 0, 0}, {300, 3, 0}, {300, 1, 0}, {300, 0, 1}, {1, 1, 1}} {
		t.Run(fmt.Sprintf("files=%d limit=%d drop=%d", tc.files, tc.limit, tc.drop), func(t *testing.T) {
			srv := newFakeFTP(t, true)
			srv.mu.Lock()
			srv.limit, srv.drop = tc.limit, tc.drop
			srv.mu.Unlock()
			files := map[string]string{}
			for i := range tc.files {
				files[fmt.Sprintf("d%d/%d.webp", i%3, i)] = strings.Repeat("x", i*50+1)
			}
			c := dialFake(t, srv)
			st, err := Sync(c, writeTree(t, files), "/cdn", SyncOptions{}, testLog{t}, nil)
			if err != nil || st.Uploaded != len(files) {
				t.Fatalf("%+v %v", st, err)
			}
			srv.mu.Lock()
			defer srv.mu.Unlock()
			for name, data := range files {
				if string(srv.files["/cdn/"+name]) != data {
					t.Errorf("%s: %d bytes, want %d", name, len(srv.files["/cdn/"+name]), len(data))
				}
			}
			if srv.stors != len(files) {
				t.Errorf("%d uploads for %d files", srv.stors, len(files))
			}
			if srv.most > maxConns || tc.limit != 1 && srv.most < 2 {
				t.Errorf("%d connections at once", srv.most)
			}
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
		if got, _ := parseListLine(line); got != want {
			t.Errorf("parseListLine(%q) = %q, want %q", line, got, want)
		}
	}
}
