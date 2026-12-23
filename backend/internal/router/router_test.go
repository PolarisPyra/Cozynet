package router

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
)

// TestBodyLimit checks that every route gets the request size limit: an
// oversized body is answered with 413 without calling the handler.
func TestBodyLimit(t *testing.T) {
	called := 0
	rr := New(nil)
	rr.Add(R("/SDHD/{version}/{endpoint}", func(w http.ResponseWriter, r *http.Request) {
		called++
		b, err := httpx.Body(r)
		if err != nil {
			httpx.Text(w, 500, "body error")
			return
		}
		httpx.Text(w, 200, strconv.Itoa(len(b)))
	}, "POST"))

	srv := httptest.NewServer(rr)
	defer srv.Close()

	big := strings.Repeat("x", int(httpx.MaxBody)+1)
	resp, err := http.Post(srv.URL+"/SDHD/200/GetUserDataApi", "application/octet-stream", strings.NewReader(big))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusRequestEntityTooLarge || called != 0 {
		t.Fatalf("oversized: status %d, handler called %d times; want 413 and 0", resp.StatusCode, called)
	}

	// Chunked (no Content-Length): the handler runs but cannot read past
	// the limit.
	resp, err = http.Post(srv.URL+"/SDHD/200/GetUserDataApi", "application/octet-stream", io.MultiReader(strings.NewReader(big)))
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if string(body) != "body error" {
		t.Fatalf("chunked oversized: %d %q, want body error", resp.StatusCode, body)
	}

	resp, err = http.Post(srv.URL+"/SDHD/200/GetUserDataApi", "application/octet-stream", strings.NewReader("abc"))
	if err != nil {
		t.Fatal(err)
	}
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || string(body) != "3" {
		t.Fatalf("small: %d %q", resp.StatusCode, body)
	}
}

func TestNoOpenRedirectOnDoubleSlash(t *testing.T) {
	rr := New(nil)
	rr.Add(R("/foo/", func(w http.ResponseWriter, r *http.Request) {
		httpx.Text(w, 200, "ok")
	}))
	r := httptest.NewRequest("GET", "http://example.com//evil.com/foo", nil)
	w := httptest.NewRecorder()
	rr.ServeHTTP(w, r)
	if w.Code != http.StatusNotFound {
		t.Fatalf("double-slash path: status %d location %q, want 404", w.Code, w.Header().Get("Location"))
	}
}
