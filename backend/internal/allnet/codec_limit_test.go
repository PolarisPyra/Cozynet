package allnet

import (
	"bytes"
	"compress/flate"
	"encoding/base64"
	"errors"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
)

// TestDecompressLimit checks that the DFI and billing decoders stop at
// httpx.MaxInflated instead of inflating a small request without bound.
func TestDecompressLimit(t *testing.T) {
	zeros := make([]byte, int(httpx.MaxInflated)+1)

	dfi := ToDfi(string(zeros))
	if len(dfi) > 200<<10 {
		t.Fatalf("DFI bomb is %d bytes", len(dfi))
	}
	if _, err := FromDfi(dfi); !errors.Is(err, httpx.ErrTooLarge) {
		t.Fatalf("FromDfi bomb: err %v, want ErrTooLarge", err)
	}

	var buf bytes.Buffer
	fw, _ := flate.NewWriter(&buf, 9)
	fw.Write(zeros)
	fw.Close()
	if _, err := inflateRaw(buf.Bytes()); !errors.Is(err, httpx.ErrTooLarge) {
		t.Fatalf("inflateRaw bomb: err %v, want ErrTooLarge", err)
	}

	// Normal sizes still decode.
	if s, err := FromDfi(ToDfi("game_id=SDHD&ver=2.30")); err != nil || s != "game_id=SDHD&ver=2.30" {
		t.Fatalf("FromDfi small: %q %v", s, err)
	}
	_ = base64.StdEncoding
}
