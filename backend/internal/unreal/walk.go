package unreal

import (
	"bytes"
	"crypto/sha1"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
)

// The index of the game's update pak is encrypted, the files are not. Each file
// has a copy of its index entry in front, without the name. So walk reads the
// pak from file to file, and takes the names from the packages themselves:
//
//   - A .uasset names its own package.
//   - Its .uexp follows it, and its size is in the .uasset.
//   - The update only has files that changed, so a .uexp can be alone. The files
//     are in alphabetical order, so it belongs to a package between the named
//     ones around it (see adopt).

const (
	assetMagic = 0x9E2A83C1
	// exportSize is the size of an entry in a .uasset's list of exports.
	exportSize = 104
)

// orphan is a .uexp without its .uasset, between two named packages.
type orphan struct {
	file          pakFile
	after, before string
}

// contentPath turns the package name /Game/X into its path in the pak.
func contentPath(pkg string) string {
	if rest, ok := strings.CutPrefix(pkg, "/Game/"); ok {
		return "GameProject/Content/" + rest
	}
	return pkg
}

// walk finds the files before p.hidden, where the index starts. It says how far
// it is, in bytes.
func (p *Pak) walk(at func(pos int64)) error {
	end := p.hidden
	type found struct {
		name string // of the package, "" for a .uexp
		file pakFile
	}
	var list []found
	name, body := "", int64(-1) // the last .uasset and the size of its .uexp
	for pos := int64(0); pos < end; {
		at(pos)
		start, e, err := p.nextEntry(pos, end)
		if err != nil {
			return err
		}
		if start < 0 {
			break
		}
		pos = e.next(start)
		if e.encrypted {
			continue
		}
		data, err := p.ends(e)
		if err != nil {
			return fmt.Errorf("file at %d: %w", start, err)
		}
		switch magic := binary.LittleEndian.AppendUint32(nil, assetMagic); {
		case bytes.HasPrefix(data[0], magic):
			header, err := p.content(e)
			if err != nil {
				return fmt.Errorf("file at %d: %w", start, err)
			}
			names, size, err := packageNames(header)
			if err != nil {
				return fmt.Errorf("package at %d: %w", start, err)
			}
			name, body = "", size
			if len(names) != 1 {
				for _, n := range names {
					p.unsure[strings.ToLower(contentPath(n))+".uasset"] = true
				}
				continue
			}
			name = strings.ToLower(contentPath(names[0]))
			p.files[name+".uasset"] = e
			list = append(list, found{name: name})
		case bytes.HasSuffix(data[1], magic):
			switch {
			case body != e.size:
				list = append(list, found{file: e})
			case name != "":
				p.files[name+".uexp"] = e
			}
			name, body = "", -1
		}
	}
	at(end)
	after := ""
	for i, f := range list {
		if f.name != "" {
			after = f.name
			continue
		}
		o := orphan{file: f.file, after: after}
		if n := slices.IndexFunc(list[i:], func(f found) bool { return f.name != "" }); n >= 0 {
			o.before = list[i+n].name
		}
		p.orphans = append(p.orphans, o)
	}
	return nil
}

// adopt names the orphans with the packages of older, the pak this one updates.
// The .uasset did not change, so neither did the size of the .uexp. When there
// are fewer orphans than packages of that size, all of them are unsure.
func (p *Pak) adopt(older *Pak) {
	if len(p.orphans) == 0 {
		return
	}
	var names []string
	for name := range older.files {
		base, ok := strings.CutSuffix(name, ".uexp")
		if _, updated := p.files[base+".uexp"]; ok && !updated {
			names = append(names, base)
		}
	}
	slices.Sort(names)
	for len(p.orphans) > 0 {
		first := p.orphans[0]
		same := func(o orphan) bool {
			return o.file.size == first.file.size && o.after == first.after && o.before == first.before
		}
		var files []pakFile
		var rest []orphan
		for _, o := range p.orphans {
			if same(o) {
				files = append(files, o.file)
			} else {
				rest = append(rest, o)
			}
		}
		p.orphans = rest
		var fits []string
		from, _ := slices.BinarySearch(names, first.after)
		for _, n := range names[from:] {
			if first.before != "" && n > first.before {
				break
			}
			if older.files[n+".uexp"].size == first.file.size {
				fits = append(fits, n)
			}
		}
		for i, n := range fits {
			if len(fits) == len(files) {
				p.files[n+".uexp"] = files[i]
			} else {
				p.unsure[n+".uexp"] = true
			}
		}
	}
}

// nextEntry returns the first file at or after pos, or -1. There are zeros
// between the files, and an entry starts with zeros too.
func (p *Pak) nextEntry(pos, end int64) (int64, pakFile, error) {
	z, err := p.nonzero(pos, end)
	if err != nil || z < 0 {
		return -1, pakFile{}, err
	}
	// z is in the size, after 8 zeros. The last start comes first: each byte
	// before it makes the size, and what is checked, 256 times as big.
	for at := z - 8; at >= max(pos, z-15); at-- {
		if e, ok := p.entry(at, end); ok {
			return at, e, nil
		}
	}
	if e, ok := p.entry(pos, end); ok { // an empty file
		return pos, e, nil
	}
	return 0, pakFile{}, fmt.Errorf("no file at %d: the pak is damaged", z)
}

