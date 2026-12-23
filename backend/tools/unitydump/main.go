// unitydump prints what the Go Unity reader sees in a file or folder, as
// JSON lines, for comparison with tools/unitydump/dump.py (UnityPy).
//
//	go run ./tools/unitydump objects <file-or-dir>   type trees of textures, sprites and atlases
//	go run ./tools/unitydump images <file-or-dir>    decoded textures and sprites (sha1 of RGBA)
//	go run ./tools/unitydump rawdecode <cases.jsonl> raw texture data decoded per format
package main

import (
	"bufio"
	"crypto/sha1"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image"
	"math"
	"os"

	"github.com/PolarisPyra/Cozynet/backend/internal/unity"
)

func norm(v any) any {
	switch v := v.(type) {
	case []byte:
		h := sha1.Sum(v)
		return fmt.Sprintf("b:%d:%s", len(v), hex.EncodeToString(h[:]))
	case float64:
		var b [8]byte
		binary.LittleEndian.PutUint64(b[:], math.Float64bits(v))
		return "f:" + hex.EncodeToString(b[:])
	case map[string]any:
		out := map[string]any{}
		for k, x := range v {
			out[k] = norm(x)
		}
		return out
	case []any:
		if b, ok := smallInts(v); ok {
			return norm(b)
		}
		out := make([]any, len(v))
		for i, x := range v {
			out[i] = norm(x)
		}
		return out
	case [2]any:
		return []any{norm(v[0]), norm(v[1])}
	}
	return v
}

// smallInts turns a list of integers that all fit in a byte into bytes, so
// UInt8 arrays compare equal whichever side kept them as a list.
func smallInts(v []any) ([]byte, bool) {
	b := make([]byte, len(v))
	for i, x := range v {
		switch n := x.(type) {
		case int64:
			if n < 0 || n > 255 {
				return nil, false
			}
			b[i] = byte(n)
		case uint64:
			if n > 255 {
				return nil, false
			}
			b[i] = byte(n)
		default:
			return nil, false
		}
	}
	return b, true
}

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "usage: unitydump objects <file-or-dir>")
		os.Exit(2)
	}
	path := os.Args[2]
	enc := json.NewEncoder(os.Stdout)
	if os.Args[1] == "rawdecode" {
		rawDecode(path, enc)
		return
	}
	st, err := os.Stat(path)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	var env *unity.Env
	if st.IsDir() {
		env, err = unity.LoadFolder(path, func(p string, err error) { fmt.Fprintf(os.Stderr, "load %s: %v\n", p, err) })
	} else {
		env, err = unity.LoadFile(path)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	switch os.Args[1] {
	case "objects":
		for _, o := range env.Objects() {
			info := o.Info()
			rec := map[string]any{"file": info.File, "path_id": info.PathID, "class_id": info.ClassID}
			if info.ClassID == unity.ClassTexture2D || info.ClassID == unity.ClassSprite || info.ClassID == unity.ClassSpriteAtlas {
				v, err := o.Read()
				if err != nil {
					rec["error"] = err.Error()
				} else {
					rec["value"] = norm(v)
				}
			}
			enc.Encode(rec)
		}
	case "images":
		for _, o := range env.Objects() {
			info := o.Info()
			if info.ClassID != unity.ClassTexture2D && info.ClassID != unity.ClassSprite {
				continue
			}
			rec := map[string]any{"file": info.File, "path_id": info.PathID, "class_id": info.ClassID}
			mode, img, err := unity.DecodeForTest(o)
			imageRecord(rec, mode, img, err)
			enc.Encode(rec)
		}
	default:
		fmt.Fprintln(os.Stderr, "unknown mode", os.Args[1])
		os.Exit(2)
	}
}

func imageRecord(rec map[string]any, mode string, img *image.NRGBA, err error) {
	if err != nil {
		rec["error"] = true
		rec["message"] = err.Error()
		return
	}
	h := sha1.Sum(img.Pix)
	rec["mode"] = mode
	rec["size"] = []int{img.Rect.Dx(), img.Rect.Dy()}
	rec["sha1"] = hex.EncodeToString(h[:])
}

// rawDecode decodes each case of a JSON lines file
// ({"format", "width", "height", "data": hex}).
func rawDecode(path string, enc *json.Encoder) {
	f, err := os.Open(path)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(nil, 1<<26)
	for i := 0; sc.Scan(); i++ {
		var c struct {
			Format, Width, Height int
			Data                  string
		}
		if err := json.Unmarshal(sc.Bytes(), &c); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		data, err := hex.DecodeString(c.Data)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		rec := map[string]any{"i": i}
		mode, img, err := unity.ParseImageDataForTest(data, c.Width, c.Height, c.Format)
		imageRecord(rec, mode, img, err)
		enc.Encode(rec)
	}
}
