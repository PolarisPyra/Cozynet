package idac

import (
	"bytes"
	"compress/gzip"
	"embed"
	"errors"
	"io"
	"io/fs"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// The files of titles/idac/data; the large ones are gzipped.
//
//go:embed data
var dataFS embed.FS

func gunzip(name string) ([]byte, error) {
	raw, err := dataFS.ReadFile(name)
	if err != nil {
		return nil, err
	}
	zr, err := gzip.NewReader(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	return io.ReadAll(zr)
}

var avatarGacha = sync.OnceValues(func() (*jsonx.Obj, error) {
	b, err := gunzip("data/avatarGacha.json.gz")
	if err != nil {
		return nil, err
	}
	return jsonx.DecodeObj(b)
})

// timeRelease returns the Season 2 time release file for a device version
// (150 = 1.50), or for the next lowest version that has one.
func timeRelease(ver int) (*jsonx.Obj, error) {
	files, err := fs.Glob(dataFS, "data/timeRelease_v*.json.gz")
	if err != nil {
		return nil, err
	}
	best, name := -1, ""
	for _, f := range files {
		s := strings.TrimSuffix(strings.TrimPrefix(path.Base(f), "timeRelease_v"), ".json.gz")
		if n, err := strconv.Atoi(s); err == nil && n <= ver && n > best {
			best, name = n, f
		}
	}
	if name == "" {
		return nil, errors.New("no time release data for this version")
	}
	b, err := gunzip(name)
	if err != nil {
		return nil, err
	}
	return jsonx.DecodeObj(b)
}

// eventFile loads data/<kind>/<name>.json with its dates as timestamps.
func eventFile(kind, name string) (*jsonx.Obj, error) {
	b, err := dataFS.ReadFile("data/" + kind + "/" + path.Base(name) + ".json")
	if err != nil {
		return nil, err
	}
	o, err := jsonx.DecodeObj(b)
	if err != nil {
		return nil, err
	}
	for _, k := range []string{"start_dt", "end_dt"} {
		if s, ok := o.Get(k).(string); ok {
			t, err := time.ParseInLocation(time.DateOnly, s, time.Local)
			if err != nil {
				return nil, err
			}
			o.Set(k, t.Unix())
		}
	}
	return o, nil
}

func date(y int, m time.Month, d int) int64 {
	return time.Date(y, m, d, 0, 0, 0, 0, time.Local).Unix()
}
