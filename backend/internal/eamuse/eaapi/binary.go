package eaapi

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"strings"
)

// Encoding is a document's character encoding.
type Encoding byte

const (
	EncASCII    Encoding = 0x20
	EncLatin1   Encoding = 0x40
	EncEUCJP    Encoding = 0x60
	EncShiftJIS Encoding = 0x80
	EncUTF8     Encoding = 0xA0
)

// XMLName is the name used in a text XML declaration.
func (e Encoding) XMLName() string {
	switch e {
	case EncASCII:
		return "ASCII"
	case EncLatin1:
		return "ISO-8859-1"
	case EncEUCJP:
		return "EUC-JP"
	case EncUTF8:
		return "UTF-8"
	}
	return "SHIFT_JIS"
}

// ErrDecode is wrapped by every decode failure.
var ErrDecode = errors.New("eaapi: decode error")

// maxXMLDepth caps XML nesting depth during decode and encode so crafted
// packets cannot exhaust the call stack.
const maxXMLDepth = 64

func decErr(format string, a ...any) error {
	return fmt.Errorf("%w: %s", ErrDecode, fmt.Sprintf(format, a...))
}

// packer hands out body offsets: 1- and 2-byte values share 4-byte blocks,
// everything else takes whole blocks.
type packer struct{ word, short, byte_, boundary int }

func newPacker(off int) *packer { return &packer{off, off, off, off % 4} }

func (p *packer) next() int { p.word += 4; return p.word - 4 }

func (p *packer) alloc(size int) int {
	switch size {
	case 0:
		return p.word
	case 1:
		if p.byte_%4 == p.boundary {
			p.byte_ = p.next() + 1
		} else {
			p.byte_++
		}
		return p.byte_ - 1
	case 2:
		if p.short%4 == p.boundary {
			p.short = p.next() + 2
		} else {
			p.short += 2
		}
		return p.short - 2
	}
	old := p.word
	p.word += (size + 3) / 4 * 4
	return old
}

func (p *packer) skip(n int) { p.word += (n + 3) / 4 * 4 }

// Pack/unpack of 6- and 5-bit groups, as eaapi's misc.pack/unpack.
func packBits(data []byte, width uint) []byte {
	var bitBuf, inBuf uint
	var out []byte
	for _, i := range data {
		bitBuf |= uint(i) << (8 - width)
		shift := min(8-inBuf, width)
		bitBuf <<= shift
		inBuf += shift
		if inBuf == 8 {
			out = append(out, byte(bitBuf>>8))
			inBuf = width - shift
			bitBuf = (bitBuf & 0xff) << inBuf
		}
	}
	if inBuf != 0 {
		out = append(out, byte(bitBuf>>inBuf))
	}
	return out
}

func unpackBits(data []byte, width uint) []byte {
	var bitBuf, inBuf uint
	var out []byte
	for _, i := range data {
		bitBuf |= uint(i)
		bitBuf <<= width - inBuf
		inBuf += 8
		for inBuf >= width {
			out = append(out, byte(bitBuf>>8))
			inBuf -= width
			bitBuf = (bitBuf & 0xff) << min(width, inBuf)
		}
	}
	if inBuf != 0 {
		out = append(out, byte(bitBuf>>(8+inBuf-width)))
	}
	return out
}

// ---- decoding ----

type decoder struct {
	buf        []byte
	pos        int
	enc        Encoding
	compressed bool
	p          *packer
}

func (d *decoder) take(n int) ([]byte, error) {
	if n < 0 || d.pos+n > len(d.buf) || d.pos < 0 {
		return nil, decErr("EOF reached")
	}
	b := d.buf[d.pos : d.pos+n]
	d.pos += n
	return b, nil
}

func (d *decoder) u8() (byte, error) {
	b, err := d.take(1)
	if err != nil {
		return 0, err
	}
	return b[0], nil
}

