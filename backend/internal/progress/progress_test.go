package progress

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

func testBar(width int) (*Bar, *bytes.Buffer, *time.Time) {
	out, now := &bytes.Buffer{}, time.Unix(1000, 0)
	b := &Bar{out: out, now: func() time.Time { return now }}
	if width > 0 {
		b.width = func() int { return width }
	}
	return b, out, &now
}

func TestText(t *testing.T) {
	b, _, now := testBar(80)
	b.Start("Uploading")
	defer b.Stop()
	b.SetTotal(7162)
	b.Add(3080)
	*now = now.Add(21*time.Minute + 4*time.Second)
	if got, want := b.text(80), "Uploading  ██████████░░░░░░░░░░░░░░░   43%  3,080/7,162  21:04, about 27:55 left"; got != want {
		t.Errorf("got  %q\nwant %q", got, want)
	}
	if got, want := b.text(0), "Uploading: 43%  3,080/7,162  21:04, about 27:55 left"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	for _, w := range []int{0, 1, 5, 20, 40, 60, 79, 200} {
		if n := len([]rune(b.text(w))); w > 0 && n > w {
			t.Errorf("%d cells in a width of %d", n, w)
		}
	}
	b.Add(10000)
	if got := b.text(0); got != "Uploading: 100%  7,162/7,162  21:04" {
		t.Errorf("got %q", got)
	}
}

func TestParts(t *testing.T) {
	b, _, now := testBar(80)
	b.Start("Importing")
	want := func(line string) {
		t.Helper()
		if got := b.text(0); got != "Importing: "+line {
			t.Errorf("got %q, want %q", got, line)
		}
	}
	want("0%  0:00")
	b.Part(0.6)
	want("0%  0:00")
	*now = now.Add(4 * time.Second)
	b.Set(500, 1000)
	want("30%  0:04, about 0:09 left")
	b.Part(0.3)
	want("60%  0:04")
	b.SetTotal(10)
	b.Skip(5)
	*now = now.Add(2 * time.Second)
	want("75%  0:06") // nothing to estimate from
	b.Add(1)
	want("78%  0:06, about 0:15 left")
	b.Part(0.1)
	want("90%  0:06")
	b.SetTotal(3)
	b.Add(3)
	want("100%  0:06")
	b.Finish()
	want("100%  0:06")
}

func TestFinish(t *testing.T) {
	for _, total := range []int{0, 3} {
		b, out, _ := testBar(60)
		b.Start("Importing")
		b.SetTotal(total)
		b.Finish()
		b.Stop()
		if s := out.String(); !strings.Contains(s, "░    0%") || strings.Count(s, "\n") != 1 || !strings.Contains(s[strings.LastIndex(s, "\r"):], "█  100%") || strings.Contains(s, "stopped") {
			t.Errorf("%d: %q", total, s)
		}
	}
}

func TestTerminal(t *testing.T) {
	b, out, _ := testBar(60)
	if !b.Shows(logging.Info) {
		t.Error("details are hidden before the start")
	}
	b.Start("Importing")
	b.SetTotal(4)
	b.Add(1)
	if b.Shows(logging.Info) || !b.Shows(logging.Warn) {
		t.Error("while it runs only warnings are shown")
	}
	b.Write([]byte("a warning\n"))
	b.Stop()
	b.Stop()
	if !b.Shows(logging.Info) {
		t.Error("details are hidden after the end")
	}
	s := out.String()
	if strings.Count(s, "\n") != 2 || !strings.Contains(s, "\ra warning\n") || !strings.HasSuffix(strings.TrimRight(s, " \n"), "25%  1/4  0:00, stopped") {
		t.Errorf("%q", s)
	}
}

func TestNoTerminal(t *testing.T) {
	b, out, _ := testBar(0)
	b.Start("Importing")
	b.SetTotal(2)
	b.Add(2)
	if !b.Shows(logging.Info) {
		t.Error("details are hidden")
	}
	b.Write([]byte("a line\n"))
	b.Stop()
	if got := out.String(); got != "a line\nImporting: 100%  2/2  0:00\n" {
		t.Errorf("%q", got)
	}
}

func TestNil(t *testing.T) {
	b := From(t.Context())
	b.Start("x")
	b.SetTotal(1)
	b.Add(1)
	b.Part(1)
	b.Set(1, 2)
	b.Skip(1)
	b.Stop()
	b.Finish()
	if b.Terminal() {
		t.Error("nil is no terminal")
	}
}
