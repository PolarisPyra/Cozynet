package unreal

import (
	"errors"
	"fmt"
	"io/fs"
	"slices"
	"strings"
)

// Game is a game's paks: a file comes from the first one that has it.
type Game struct {
	paks    []*Pak
	strings map[string]map[string]string // string tables, by path
}

// IsUpdate says whether a pak only has what changed since the main one.
func IsUpdate(path string) bool { return strings.HasSuffix(strings.ToLower(path), "_p.pak") }

// OpenGame opens the pak files of a game. The ones named *_P.pak are updates
// and go before the others, as in the game. An update can take a while: progress
// (or nil) is told how much of it is read, in bytes.
func OpenGame(paths []string, progress func(done, total int64)) (*Game, error) {
	paths = slices.Clone(paths)
	slices.SortFunc(paths, func(a, b string) int {
		if update := IsUpdate(a); update != IsUpdate(b) {
			if update {
				return -1
			}
			return 1
		}
		return strings.Compare(b, a)
	})
	g := &Game{strings: map[string]map[string]string{}}
	for _, path := range paths {
		p, err := OpenPak(path)
		if err != nil {
			g.Close()
			return nil, err
		}
		g.paks = append(g.paks, p)
	}
	var done, total int64
	for _, p := range g.paks {
		total += p.hidden
	}
	for _, p := range g.paks {
		if p.hidden == 0 {
			continue
		}
		err := p.walk(func(pos int64) {
			if progress != nil {
				progress(done+pos, total)
			}
		})
		if err != nil {
			g.Close()
			return nil, fmt.Errorf("%s: %w", p.path, err)
		}
		done += p.hidden
	}
	for i, p := range g.paks {
		for _, older := range g.paks[i+1:] {
			p.adopt(older)
		}
	}
	return g, nil
}

func (g *Game) Close() error {
	var err error
	for _, p := range g.paks {
		err = errors.Join(err, p.Close())
	}
	return err
}

// ReadFile returns a file of the game. The error of a missing one is
// fs.ErrNotExist.
func (g *Game) ReadFile(name string) ([]byte, error) {
	for _, p := range g.paks {
		b, err := p.ReadFile(name)
		if !errors.Is(err, fs.ErrNotExist) {
			return b, err
		}
	}
	return nil, fmt.Errorf("%s: %w", name, fs.ErrNotExist)
}

// open reads the package at path, without extension: a path in the paks, or
// the /Game/... of another package.
func (g *Game) open(path string) (*table, error) {
	path = contentPath(path)
	raw, err := g.ReadFile(path + ".uasset")
	if err != nil {
		return nil, err
	}
	body, err := g.ReadFile(path + ".uexp")
	if err != nil {
		return nil, err
	}
	h, err := parseHeader(raw)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return h.table(body), nil
}

// DataTable reads the rows of the table at path (without extension), in order.
// Values of other types than Row has are left out.
func (g *Game) DataTable(path string) ([]Row, error) {
	t, err := g.open(path)
	if err != nil {
		return nil, err
	}
	rows, err := t.rows()
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	for _, r := range rows {
		if err := g.resolve(r.Values); err != nil {
			return nil, fmt.Errorf("%s: %w", path, err)
		}
	}
	return rows, nil
}

// resolve replaces the texts that are in a string table, and leaves out what
// is only an object of the table's package.
func (g *Game) resolve(values map[string]any) error {
	for k, v := range values {
		switch v := v.(type) {
		case map[string]any:
			if err := g.resolve(v); err != nil {
				return err
			}
		case []Row:
			for _, r := range v {
				if err := g.resolve(r.Values); err != nil {
					return err
				}
			}
		case objectRef:
			delete(values, k)
		case stringRef:
			texts, err := g.StringTable(v.table)
			if err != nil {
				return err
			}
			text, ok := texts[v.key]
			if !ok {
				return fmt.Errorf("no text %q in %s", v.key, v.table)
			}
			values[k] = text
		}
	}
	return nil
}

// StringTable reads the texts of the string table at path (without extension)
// by their key.
func (g *Game) StringTable(path string) (map[string]string, error) {
	if texts, ok := g.strings[path]; ok {
		return texts, nil
	}
	t, err := g.open(path)
	if err != nil {
		return nil, err
	}
	texts, err := t.strings()
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	g.strings[path] = texts
	return texts, nil
}