// u32 reads an aligned word (through the packer in the body).
func (d *decoder) u32() (int, error) {
	if d.p != nil {
		d.pos = d.p.alloc(4)
	}
	b, err := d.take(4)
	if err != nil {
		return 0, err
	}
	return int(binary.BigEndian.Uint32(b)), nil
}

func (d *decoder) name() (string, error) {
	l, err := d.u8()
	if err != nil {
		return "", err
	}
	length := int(l)
	if !d.compressed {
		if length < 0x80 {
			if length < 0x40 {
				return "", decErr("invalid name length")
			}
			length -= 0x3f
		} else {
			extra, err := d.u8()
			if err != nil {
				return "", err
			}
			length = (length<<8 | int(extra)) - 0x7fbf
			if length > nameMaxDecompressed {
				return "", decErr("name length too long")
			}
		}
		b, err := d.take(length)
		if err != nil {
			return "", err
		}
		return decodeString(b, d.enc)
	}
	if length == 0 {
		return "", nil
	}
	if length > nameMaxCompressed {
		return "", decErr("name length too long")
	}
	b, err := d.take((length*6 + 7) / 8)
	if err != nil {
		return "", err
	}
	u := unpackBits(b, 6)
	if len(u) < length {
		return "", decErr("short name")
	}
	var sb strings.Builder
	for _, c := range u[:length] {
		sb.WriteByte(packAlphabet[c])
	}
	return sb.String(), nil
}

// schemaNode is a node plus its attribute names and children in wire order.
type schemaItem struct {
	node *Node
	attr string
}

type schema struct {
	node  *Node
	items []schemaItem
	kids  []*schema
}

func (d *decoder) metadata(typ byte, depth int) (*schema, error) {
	if depth > maxXMLDepth {
		return nil, decErr("xml nesting exceeds maximum depth %d", maxXMLDepth)
	}
	t := TypeByID(typ)
	if t == nil {
		return nil, decErr("unknown node type %d", typ)
	}
	name, err := d.name()
	if err != nil {
		return nil, err
	}
	s := &schema{node: &Node{Name: name, Type: t, Array: typ&arrayBit != 0}}
	for {
		c, err := d.u8()
		if err != nil {
			return nil, err
		}
		if c == endNode {
			break
		}
		if c == attrByte {
			a, err := d.name()
			if err != nil {
				return nil, err
			}
			if strings.HasPrefix(a, "__") {
				return nil, decErr("invalid binary node name")
			}
			s.items = append(s.items, schemaItem{attr: a})
			continue
		}
		k, err := d.metadata(c, depth+1)
		if err != nil {
			return nil, err
		}
		s.items = append(s.items, schemaItem{node: k.node})
		s.kids = append(s.kids, k)
	}
	return s, nil
}

func (d *decoder) str() ([]byte, error) {
	n, err := d.u32()
	if err != nil {
		return nil, err
	}
	d.p.skip(n)
	return d.take(n)
}

func readScalar(b []byte, t *Type, ints []int64, floats []float64) ([]int64, []float64) {
	es := t.elemSize()
	for i := 0; i+es <= len(b); i += es {
		x := b[i : i+es]
		switch t.Kind {
		case 'b':
			ints = append(ints, int64(int8(x[0])))
		case 'B':
			ints = append(ints, int64(x[0]))
		case 'h':
			ints = append(ints, int64(int16(binary.BigEndian.Uint16(x))))
		case 'H':
			ints = append(ints, int64(binary.BigEndian.Uint16(x)))
		case 'i':
			ints = append(ints, int64(int32(binary.BigEndian.Uint32(x))))
		case 'I':
			ints = append(ints, int64(binary.BigEndian.Uint32(x)))
		case 'q', 'Q':
			ints = append(ints, int64(binary.BigEndian.Uint64(x)))
		case 'f':
			floats = append(floats, float64(math.Float32frombits(binary.BigEndian.Uint32(x))))
		case 'd':
			floats = append(floats, math.Float64frombits(binary.BigEndian.Uint64(x)))
		}
	}
	return ints, floats
}

