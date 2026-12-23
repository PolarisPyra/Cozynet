package title

import (
	"context"
	"os"
	"path/filepath"
	"regexp"

	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// ReaderArgs are read.py's command line arguments.
type ReaderArgs struct {
	Version int
	BinDir  string // "" = not given
	OptDir  string // "" = not given
	Extra   string
}

// ReaderFunc is a title's BaseReader.read.
type ReaderFunc func(ctx context.Context, env *Env, log *logging.Logger, args ReaderArgs) error

type readerEntry struct {
	codes []string
	fn    ReaderFunc
}

var readers []readerEntry

// RegisterReader registers a static data importer for some game codes.
func RegisterReader(gameCodes []string, fn ReaderFunc) {
	readers = append(readers, readerEntry{gameCodes, fn})
}

// ReadersFor returns the importers for a game code (read.py ran every
// title module whose game_codes contained --game).
func ReadersFor(gameCode string) []ReaderFunc {
	var out []ReaderFunc
	for _, r := range readers {
		for _, c := range r.codes {
			if c == gameCode {
				out = append(out, r.fn)
				break
			}
		}
	}
	return out
}

var dataDirRe = regexp.MustCompile(`^[A-Z0-9]{4}$`)

// GetDataDirectories is BaseReader.get_data_directories: every directory
// below dir (recursively, like os.walk) whose name is four of [A-Z0-9].
func GetDataDirectories(dir string) []string {
	var out []string
	_ = filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() && path != dir && dataDirRe.MatchString(d.Name()) {
			out = append(out, path)
		}
		return nil
	})
	return out
}
