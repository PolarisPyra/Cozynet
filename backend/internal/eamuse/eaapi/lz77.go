package eaapi

import (
	"errors"

	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
)

const (
	lzWindowSize = 0x1000
	lzWindowMask = lzWindowSize - 1
	lzThreshold  = 3
)

var errLZ = errors.New("eaapi: truncated lz77 data")

// Decompress undoes e-amusement lz77 (x-compress: lz77), capping output at
// httpx.MaxInflated bytes.
func Decompress(data []byte) ([]byte, error) {
	maxOut := httpx.MaxInflated
	initCap := len(data) * 2
	if int64(initCap) > maxOut {
		initCap = int(maxOut)
	}
	out := make([]byte, 0, initCap)
	var window [lzWindowSize]byte
	cursor := 0
	i := 0
	for i < len(data) {
		flag := data[i]
		i++
		for bit := 0; bit < 8; bit++ {
			if flag>>bit&1 == 1 {
				if i >= len(data) {
					return nil, errLZ
				}
				if int64(len(out)) >= maxOut {
					return nil, httpx.ErrTooLarge
				}
				b := data[i]
				out = append(out, b)
				window[cursor] = b
				cursor = (cursor + 1) & lzWindowMask
				i++
				continue
			}
			if i+1 >= len(data) {
				return nil, errLZ
			}
			w := int(data[i])<<8 | int(data[i+1])
			if w == 0 {
				return out, nil
			}
			i += 2
			pos := (cursor - w>>4) & lzWindowMask
			n := (w & 0x0F) + lzThreshold
			if int64(len(out)+n) > maxOut {
				return nil, httpx.ErrTooLarge
			}
			for ; n > 0; n-- {
				b := window[pos&lzWindowMask]
				out = append(out, b)
				window[cursor] = b
				cursor = (cursor + 1) & lzWindowMask
				pos++
			}
		}
	}
	return out, nil
}