func (d *decoder) value(n *Node) error {
	t := n.Type
	switch t.Kind {
	case 0:
		return nil
	case 's':
		b, err := d.str()
		if err != nil {
			return err
		}
		s, err := decodeString(b, d.enc)
		if err != nil {
			return err
		}
		n.Str = strings.TrimRight(s, "\x00")
		return nil
	case 'S':
		b, err := d.str()
		if err != nil {
			return err
		}
		n.Bin = append([]byte(nil), b...)
		return nil
	}
	size := t.Size()
	if n.Array {
		nbytes, err := d.u32()
		if err != nil {
			return err
		}
		count := nbytes / size
		b, err := d.take(count * size)
		if err != nil {
			return err
		}
		n.Ints, n.Floats = readScalar(b, t, nil, nil)
		d.p.skip(count * size)
		return nil
	}
	d.pos = d.p.alloc(size)
	b, err := d.take(size)
	if err != nil {
		return err
	}
	n.Ints, n.Floats = readScalar(b, t, nil, nil)
	return nil
}

func (d *decoder) body(s *schema, depth int) error {
	if depth > maxXMLDepth {
		return decErr("xml nesting exceeds maximum depth %d", maxXMLDepth)
	}
	if err := d.value(s.node); err != nil {
		return err
	}
	k := 0
	for _, it := range s.items {
		if it.node != nil {
			if err := d.body(s.kids[k], depth+1); err != nil {
				return err
			}
			s.node.Children = append(s.node.Children, it.node)
			k++
			continue
		}
		b, err := d.str()
		if err != nil {
			return err
		}
		v, err := decodeString(b, d.enc)
		if err != nil {
			return err
		}
		s.node.Set(it.attr, strings.TrimRight(v, "\x00"))
	}
	return nil
}

func allZero(b []byte) bool {
	for _, c := range b {
		if c != 0 {
			return false
		}
	}
	return true
}

// Decode parses a decrypted, decompressed packet: binary XML, or text XML
// when it starts with "<". It returns the root and the document encoding.
func Decode(packet []byte) (*Node, Encoding, error) {
	if bytes.HasPrefix(packet, []byte("<")) {
		return decodeText(packet)
	}
	d := &decoder{buf: packet}
	h, err := d.take(4)
	if err != nil {
		return nil, 0, err
	}
	if h[0] != 0xA0 {
		return nil, 0, decErr("not a packet")
	}
	if ^h[2] != h[3] {
		return nil, 0, decErr("malformed packet header")
	}
	switch h[2] {
	case 0x00, 0x80:
		d.enc = EncShiftJIS
	case 0x20, 0x40, 0x60, 0xA0:
		d.enc = Encoding(h[2])
	default:
		return nil, 0, decErr("unknown packet encoding")
	}
	switch h[1] {
	case contentCompFull, contentCompSchema:
		d.compressed = true
	case contentFingerprint, contentASCIIFull, contentASCIISchema:
	default:
		return nil, 0, decErr("invalid packet contents")
	}

	headerLen, err := d.u32()
	if err != nil {
		return nil, 0, err
	}
	start := d.pos
	typ, err := d.u8()
	if err != nil {
		return nil, 0, err
	}
	s, err := d.metadata(typ, 1)
	if err != nil {
		return nil, 0, err
	}
	if c, err := d.u8(); err != nil || c != endDoc {
		return nil, 0, decErr("unterminated schema")
	}
	pad := headerLen - (d.pos - start)
	if pad < 0 {
		return nil, 0, decErr("invalid schema definition")
	}
	if b, err := d.take(pad); err != nil || !allZero(b) {
		return nil, 0, decErr("invalid schema padding")
	}

	bodyLen, err := d.u32()
	if err != nil {
		return nil, 0, err
	}
	start = d.pos
	d.p = newPacker(start)
	if err := d.body(s, 1); err != nil {
		return nil, 0, err
	}
	d.pos = d.p.alloc(0)
	pad = bodyLen - (d.pos - start)
	if pad < 0 {
		return nil, 0, decErr("data shape does not match schema")
	}
	b, err := d.take(pad)
	if err != nil || !allZero(b) {
		return nil, 0, decErr("invalid data padding")
	}
	if d.pos != len(d.buf) {
		return nil, 0, decErr("trailing data unconsumed")
	}
	return s.node, d.enc, nil
}

