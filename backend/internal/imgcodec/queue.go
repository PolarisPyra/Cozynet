package imgcodec

import (
	"image"
	"os"
	"runtime"
	"sync"

	"golang.org/x/sync/errgroup"
)

// Queue saves pictures as lossy WebP files, one on each CPU core at a time.
type Queue struct {
	work errgroup.Group
	mu   sync.Mutex
	seen map[string]bool
}

func NewQueue() *Queue {
	q := &Queue{seen: map[string]bool{}}
	q.work.SetLimit(runtime.GOMAXPROCS(0))
	return q
}

// Add saves the picture read returns, unless the file is there already. Then
// it calls done, never two at the same time; saved says whether the file is
// new. A file that was added before is left out.
func (q *Queue) Add(file string, read func() (*image.NRGBA, error), done func(saved bool, err error)) {
	if q.seen[file] {
		return
	}
	q.seen[file] = true
	finish := func(saved bool, err error) {
		q.mu.Lock()
		defer q.mu.Unlock()
		done(saved, err)
	}
	if _, err := os.Stat(file); err == nil {
		finish(false, nil)
		return
	}
	img, err := read()
	if err != nil {
		finish(false, err)
		return
	}
	q.work.Go(func() error {
		b, err := EncodeWebPLossy(img)
		if err == nil {
			err = Save(file, b)
		}
		finish(err == nil, err)
		return nil
	})
}

// Wait returns when every picture is saved.
func (q *Queue) Wait() { q.work.Wait() }
