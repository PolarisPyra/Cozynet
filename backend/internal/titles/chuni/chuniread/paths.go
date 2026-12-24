package chuniread

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"
)

// walkDirs is os.walk(top) (top-down, errors ignored) handing every
// directory's subdirectory names to fn. Entries are visited in name order
// (os.walk used the filesystem's order); symlinks to directories are listed
// but not descended into.
func walkDirs(top string, fn func(root string, dirs []string) error) error {
	ents, err := os.ReadDir(top)
	if err != nil {
		return nil
	}
	var dirs, recurse []string
	for _, e := range ents {
		p := filepath.Join(top, e.Name())
		switch {
		case e.IsDir():
			dirs = append(dirs, e.Name())
			recurse = append(recurse, p)
		case e.Type()&fs.ModeSymlink != 0 && isDir(p):
			dirs = append(dirs, e.Name())
		}
	}
	if err := fn(top, dirs); err != nil {
		return err
	}
	for _, p := range recurse {
		if err := walkDirs(p, fn); err != nil {
			return err
		}
	}
	return nil
}

// listDirs is [n for n in os.listdir(dir) if os.path.isdir(join(dir, n))],
// sorted.
func listDirs(dir string) []string {
	ents, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range ents {
		if isDir(filepath.Join(dir, e.Name())) {
			out = append(out, e.Name())
		}
	}
	return out
}