// ---- encoding ----

type encoder struct {
	buf        []byte
	pos        int
	enc        Encoding
	compressed bool
	p          *packer
	err        error
}

func (e *encoder) writeAt(pos int, b []byte) {
	if need := pos + len(b); need > len(e.buf) {
		e.buf = append(e.buf, make([]byte, need-len(e.buf))...)
	}
	copy(e.buf[pos:], b)
	e.pos = pos + len(b)
}

func (e *encoder) write(b ...byte) { e.writeAt(e.pos, b) }

func (e *encoder) u32(v int) {
	if e.p != nil {
		e.pos = e.p.alloc(4)
	}
	var b [4]byte
	binary.BigEndian.PutUint32(b[:], uint32(v))
	e.write(b[:]...)
}

func (e *encoder) align() {
	if r := e.pos % 4; r != 0 {
		e.write(make([]byte, 4-r)...)
	}
}

func canCompress(n *Node, depth int) bool {
	if depth > maxXMLDepth {
		return false
	}
	ok := func(s string) bool {
		if len(s) > nameMaxCompressed {
			return false
		}
		for i := 0; i < len(s); i++ {
			if strings.IndexByte(packAlphabet, s[i]) < 0 {
				return false
			}
		}
		return true
	}
	if !ok(n.Name) {
		return false
	}
	for _, a := range n.Attrs {
		if !ok(a.Name) {
			return false
		}
	}
	for _, c := range n.Children {
		if !canCompress(c, depth+1) {
			return false
		}
	}
	return true
}

func (e *encoder) name(s string) {
	if !e.compressed {
		b, err := encodeString(s, e.enc)
		if err != nil && e.err == nil {
			e.err = err
		}
		if len(b) > 64 {
			v := len(b) + 0x7fbf
			e.write(byte(v>>8), byte(v))
		} else {
			e.write(byte(len(b) + 0x3f))
		}
		e.write(b...)
		return
	}
	e.write(byte(len(s)))
	if len(s) == 0 {
		return
	}
	idx := make([]byte, len(s))
	for i := 0; i < len(s); i++ {
		idx[i] = byte(strings.IndexByte(packAlphabet, s[i]))
	}
	e.write(packBits(idx, 6)...)
}

func (e *encoder) metadata(n *Node, depth int) {
	if depth > maxXMLDepth {
		if e.err == nil {
			e.err = decErr("xml nesting exceeds maximum depth %d", maxXMLDepth)
		}
		return
	}
	id := n.Type.ID
	if n.Array {
		id |= arrayBit
	}
	e.write(id)
	e.name(n.Name)
	for _, a := range n.Attrs {
		e.write(attrByte)
		e.name(a.Name)
	}
	for _, c := range n.Children {
		e.metadata(c, depth+1)
	}
	e.write(endNode)
}

func (e *encoder) bytesVal(b []byte) {
	e.u32(len(b))
	e.write(b...)
	e.p.skip(len(b))
}

func (e *encoder) strVal(s string) {
	b, err := encodeString(s, e.enc)
	if err != nil && e.err == nil {
		e.err = err
	}
	e.bytesVal(append(b, 0))
}