func (p *Pak) nonzero(pos, end int64) (int64, error) {
	for pos < end {
		b, err := p.read(pos, min(4096, end-pos))
		if err != nil {
			return 0, err
		}
		if i := bytes.IndexFunc(b, func(r rune) bool { return r != 0 }); i >= 0 {
			return pos + int64(i), nil
		}
		pos += int64(len(b))
	}
	return -1, nil
}

// entry reads the entry at pos and checks the file against its SHA-1.
func (p *Pak) entry(pos, end int64) (pakFile, bool) {
	head, err := p.read(pos, min(entrySize, end-pos))
	if err != nil || len(head) < entrySize {
		return pakFile{}, false
	}
	r := reader{b: head}
	zero := r.i64()
	e := pakFile{offset: pos, stored: r.i64(), size: r.i64(), method: r.u32()}
	hash := r.take(20)
	if zero != 0 || e.stored < 0 || e.stored > end-pos || e.size < 0 || e.method > 1 {
		return pakFile{}, false
	}
	flags := head[48]
	if e.method != 0 {
		n := int64(binary.LittleEndian.Uint32(head[48:]))
		if n == 0 || n > (end-pos)/16 {
			return pakFile{}, false
		}
		b, err := p.read(pos+52, 16*n+1)
		if err != nil {
			return pakFile{}, false
		}
		r := reader{b: b}
		for ; n > 0; n-- {
			e.blocks = append(e.blocks, [2]int64{r.i64(), r.i64()})
		}
		flags = r.u8()
	}
	e.encrypted = flags != 0
	start := e.next(0) - e.stored
	if e.method != 0 && e.blocks[0][0] != start || pos+start > end-e.stored {
		return pakFile{}, false
	}
	h := sha1.New()
	if _, err := io.Copy(h, io.NewSectionReader(p.f, pos+start, e.stored)); err != nil {
		return pakFile{}, false
	}
	return e, bytes.Equal(h.Sum(nil), hash)
}

// next is where the file with the entry at pos ends.
func (e pakFile) next(pos int64) int64 {
	pos += entrySize + e.stored
	if e.method != 0 {
		pos += 4 + 16*int64(len(e.blocks))
	}
	return pos
}

// ends returns the first and last bytes of a file.
func (p *Pak) ends(e pakFile) ([2][]byte, error) {
	if e.method == 0 {
		first, err := p.read(e.offset+entrySize, min(4, e.size))
		if err != nil {
			return [2][]byte{}, err
		}
		n := min(4, e.size)
		last, err := p.read(e.offset+entrySize+e.size-n, n)
		return [2][]byte{first, last}, err
	}
	var out [2][]byte
	for i, b := range [][2]int64{e.blocks[0], e.blocks[len(e.blocks)-1]} {
		var err error
		if out[i], err = p.inflate(e, b); err != nil {
			return out, err
		}
	}
	return out, nil
}

// packageNames returns the names a .uasset can have (/Game/...) and the size of
// its .uexp. A package has its own name in its list of names, and an export of
// that name (or a class: name_C).
func packageNames(raw []byte) ([]string, int64, error) {
	h, err := parseHeader(raw)
	if err != nil {
		return nil, 0, err
	}
	if h.exports < 0 || h.exports > len(raw)/exportSize {
		return nil, 0, errors.New("bad list of exports")
	}
	// The names without their number, which the package has too.
	top, all := map[string]string{}, map[string]string{}
	var size int64
	t := h.table(raw)
	t.skip(h.exportsAt)
	for range h.exports {
		start := t.pos
		t.skip(12) // class, parent and template
		outer, i, number := t.i32(), t.i32(), t.i32()
		t.skip(4) // flags
		length, at := t.i64(), t.i64()
		t.skip(exportSize - (t.pos - start))
		if t.err != nil || i < 0 || i >= len(h.names) {
			return nil, 0, errors.New("bad list of exports")
		}
		size = max(size, at+length)
		suffix := ""
		if number > 0 {
			suffix = fmt.Sprintf("_%d", number-1)
		}
		name := strings.TrimSuffix(h.names[i], "_C")
		all[name] = suffix
		if outer == 0 {
			top[name] = suffix
		}
	}
	// The offsets count from the start of the .uasset, and the magic number
	// comes after the last export.
	size += 4 - int64(len(raw))
	for _, exports := range []map[string]string{top, all} {
		var own []string
		for _, n := range h.names {
			suffix, ok := exports[n[strings.LastIndexByte(n, '/')+1:]]
			if ok && strings.HasPrefix(n, "/Game/") && !slices.Contains(own, n+suffix) {
				own = append(own, n+suffix)
			}
		}
		if len(own) > 0 {
			return own, size, nil
		}
	}
	return nil, size, nil
}
