// Package unreal reads the DataTables, string tables and textures of a cooked
// Unreal Engine 4 game from its pak files: the parts of the formats Initial D
// THE ARCADE uses.
package unreal

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"strings"
	"unicode/utf16"
)

const (
	pakMagic = 0x5A6F12E1
	// entrySize is the size of the index entry copied before a stored file.
	entrySize = 53
	// maxFile bounds what a damaged index can make us allocate.
	maxFile = 1 << 30
)

// Pak is an open pak file (version 8). Encrypted files in it can't be read; an
// encrypted index is replaced by a walk over the files (walk.go).
type Pak struct {
	path    string
	f       *os.File
	size    int64
	hidden  int64              // where the files end when the index is encrypted, else 0
	files   map[string]pakFile // by name in lower case: the game does not care
	orphans []orphan
	unsure  map[string]bool // files that may have changed in this pak
}

type pakFile struct {
	offset, stored, size int64
	method               uint32
	blocks               [][2]int64 // relative to offset
	encrypted            bool
}

// OpenPak reads the index of a pak file. If that is encrypted, hidden is set and
// the files have to be found with walk.
func OpenPak(path string) (*Pak, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	p := &Pak{path: path, f: f, files: map[string]pakFile{}, unsure: map[string]bool{}}
	if err := p.readIndex(); err != nil {
		f.Close()
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return p, nil
}

func (p *Pak) Close() error { return p.f.Close() }

func (p *Pak) readIndex() error {
	st, err := p.f.Stat()
	if err != nil {
		return err
	}
	p.size = st.Size()
	tail, err := p.read(max(0, p.size-256), min(256, p.size))
	if err != nil {
		return err
	}
	at := bytes.LastIndex(tail, binary.LittleEndian.AppendUint32(nil, pakMagic))
	if at < 0 {
		return errors.New("not a pak file")
	}
	footer := reader{b: tail[at+4:]}
	version, offset, size := footer.u32(), footer.i64(), footer.i64()
	if footer.err != nil {
		return footer.err
	}
	if version != 8 {
		return fmt.Errorf("pak version %d is not supported", version)
	}
	if at > 0 && tail[at-1] != 0 { // the index is encrypted
		if offset <= 0 || offset > p.size {
			return errors.New("file is damaged or cut short")
		}
		p.hidden = offset
		return nil
	}
	index, err := p.read(offset, size)
	if err != nil {
		return err
	}
	r := reader{b: index}
	r.str() // mount point
	for n := r.count(1); n > 0 && r.err == nil; n-- {
		name := r.str()
		e := pakFile{offset: r.i64(), stored: r.i64(), size: r.i64(), method: r.u32()}
		r.skip(20) // SHA-1
		if e.method != 0 {
			for b := r.count(16); b > 0; b-- {
				e.blocks = append(e.blocks, [2]int64{r.i64(), r.i64()})
			}
		}
		e.encrypted = r.u8() != 0
		r.skip(4) // block size
		p.files[strings.ToLower(name)] = e
	}
	if r.err != nil {
		return fmt.Errorf("index: %w", r.err)
	}
	return nil
}

func (p *Pak) read(offset, size int64) ([]byte, error) {
	if offset < 0 || size < 0 || size > maxFile || offset > p.size-size {
		return nil, errors.New("file is damaged or cut short")
	}
	b := make([]byte, size)
	_, err := io.ReadFull(io.NewSectionReader(p.f, offset, size), b)
	return b, err
}

// ReadFile returns a file of the pak. The error of a missing one is
// fs.ErrNotExist.
func (p *Pak) ReadFile(name string) ([]byte, error) {
	key := strings.ToLower(name)
	e, ok := p.files[key]
	switch {
	case p.unsure[key]:
		return nil, fmt.Errorf("%s: %s has a newer version, but which file it is can't be told", name, p.path)
	case !ok:
		return nil, fmt.Errorf("%s: %w", name, fs.ErrNotExist)
	}
	return p.content(e)
}

func (p *Pak) content(e pakFile) ([]byte, error) {
	switch {
	case e.encrypted:
		return nil, errors.New("file is encrypted")
	case e.method > 1:
		return nil, fmt.Errorf("compression method %d is not supported", e.method)
	case e.size < 0 || e.size > maxFile:
		return nil, fmt.Errorf("bad size %d", e.size)
	case e.method == 0:
		return p.read(e.offset+entrySize, e.size)
	}
	return p.unpack(e)
}

// unpack inflates a file made of zlib blocks.
func (p *Pak) unpack(e pakFile) ([]byte, error) {
	out := make([]byte, 0, min(e.size, 1<<20))
	for _, b := range e.blocks {
		part, err := p.inflate(e, b)
		if err != nil {
			return nil, err
		}
		if out = append(out, part...); int64(len(out)) > e.size {
			break
		}
	}
	if int64(len(out)) != e.size {
		return nil, fmt.Errorf("unpacked to %d bytes, not %d", len(out), e.size)
	}
	return out, nil
}

func (p *Pak) inflate(e pakFile, block [2]int64) ([]byte, error) {
	raw, err := p.read(e.offset+block[0], block[1]-block[0])
	if err != nil {
		return nil, err
	}
	z, err := zlib.NewReader(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	return io.ReadAll(io.LimitReader(z, e.size+1))
}

// reader reads little-endian values. After the first error everything is zero.
type reader struct {
	b   []byte
	pos int
	err error
}

func (r *reader) take(n int) []byte {
	if r.err != nil || n < 0 || n > len(r.b)-r.pos {
		if r.err == nil {
			r.err = io.ErrUnexpectedEOF
		}
		return nil
	}
	r.pos += n
	return r.b[r.pos-n : r.pos]
}

func (r *reader) skip(n int) { r.take(n) }

func (r *reader) u8() uint8 {
	if b := r.take(1); b != nil {
		return b[0]
	}
	return 0
}

func (r *reader) u32() uint32 {
	if b := r.take(4); b != nil {
		return binary.LittleEndian.Uint32(b)
	}
	return 0
}

func (r *reader) i32() int { return int(int32(r.u32())) }

func (r *reader) i64() int64 {
	if b := r.take(8); b != nil {
		return int64(binary.LittleEndian.Uint64(b))
	}
	return 0
}

// count is the length of a list whose items take at least size bytes.
func (r *reader) count(size int) int {
	n := r.i32()
	if n < 0 || n > (len(r.b)-r.pos)/size {
		r.take(-1)
		return 0
	}
	return n
}

// str is an FString: the length with the final NUL, negative for UTF-16.
func (r *reader) str() string {
	n := r.i32()
	if n >= 0 {
		return string(bytes.TrimRight(r.take(n), "\x00"))
	}
	if n < -len(r.b) {
		r.take(-1)
		return ""
	}
	b := r.take(-2 * n)
	u := make([]uint16, len(b)/2)
	for i := range u {
		u[i] = binary.LittleEndian.Uint16(b[2*i:])
	}
	for len(u) > 0 && u[len(u)-1] == 0 {
		u = u[:len(u)-1]
	}
	return string(utf16.Decode(u))
}