func scalarBytes(t *Type, ints []int64, floats []float64) []byte {
	es := t.elemSize()
	var n int
	if t.isFloat() {
		n = len(floats)
	} else {
		n = len(ints)
	}
	out := make([]byte, n*es)
	for i := 0; i < n; i++ {
		x := out[i*es:]
		switch t.Kind {
		case 'b', 'B':
			x[0] = byte(ints[i])
		case 'h', 'H':
			binary.BigEndian.PutUint16(x, uint16(ints[i]))
		case 'i', 'I':
			binary.BigEndian.PutUint32(x, uint32(ints[i]))
		case 'q', 'Q':
			binary.BigEndian.PutUint64(x, uint64(ints[i]))
		case 'f':
			binary.BigEndian.PutUint32(x, math.Float32bits(float32(floats[i])))
		case 'd':
			binary.BigEndian.PutUint64(x, math.Float64bits(floats[i]))
		}
	}
	return out
}

// fixed returns the values padded or cut to exactly n.
func fixedInts(v []int64, n int) []int64 {
	out := make([]int64, n)
	copy(out, v)
	return out
}

func fixedFloats(v []float64, n int) []float64 {
	out := make([]float64, n)
	copy(out, v)
	return out
}

func (e *encoder) value(n *Node) {
	t := n.Type
	switch t.Kind {
	case 0:
		return
	case 's':
		e.strVal(n.Str)
		return
	case 'S':
		e.bytesVal(n.Bin)
		return
	}
	if n.Array {
		var b []byte
		if t.isFloat() {
			k := len(n.Floats) / t.Count * t.Count
			b = scalarBytes(t, nil, n.Floats[:k])
		} else {
			k := len(n.Ints) / t.Count * t.Count
			b = scalarBytes(t, n.Ints[:k], nil)
		}
		e.u32(len(b))
		e.p.skip(len(b))
		e.write(b...)
		return
	}
	var b []byte
	if t.isFloat() {
		b = scalarBytes(t, nil, fixedFloats(n.Floats, t.Count))
	} else {
		b = scalarBytes(t, fixedInts(n.Ints, t.Count), nil)
	}
	e.pos = e.p.alloc(len(b))
	e.write(b...)
}

func (e *encoder) body(n *Node, depth int) {
	if depth > maxXMLDepth {
		if e.err == nil {
			e.err = decErr("xml nesting exceeds maximum depth %d", maxXMLDepth)
		}
		return
	}
	e.value(n)
	for _, a := range n.Attrs {
		e.strVal(a.Value)
	}
	for _, c := range n.Children {
		e.body(c, depth+1)
	}
}

// Encode packs a tree as binary XML in the given encoding (0 means
// Shift-JIS). Names are 6-bit packed when every name allows it.
func Encode(n *Node, enc Encoding) ([]byte, error) {
	if enc == 0 {
		enc = EncShiftJIS
	}
	e := &encoder{enc: enc, compressed: canCompress(n, 1)}
	contents := byte(contentASCIIFull)
	if e.compressed {
		contents = contentCompFull
	}
	encByte := byte(enc)
	if enc == EncShiftJIS {
		encByte = 0x00 // eaapi's reverse map keeps the last Shift-JIS alias
	}
	e.write(0xA0, contents, encByte, ^encByte)

	schemaStart := e.pos
	e.u32(0)
	e.metadata(n, 1)
	e.write(endDoc)
	e.align()
	schemaEnd := e.pos
	binary.BigEndian.PutUint32(e.buf[schemaStart:], uint32(schemaEnd-schemaStart-4))

	e.u32(0)
	e.p = newPacker(e.pos)
	e.body(n, 1)
	end := e.p.alloc(0)
	if end < len(e.buf) {
		end = len(e.buf)
	}
	end = (end + 3) / 4 * 4
	if end > len(e.buf) {
		e.buf = append(e.buf, make([]byte, end-len(e.buf))...)
	}
	binary.BigEndian.PutUint32(e.buf[schemaEnd:], uint32(end-schemaEnd-4))
	if e.err != nil {
		return nil, e.err
	}
	return e.buf[:end], nil
}
