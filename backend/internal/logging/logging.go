// Package logging gives each module a named logger writing the same line
// format as the Python server to the console and logs/<file>.log.
package logging

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Level is a log level.
type Level int

const (
	Debug Level = 10
	Info  Level = 20
	Warn  Level = 30
	Error Level = 40
)

// ParseLevel mirrors CoreConfig.str_to_loglevel.
func ParseLevel(s string) Level {
	s = strings.ToLower(s)
	switch {
	case s == "error":
		return Error
	case strings.HasPrefix(s, "warn"):
		return Warn
	case s == "debug":
		return Debug
	}
	return Info
}

func (l Level) String() string {
	switch l {
	case Debug:
		return "DEBUG"
	case Warn:
		return "WARNING"
	case Error:
		return "ERROR"
	}
	return "INFO"
}

// Logger is a module logger.
type Logger struct {
	display string
	level   Level
	out     []io.Writer
	mu      *sync.Mutex
}

var (
	filesMu sync.Mutex
	files   = map[string]*os.File{}
	writeMu sync.Mutex
	// Console can be swapped in tests.
	Console io.Writer = os.Stdout
)

// New creates a logger. file is the log file base name (e.g. "chuni"),
// display the module name shown in each line (e.g. "Chunithm"). An empty
// logDir logs to the console only.
func New(logDir, file, display string, level Level) *Logger {
	l := &Logger{display: display, level: level, out: []io.Writer{Console}, mu: &writeMu}
	if logDir != "" && file != "" {
		if f := openFile(filepath.Join(logDir, file+".log")); f != nil {
			l.out = append(l.out, f)
		}
	}
	return l
}

// Nop returns a logger that drops everything.
func Nop() *Logger { return &Logger{level: Error + 100, mu: &writeMu} }

func openFile(path string) *os.File {
	filesMu.Lock()
	defer filesMu.Unlock()
	if f, ok := files[path]; ok {
		return f
	}
	_ = os.MkdirAll(filepath.Dir(path), 0o750)
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		fmt.Fprintf(os.Stderr, "cannot open log file %s: %v\n", path, err)
		return nil
	}
	files[path] = f
	return f
}

// Enabled reports whether lv would be logged.
func (l *Logger) Enabled(lv Level) bool { return l != nil && lv >= l.level }

// SetLevel changes the level.
func (l *Logger) SetLevel(lv Level) { l.level = lv }

func (l *Logger) log(lv Level, format string, args ...any) {
	if !l.Enabled(lv) {
		return
	}
	msg := format
	if len(args) > 0 {
		msg = fmt.Sprintf(format, args...)
	}
	now := time.Now()
	line := fmt.Sprintf("[%s,%03d] %s | %s | %s\n", now.Format("2006-01-02 15:04:05"), now.Nanosecond()/1e6, l.display, lv, msg)
	l.mu.Lock()
	for _, w := range l.out {
		// A console with a progress bar has no room for every line.
		if c, ok := w.(interface{ Shows(Level) bool }); ok && !c.Shows(lv) {
			continue
		}
		_, _ = io.WriteString(w, line)
	}
	l.mu.Unlock()
}

func (l *Logger) Debugf(format string, args ...any) { l.log(Debug, format, args...) }
func (l *Logger) Infof(format string, args ...any)  { l.log(Info, format, args...) }
func (l *Logger) Warnf(format string, args ...any)  { l.log(Warn, format, args...) }
func (l *Logger) Errorf(format string, args ...any) { l.log(Error, format, args...) }
