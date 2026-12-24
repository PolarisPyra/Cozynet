package cdn

import (
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"

	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
)

// Logger is the part of logging.Logger Sync uses.
type Logger interface {
	Infof(format string, args ...any)
	Warnf(format string, args ...any)
}

// Stats counts what Sync did.
type Stats struct {
	Uploaded, Skipped, Dirs int
	Bytes                   int64
}

// Sync uploads every file under localDir to remoteDir (same relative
// paths), skipping files whose name already exists in the remote folder.
// A remote file that is smaller than the local one was cut off by an
// interrupted upload and is uploaded again.
// Each remote folder is listed once. With dryRun nothing is created or
// uploaded; the stats say what would have been.
func Sync(c *Client, localDir, remoteDir string, dryRun bool, log Logger, bar *progress.Bar) (Stats, error) {
	var st Stats
	byDir := map[string][]string{} // relative dir -> file names
	err := filepath.WalkDir(localDir, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		// An image that is being written starts with a dot.
		if d.IsDir() || strings.HasPrefix(d.Name(), ".") {
			return nil
		}
		rel, err := filepath.Rel(localDir, p)
		if err != nil {
			return err
		}
		dir := filepath.ToSlash(filepath.Dir(rel))
		byDir[dir] = append(byDir[dir], filepath.Base(rel))
		return nil
	})
	if err != nil {
		return st, err
	}

	type folder struct {
		local, remote string
		todo          []string
		create        bool
	}
	var folders []folder
	total, all := 0, 0
	for _, files := range byDir {
		all += len(files)
	}
	bar.SetTotal(all)
	for _, rel := range slices.Sorted(maps.Keys(byDir)) {
		f := folder{local: filepath.Join(localDir, filepath.FromSlash(rel)), remote: path.Join(remoteDir, rel)}
		existing, err := c.List(f.remote)
		if err != nil {
			return st, fmt.Errorf("listing %s: %w", f.remote, err)
		}
		f.create = len(existing) == 0
		files := byDir[rel]
		slices.Sort(files)
		cut := 0
		for _, name := range files {
			size, there := existing[name]
			if there && size >= 0 {
				info, err := os.Stat(filepath.Join(f.local, name))
				if err != nil {
					return st, err
				}
				if size < info.Size() {
					there = false
					cut++
				}
			}
			if there {
				st.Skipped++
			} else {
				f.todo = append(f.todo, name)
			}
		}
		st.Dirs++
		log.Infof("CDN %s: %d new, %d already there", f.remote, len(f.todo)-cut, len(files)-len(f.todo))
		if cut > 0 {
			log.Infof("CDN %s: %d incomplete, uploading again", f.remote, cut)
		}
		total += len(f.todo)
		bar.Skip(len(files) - len(f.todo))
		if len(f.todo) > 0 {
			folders = append(folders, f)
		}
	}
	if dryRun {
		st.Uploaded = total
		return st, nil
	}

	for _, f := range folders {
		if f.create {
			if err := c.MkdirAll(f.remote); err != nil {
				return st, err
			}
		}
	}
	bar.Skip(0) // the time left is about the uploads
	u := uploader{log: log, bar: bar}
	for _, f := range folders {
		for _, name := range f.todo {
			u.files = append(u.files, upload{filepath.Join(f.local, name), path.Join(f.remote, name)})
		}
	}
	err = u.run(c)
	st.Uploaded, st.Bytes = u.done, u.bytes
	return st, err
}

// maxConns is how many files are uploaded at the same time: almost all of a
// small file's time is waiting for replies. Bunny allows 25 FTP connections
// from one address.
const maxConns = 16

type upload struct{ local, remote string }

// uploader sends files over several connections.
type uploader struct {
	log Logger
	bar *progress.Bar

	mu    sync.Mutex
	files []upload // still to do
	done  int
	bytes int64
	err   error // stops all connections
}

// run uploads the files over c and up to maxConns-1 further connections. The
// upload goes on with those the server accepts.
func (u *uploader) run(c *Client) error {
	var wg sync.WaitGroup
	opts := c.opts
	for range min(maxConns, len(u.files)) - 1 {
		wg.Go(func() {
			extra, err := Dial(opts)
			if err != nil {
				u.log.Infof("CDN: going on with fewer connections: %v", err)
				return
			}
			defer extra.Close()
			for {
				f, ok := u.next()
				if !ok {
					return
				}
				if err := u.send(extra, f); lostConn(err) {
					// c does it.
					u.log.Infof("CDN: going on with fewer connections: %v", err)
					u.mu.Lock()
					u.files = append(u.files, f)
					u.mu.Unlock()
					return
				} else if err != nil {
					u.fail(f, err)
				}
			}
		})
	}
	work := func() {
		for {
			f, ok := u.next()
			if !ok {
				return
			}
			err := u.send(c, f)
			if lostConn(err) {
				if fresh, derr := Dial(opts); derr == nil {
					u.log.Infof("CDN: connected again after: %v", err)
					c.conn.Close()
					*c = *fresh
					err = u.send(c, f)
				}
			}
			if err != nil {
				u.fail(f, err)
			}
		}
	}
	work()
	wg.Wait()
	work() // what a lost connection has left
	return u.err
}

func (u *uploader) next() (upload, bool) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.err != nil || len(u.files) == 0 {
		return upload{}, false
	}
	f := u.files[0]
	u.files = u.files[1:]
	return f, true
}

func (u *uploader) fail(f upload, err error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.err == nil {
		u.err = fmt.Errorf("uploading %s: %w", f.local, err)
	}
}

func (u *uploader) send(c *Client, f upload) error {
	n, err := storeFile(c, f.local, f.remote, u.log)
	if err != nil {
		return err
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	u.done++
	u.bytes += n
	u.bar.Add(1)
	return nil
}

// lostConn reports whether err ended the connection: it broke, or the server
// closes it (421).
func lostConn(err error) bool {
	if err == nil || errors.Is(err, fs.ErrNotExist) || errors.Is(err, fs.ErrPermission) {
		return false
	}
	var re *ReplyError
	return !errors.As(err, &re) || re.Code == 421
}

// storeFile uploads one file. FTP's 4xx replies mean "try again", so it does,
// up to three times in all; after 421 the connection is closed.
func storeFile(c *Client, local, remote string, log Logger) (int64, error) {
	for try := 1; ; try++ {
		fh, err := os.Open(local)
		if err != nil {
			return 0, err
		}
		info, err := fh.Stat()
		if err == nil {
			err = c.Store(remote, fh)
		}
		fh.Close()
		if err == nil {
			return info.Size(), nil
		}
		var re *ReplyError
		if try == 3 || !errors.As(err, &re) || re.Code/100 != 4 || re.Code == 421 {
			return 0, err
		}
		log.Warnf("CDN: %v, trying again", err)
	}
}
