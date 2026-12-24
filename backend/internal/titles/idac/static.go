package idac

import (
	"bytes"
	"compress/gzip"
	"embed"
	"errors"
	"io"
	"io/fs"
	"path"
	"regexp"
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

// release is time release data the client can download: number tells it whether
// it already has it.
type release struct {
	ver    int
	number int64
	data   *jsonx.Obj
}

// newer reports whether r replaces o: a later game version, else a higher number.
func (r release) newer(o release) bool {
	if r.ver != o.ver {
		return r.ver > o.ver
	}
	return r.number > o.number
}

// reReleased matches the name of released data, 20261224_timeRelease_v0341.json.
// The date is its number: it grows with every release, and is above the numbers
// of the files in the game (561 in 3.41).
var reReleased = regexp.MustCompile(`(?i)^(\d{8})_timeRelease_v(\d{4})\.json$`)

func releasedName(name string) (ver int, number int64, ok bool) {
	m := reReleased.FindStringSubmatch(name)
	if m == nil {
		return 0, 0, false
	}
	number, _ = strconv.ParseInt(m[1], 10, 64)
	ver, _ = strconv.Atoi(m[2])
	return ver, number, true
}

// releases are the 3.x files Diana ships with.
var releases = sync.OnceValues(func() ([]release, error) {
	files, err := fs.Glob(dataFS, "data/*_timeRelease_v*.json.gz")
	if err != nil {
		return nil, err
	}
	var out []release
	for _, f := range files {
		ver, number, ok := releasedName(strings.TrimSuffix(path.Base(f), ".gz"))
		if !ok {
			return nil, errors.New("unexpected file " + f)
		}
		b, err := gunzip(f)
		if err != nil {
			return nil, err
		}
		o, err := parseReleased(b)
		if err != nil {
			return nil, err
		}
		out = append(out, release{ver, number, o})
	}
	return out, nil
})

// parseReleased reads the JSON of released data.
func parseReleased(raw []byte) (*jsonx.Obj, error) {
	o, err := jsonx.DecodeObj(bytes.TrimPrefix(raw, []byte("\ufeff")))
	if err != nil {
		return nil, err
	}
	for _, k := range []string{"car_list", "course_list", "chapter_list"} {
		if len(o.Objs(k)) == 0 {
			return nil, errors.New("not time release data: no " + k)
		}
	}
	return o, nil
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