func isDir(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

func isFile(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.Mode().IsRegular()
}

func exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// pyPathJoin is str(Path(dir) / name): absolute names replace dir, empty
// and "." components are dropped.
func pyPathJoin(dir, name string) string {
	p := name
	if dir != "" && !strings.HasPrefix(name, "/") {
		p = dir + "/" + name
	}
	var parts []string
	for _, s := range strings.Split(p, "/") {
		if s != "" && s != "." {
			parts = append(parts, s)
		}
	}
	out := strings.Join(parts, "/")
	if strings.HasPrefix(p, "/") {
		return "/" + out
	}
	if out == "" {
		return "."
	}
	return out
}

// pyOSJoin is os.path.join(dir, name).
func pyOSJoin(dir, name string) string {
	if strings.HasPrefix(name, "/") {
		return name
	}
	if dir == "" || strings.HasSuffix(dir, "/") {
		return dir + name
	}
	return dir + "/" + name
}

// pathName is PurePath.name.
func pathName(p string) string {
	p = pyPathJoin("", p)
	if p == "." || p == "/" {
		return ""
	}
	return p[strings.LastIndex(p, "/")+1:]
}

// pySuffix is PurePath.suffix of a file name.
func pySuffix(name string) string {
	i := strings.LastIndex(name, ".")
	if i > 0 && i < len(name)-1 {
		return name[i:]
	}
	return ""
}

// withWebPSuffix is str(PurePath(p).with_suffix(".webp")).
func withWebPSuffix(p string) string {
	p = pyPathJoin("", p)
	name := pathName(p)
	dir := strings.TrimSuffix(p, name)
	return dir + strings.TrimSuffix(name, pySuffix(name)) + ".webp"
}

// iniFile is the part of configparser.ConfigParser read_opt_info uses.
type iniFile struct {
	sections map[string]map[string]string
	defaults map[string]string
}

type noOptionError struct{ section, option string }

func (e *noOptionError) Error() string {
	return fmt.Sprintf("No option '%s' in section: '%s'", strings.ToLower(e.option), e.section)
}

var (
	iniSectRe = regexp.MustCompile(`^\[(.+)\]`)
	iniOptRe  = regexp.MustCompile(`^(.*?)\s*([=:])\s*(.*)$`)
)

// readINI is ConfigParser().read(path, "utf-8"): # and ; start comment
// lines, keys are lower-cased, indented lines continue a value. Structural
// errors (no section header, duplicates, unparsable lines) are returned,
// as configparser raised them.
func readINI(path string) (*iniFile, error) {
	ini := &iniFile{sections: map[string]map[string]string{}, defaults: map[string]string{}}
	b, err := os.ReadFile(path)
	if err != nil {
		// ConfigParser.read skips files it cannot open.
		return ini, nil
	}
	raw := map[string]map[string][]string{}
	var (
		sectName  string
		inSection bool
		optName   string
		indent    = int(^uint(0) >> 1)
		seen      = map[string]bool{}
		parseErrs []string
		lineNo    int
	)
	sc := bufio.NewScanner(bytes.NewReader(b))
	sc.Buffer(make([]byte, 0, 64*1024), len(b)+1)
	for sc.Scan() {
		lineNo++
		line := sc.Text()
		value := strings.TrimFunc(line, unicode.IsSpace)
		isComment := strings.HasPrefix(value, "#") || strings.HasPrefix(value, ";")
		if isComment || value == "" {
			// Blank lines become part of a multi-line value.
			if !isComment && inSection && optName != "" {
				raw[sectName][optName] = append(raw[sectName][optName], "")
			}
			continue
		}
		curIndent := len(line) - len(strings.TrimLeftFunc(line, unicode.IsSpace))
		if inSection && optName != "" && curIndent > indent {
			raw[sectName][optName] = append(raw[sectName][optName], value)
			continue
		}
		indent = curIndent
		if m := iniSectRe.FindStringSubmatch(value); m != nil {
			sectName = m[1]
			if seen["s:"+sectName] {
				return nil, fmt.Errorf("While reading from '%s' [line %d]: section '%s' already exists", path, lineNo, sectName)
			}
			seen["s:"+sectName] = true
			if raw[sectName] == nil {
				raw[sectName] = map[string][]string{}
			}
			inSection = true
			optName = ""
			continue
		}
		if !inSection {
			return nil, fmt.Errorf("File contains no section headers.\nfile: '%s', line: %d\n%q", path, lineNo, line)
		}
		m := iniOptRe.FindStringSubmatch(value)
		if m == nil {
			parseErrs = append(parseErrs, fmt.Sprintf("[line %2d]: %q", lineNo, line))
			continue
		}
		if m[1] == "" {
			parseErrs = append(parseErrs, fmt.Sprintf("[line %2d]: %q", lineNo, line))
		}
		optName = strings.ToLower(strings.TrimRightFunc(m[1], unicode.IsSpace))
		if seen["o:"+sectName+"\x00"+optName] {
			return nil, fmt.Errorf("While reading from '%s' [line %d]: option '%s' in section '%s' already exists", path, lineNo, optName, sectName)
		}
		seen["o:"+sectName+"\x00"+optName] = true
		raw[sectName][optName] = []string{strings.TrimFunc(m[3], unicode.IsSpace)}
	}
	if len(parseErrs) > 0 {
		return nil, fmt.Errorf("Source contains parsing errors: '%s'\n\t%s", path, strings.Join(parseErrs, "\n\t"))
	}
	for name, opts := range raw {
		dst := map[string]string{}
		for k, v := range opts {
			dst[k] = strings.TrimRightFunc(strings.Join(v, "\n"), unicode.IsSpace)
		}
		if name == "DEFAULT" {
			ini.defaults = dst
		} else {
			ini.sections[name] = dst
		}
	}
	return ini, nil
}

// getInt is ConfigParser.getint(section, option).
func (c *iniFile) getInt(section, option string) (int64, error) {
	sec, ok := c.sections[section]
	if !ok {
		return 0, fmt.Errorf("No section: '%s'", section)
	}
	key := strings.ToLower(option)
	v, ok := sec[key]
	if !ok {
		if v, ok = c.defaults[key]; !ok {
			return 0, &noOptionError{section, option}
		}
	}
	n, ok := pyInt(v)
	if !ok {
		return 0, errors.New("invalid literal for int() with base 10: '" + v + "'")
	}
	return n, nil
}
