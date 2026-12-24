// Package progress shows how far a long job is: one line at the bottom of a
// terminal that is drawn again and again, or a line now and then when the
// output goes elsewhere.
package progress

import (
	"context"
	"fmt"
	"io"
	"os"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"golang.org/x/term"

	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

const (
	redraw   = 200 * time.Millisecond
	newLine  = 10 * time.Second // between lines when out is not a terminal
	maxCells = 40
)

// Bar is one progress bar. A nil *Bar does nothing.
type Bar struct {
	out   io.Writer
	width func() int // of the terminal, nil when out is not one
	now   func() time.Time

	mu          sync.Mutex
	stop        chan struct{} // nil while no job runs
	label       string
	base, span  float64   // where the part that runs begins, and how much of the bar it is
	parts       bool      // whether the job has more than one
	done, total int       // of the part
	start       time.Time // of the job
	counted     time.Time // since when, and from where, the time left is estimated
	countedFrom float64
	drawn       int // length of the line on the screen
}

// New returns a bar on f.
func New(f *os.File) *Bar {
	b := &Bar{out: f, now: time.Now}
	if fd := int(f.Fd()); term.IsTerminal(fd) && os.Getenv("TERM") != "dumb" {
		b.width = func() int {
			if w, _, err := term.GetSize(fd); err == nil && w > 0 {
				return w
			}
			return 80
		}
	}
	return b
}

// Terminal reports whether the bar is drawn. If it is, everything else that is
// printed has to go through Write.
func (b *Bar) Terminal() bool { return b != nil && b.width != nil }

type ctxKey struct{}

// With returns a context that carries b to From.
func With(ctx context.Context, b *Bar) context.Context { return context.WithValue(ctx, ctxKey{}, b) }

// From returns the bar in ctx, nil without one.
func From(ctx context.Context) *Bar {
	b, _ := ctx.Value(ctxKey{}).(*Bar)
	return b
}

// Start begins a job at 0%. SetTotal says how much there is to do.
func (b *Bar) Start(label string) {
	if b == nil {
		return
	}
	b.Stop()
	b.mu.Lock()
	defer b.mu.Unlock()
	b.label, b.base, b.span, b.parts, b.done, b.total = label, 0, 1, false, 0, 0
	b.start = b.now()
	b.estimate()
	stop := make(chan struct{})
	b.stop = stop
	every := newLine
	if b.width != nil {
		every = redraw
		b.draw()
	}
	go func() {
		t := time.NewTicker(every)
		defer t.Stop()
		for {
			select {
			case <-stop:
				return
			case <-t.C:
				b.mu.Lock()
				if b.stop == stop {
					b.draw()
				}
				b.mu.Unlock()
			}
		}
	}()
}

// Part begins the next part of a job whose parts count different things. share
// is how much of the bar it is; all shares make 1.
func (b *Bar) Part(share float64) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.parts {
		b.base += b.span
	}
	b.parts, b.span, b.done, b.total = true, share, 0, 0
	b.estimate()
}

// SetTotal says how much there is to do in the job, or in its part.
func (b *Bar) SetTotal(n int) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.done, b.total = 0, n
	b.estimate()
}

// Set says that done of total are done.
func (b *Bar) Set(done, total int) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.done, b.total = min(done, total), total
}

// Skip says that n were done before: they say nothing about the time left.
func (b *Bar) Skip(n int) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.done = min(b.done+n, b.total)
	b.estimate()
}

// estimate begins the estimate of the time left again.
func (b *Bar) estimate() { b.counted, b.countedFrom = b.now(), b.fraction() }

// fraction is how much of the job is done.
func (b *Bar) fraction() float64 {
	if b.total <= 0 {
		return b.base
	}
	return min(b.base+b.span*float64(b.done)/float64(b.total), 1)
}

// Add says that n more are done.
func (b *Bar) Add(n int) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.done = min(b.done+n, b.total)
}

// Finish ends a job that is done, at 100%.
func (b *Bar) Finish() { b.end(true) }

// Stop ends a job where it is, unless it has ended. Its last line stays on the
// screen.
func (b *Bar) Stop() { b.end(false) }

func (b *Bar) end(finished bool) {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.stop == nil {
		return
	}
	close(b.stop)
	b.stop = nil
	if finished {
		b.base, b.span, b.done = 1, 0, b.total
	}
	b.draw()
	if b.width != nil {
		fmt.Fprintln(b.out)
		b.drawn = 0
	}
}

// Write prints whole lines above the bar.
func (b *Bar) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.clear()
	n, err := b.out.Write(p)
	if b.stop != nil && b.width != nil {
		b.draw()
	}
	return n, err
}

// Shows keeps the details out of the way of the bar: they are in the log file.
// It is how logging asks its console.
func (b *Bar) Shows(lv logging.Level) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.stop == nil || b.width == nil || lv >= logging.Warn
}

func (b *Bar) clear() {
	if b.drawn > 0 {
		fmt.Fprintf(b.out, "\r%s\r", strings.Repeat(" ", b.drawn))
		b.drawn = 0
	}
}

func (b *Bar) draw() {
	if b.width == nil {
		fmt.Fprintln(b.out, b.text(0))
		return
	}
	line := b.text(b.width() - 1) // a full line would wrap
	n := utf8.RuneCountInString(line)
	fmt.Fprintf(b.out, "\r%s%s", line, strings.Repeat(" ", max(0, b.drawn-n)))
	b.drawn = n
}

// text is the line, at most width long. 0 is no limit, and no bar.
func (b *Bar) text(width int) string {
	now := b.now()
	done := b.fraction() + 1e-9 // 0.29*100 is less than 29
	tail := fmt.Sprintf("%3d%%  ", int(done*100))
	if !b.parts && b.total > 0 {
		tail += thousands(b.done) + "/" + thousands(b.total) + "  "
	}
	tail += clock(now.Sub(b.start))
	took, part := now.Sub(b.counted), done-b.countedFrom
	switch {
	case done >= 1:
	case b.stop == nil:
		tail += ", stopped"
	case part > 1e-6 && took >= 2*time.Second:
		left := time.Duration(float64(took) / part * (1 - done))
		tail += ", about " + clock(left) + " left"
	}
	if width <= 0 {
		return b.label + ": " + strings.TrimSpace(tail)
	}
	line := b.label + "  "
	if cells := min(maxCells, width-len(b.label)-len(tail)-4); cells >= 5 {
		full := min(int(done*float64(cells)), cells)
		line += strings.Repeat("█", full) + strings.Repeat("░", cells-full) + "  "
	}
	line += tail
	if r := []rune(line); len(r) > width {
		line = string(r[:max(width, 0)])
	}
	return line
}

func clock(d time.Duration) string {
	s := int(d.Round(time.Second) / time.Second)
	if s < 3600 {
		return fmt.Sprintf("%d:%02d", s/60, s%60)
	}
	return fmt.Sprintf("%d:%02d:%02d", s/3600, s/60%60, s%60)
}

func thousands(n int) string {
	s := fmt.Sprint(n)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	return s
}
