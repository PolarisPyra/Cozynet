package cdn

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeBunny struct {
	srv      *httptest.Server
	password string
	mu       sync.Mutex
	files    map[string][]byte
	puts     int
	failNext int // return HTTP 500 on this many PUTs
}

func newFakeBunny(t *testing.T, password string) *fakeBunny {
	t.Helper()
	fb := &fakeBunny{password: password, files: map[string][]byte{}}
	srv := httptest.NewUnstartedServer(http.HandlerFunc(fb.handle))
	srv.EnableHTTP2 = true
	srv.StartTLS()
	t.Cleanup(srv.Close)
	fb.srv = srv
	return fb
}

func (fb *fakeBunny) client(t *testing.T, zone, password string) *BunnyClient {
	t.Helper()
	c, err := NewBunny(Options{
		BaseURL:   fb.srv.URL,
		User:      zone,
		Password:  password,
		TLSConfig: fb.srv.Client().Transport.(*http.Transport).TLSClientConfig,
		Timeout:   5 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	return c
}

func (fb *fakeBunny) handle(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("AccessKey") != fb.password {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	clean := path.Clean(r.URL.Path)
	switch r.Method {
	case http.MethodGet:
		if !strings.HasSuffix(r.URL.Path, "/") {
			http.Error(w, "directory listing must end with /", http.StatusBadRequest)
			return
		}
		fb.mu.Lock()
		defer fb.mu.Unlock()
		prefix := clean + "/"
		if clean == "/" {
			prefix = "/"
		}
		var out []bunnyObject
		seenDirs := map[string]bool{}
		for p, data := range fb.files {
			if !strings.HasPrefix(p, prefix) {
				continue
			}
			rest := strings.TrimPrefix(p, prefix)
			if i := strings.IndexByte(rest, '/'); i >= 0 {
				d := rest[:i]
				if !seenDirs[d] {
					seenDirs[d] = true
					out = append(out, bunnyObject{ObjectName: d, IsDirectory: true})
				}
				continue
			}
			sum := sha256.Sum256(data)
			out = append(out, bunnyObject{
				ObjectName: rest,
				Length:     int64(len(data)),
				Checksum:   strings.ToUpper(hex.EncodeToString(sum[:])),
			})
		}
		if len(out) == 0 {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(out)

	case http.MethodPut:
		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		if want := strings.ToUpper(r.Header.Get("Checksum")); want != "" {
			sum := sha256.Sum256(body)
			got := strings.ToUpper(hex.EncodeToString(sum[:]))
			if got != want {
				http.Error(w, "checksum mismatch", http.StatusBadRequest)
				return
			}
		}
		fb.mu.Lock()
		if fb.failNext > 0 {
			fb.failNext--
			fb.mu.Unlock()
			http.Error(w, "transient error", http.StatusInternalServerError)
			return
		}
		fb.files[clean] = body
		fb.puts++
		fb.mu.Unlock()
		w.WriteHeader(http.StatusCreated)

	case http.MethodDelete:
		fb.mu.Lock()
		_, ok := fb.files[clean]
		if ok {
			delete(fb.files, clean)
		}
		fb.mu.Unlock()
		if !ok {
			http.NotFound(w, r)
			return
		}
		w.WriteHeader(http.StatusOK)

	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func TestResolveProtocol(t *testing.T) {
	cases := []struct {
		opts    Options
		want    string
		wantErr bool
	}{
		{Options{Host: "ny.storage.bunnycdn.com"}, "bunny", false},
		{Options{Host: "storage.bunnycdn.com"}, "bunny", false},
		{Options{Host: "STORAGE.BUNNYCDN.COM."}, "bunny", false},
		{Options{Host: "ftp.example.com"}, "ftp", false},
		{Options{Host: "ny.storage.bunnycdn.com", Protocol: "ftp"}, "ftp", false},
		{Options{Host: "custom.example.com", Protocol: "bunny"}, "bunny", false},
		{Options{Host: "ftp.example.com", Protocol: "sftp"}, "", true},
	}
	for _, tc := range cases {
		got, err := ResolveProtocol(tc.opts)
		if (err != nil) != tc.wantErr || got != tc.want {
			t.Errorf("ResolveProtocol(%+v) = (%q, %v), want (%q, err=%v)", tc.opts, got, err, tc.want, tc.wantErr)
		}
	}
}

func TestBunnySyncAndVerify(t *testing.T) {
	fb := newFakeBunny(t, "topsecret")
	fb.files["/myzone/client/chuni/jacket/keep.webp"] = []byte("identical")
	fb.files["/myzone/client/chuni/jacket/samesize.webp"] = []byte("old!")
	fb.files["/myzone/client/chuni/jacket/smaller.webp"] = []byte("much-larger-old-data")

	local := writeTree(t, map[string]string{
		"jacket/keep.webp":     "identical",
		"jacket/samesize.webp": "new!", // same size (4 bytes), different SHA-256
		"jacket/smaller.webp":  "tiny", // smaller than remote
		"jacket/added.webp":    "brand-new",
		"avatar/a.webp":        "ava",
	})

	c := fb.client(t, "myzone", "topsecret")

	// Dry run uploads nothing.
	dry, err := Sync(c, local, "/myzone/client/chuni", SyncOptions{DryRun: true}, testLog{t}, nil)
	if err != nil || dry.Uploaded != 4 || dry.Changed != 2 || dry.Skipped != 1 || fb.puts != 0 {
		t.Fatalf("dry run: %+v err=%v puts=%d", dry, err, fb.puts)
	}

	// Simulate one transient 500 error during PUT to verify retry works.
	fb.failNext = 1
	st, err := Sync(c, local, "/myzone/client/chuni", SyncOptions{}, testLog{t}, nil)
	if err != nil {
		t.Fatalf("sync: %v", err)
	}
	if st.Uploaded != 4 || st.Changed != 2 || st.Skipped != 1 {
		t.Fatalf("sync stats: %+v", st)
	}
	if string(fb.files["/myzone/client/chuni/jacket/samesize.webp"]) != "new!" {
		t.Fatalf("same-size changed file not updated: %q", fb.files["/myzone/client/chuni/jacket/samesize.webp"])
	}
	if string(fb.files["/myzone/client/chuni/jacket/smaller.webp"]) != "tiny" {
		t.Fatalf("smaller file not updated: %q", fb.files["/myzone/client/chuni/jacket/smaller.webp"])
	}

	// Second run skips everything.
	again, err := Sync(c, local, "/myzone/client/chuni", SyncOptions{}, testLog{t}, nil)
	if err != nil || again.Uploaded != 0 || again.Skipped != 5 {
		t.Fatalf("second sync: %+v %v", again, err)
	}

	// Force re-uploads everything.
	forced, err := Sync(c, local, "/myzone/client/chuni", SyncOptions{Force: true}, testLog{t}, nil)
	if err != nil || forced.Uploaded != 5 || forced.Skipped != 0 {
		t.Fatalf("forced sync: %+v %v", forced, err)
	}

	// Path without leading zone prefix also resolves under /myzone.
	entries, err := c.ListEntries("/client/chuni/avatar")
	if err != nil || len(entries) != 1 || entries["a.webp"].Size != 3 {
		t.Fatalf("ListEntries without zone prefix: %+v %v", entries, err)
	}

	// Delete removes existing file and is idempotent on missing file.
	if err := c.Delete("/myzone/client/chuni/avatar/a.webp"); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if _, ok := fb.files["/myzone/client/chuni/avatar/a.webp"]; ok {
		t.Fatal("file still present after Delete")
	}
	if err := c.Delete("/myzone/client/chuni/avatar/does-not-exist.webp"); err != nil {
		t.Fatalf("Delete missing: %v", err)
	}
}

func TestBunnyBadAuthDoesNotLeakPassword(t *testing.T) {
	fb := newFakeBunny(t, "right-key")
	c := fb.client(t, "myzone", "wrong-key")
	_, err := c.ListEntries("/myzone/client")
	if err == nil || !strings.Contains(err.Error(), "401") || strings.Contains(err.Error(), "wrong-key") {
		t.Fatalf("got %v", err)
	}
}

func TestBunnyConcurrentUploads(t *testing.T) {
	fb := newFakeBunny(t, "secret")
	files := map[string]string{}
	for i := range 60 {
		files[fmt.Sprintf("dir%d/%03d.webp", i%3, i)] = strings.Repeat("a", i*17+5)
	}
	c := fb.client(t, "myzone", "secret")
	st, err := Sync(c, writeTree(t, files), "/myzone/client", SyncOptions{}, testLog{t}, nil)
	if err != nil || st.Uploaded != len(files) {
		t.Fatalf("concurrent sync: %+v %v", st, err)
	}
	for name, want := range files {
		if got := string(fb.files["/myzone/client/"+name]); got != want {
			t.Errorf("%s: got %d bytes, want %d", name, len(got), len(want))
		}
	}
}
