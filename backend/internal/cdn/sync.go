package cdn

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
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

// SyncOptions controls what Sync uploads.
type SyncOptions struct {
	DryRun bool
	Force  bool // re-upload every local file even when it already matches remotely
}

// Stats counts what Sync did.
type Stats struct {
	Uploaded, Changed, Skipped, Dirs int
	Bytes                            int64
}

// Sync uploads every file under localDir to remoteDir (same relative paths).
// Files that already exist remotely are skipped only when their size (and, on
// transports that report it like Bunny HTTP, their SHA-256) matches the local
// file. When opts.Force is set, every local file is uploaded.
// Each remote folder is listed once. With opts.DryRun nothing is created or
// uploaded; the stats say what would have been.
func Sync(s Storage, localDir, remoteDir string, opts SyncOptions, log Logger, bar *progress.Bar) (Stats, error) {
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
		existing, err := s.ListEntries(f.remote)
		if err != nil {
			return st, fmt.Errorf("listing %s: %w", f.remote, err)
		}
		f.create = len(existing) == 0
		files := byDir[rel]
		slices.Sort(files)
		changed := 0
		for _, name := range files {
			entry, there := existing[name]
			if entry.IsDir {
				there = false
			}
			switch {
			case opts.Force:
				if there {
					changed++
				}
				f.todo = append(f.todo, name)
			case !there:
				f.todo = append(f.todo, name)
			default:
				same, err := sameFile(filepath.Join(f.local, name), entry)
				if err != nil {
					return st, err
				}
				if same {
					st.Skipped++
				} else {
					changed++
					f.todo = append(f.todo, name)
				}
			}
		}
		st.Dirs++
		st.Changed += changed
		newCount := len(f.todo) - changed
		if changed > 0 {
			log.Infof("CDN %s: %d new, %d changed, %d already there", f.remote, newCount, changed, len(files)-len(f.todo))
		} else {
			log.Infof("CDN %s: %d new, %d already there", f.remote, newCount, len(files)-len(f.todo))
		}
		total += len(f.todo)
		bar.Skip(len(files) - len(f.todo))
		if len(f.todo) > 0 {
			folders = append(folders, f)
		}
	}
	if opts.DryRun {
		st.Uploaded = total
		return st, nil
	}

	for _, f := range folders {
		if f.create {
			if err := s.MkdirAll(f.remote); err != nil {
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
	if fc, ok := s.(*Client); ok {
		err = u.runFTP(fc)
	} else {
		err = u.runConcurrent(s)
	}
	st.Uploaded, st.Bytes = u.done, u.bytes
	return st, err
}

func sameFile(localPath string, remote Entry) (bool, error) {
	if remote.Size < 0 && remote.SHA256 == "" {
		return true, nil
	}
	info, err := os.Stat(localPath)
	if err != nil {
		return false, err
	}
	if remote.Size >= 0 && remote.Size != info.Size() {
		return false, nil
	}
	if remote.SHA256 != "" {
		sum, err := fileSHA256(localPath)
		if err != nil {
			return false, err
		}
		if sum != remote.SHA256 {
			return false, nil
		}
	}
	return true, nil
}

func fileSHA256(p string) (string, error) {
	f, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return strings.ToUpper(hex.EncodeToString(h.Sum(nil))), nil
}

// maxConns is how many files are uploaded at the same time: almost all of a
// small file's time is waiting for replies. Bunny allows 25 FTP connections
// from one address, and HTTP/2 multiplexes all of them over one connection.
const maxConns = 16

type upload struct{ local, remote string }

// uploader sends files concurrently.
type uploader struct {
	log Logger
	bar *progress.Bar

	mu    sync.Mutex
	files []upload // still to do
	done  int
	bytes int64
	err   error // stops all workers
}

// runConcurrent uploads files concurrently over a thread-safe Storage (e.g. Bunny HTTP/2).
func (u *uploader) runConcurrent(s Storage) error {
	var wg sync.WaitGroup
	workers := min(maxConns, len(u.files))
	for range workers {
		wg.Go(func() {
			for {
				f, ok := u.next()
				if !ok {
					return
				}
				if err := u.send(s, f); err != nil {
					u.fail(f, err)
					return
				}
			}
		})
	}
	wg.Wait()
	return u.err
}

// runFTP uploads the files over c and up to maxConns-1 further FTP connections.
// The upload goes on with those the server accepts.
func (u *uploader) runFTP(c *Client) error {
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

func (u *uploader) send(s Storage, f upload) error {
	n, err := storeFile(s, f.local, f.remote, u.log)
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

// lostConn reports whether err ended the FTP connection: it broke, or the
// server closes it (421).
func lostConn(err error) bool {
	if err == nil || errors.Is(err, fs.ErrNotExist) || errors.Is(err, fs.ErrPermission) {
		return false
	}
	var re *ReplyError
	return !errors.As(err, &re) || re.Code == 421
}

// storeFile uploads one file. FTP's 4xx replies mean "try again", so it does,
// up to three times in all; after 421 the connection is closed.
func storeFile(s Storage, local, remote string, log Logger) (int64, error) {
	for try := 1; ; try++ {
		fh, err := os.Open(local)
		if err != nil {
			return 0, err
		}
		info, err := fh.Stat()
		if err == nil {
			err = s.Store(remote, fh)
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
