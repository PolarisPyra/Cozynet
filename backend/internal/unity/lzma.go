package unity

import (
	"errors"
)

// A small LZMA1 ("LZMA alone" / raw) decoder, following the reference
// decoder in the LZMA SDK (LzmaSpec.cpp). Unity bundles use it for LZMA
// compressed blocks: one properties byte, a 4-byte dictionary size, then
// the range-coded data.

var errLZMA = errors.New("lzma: corrupt data")

const (
	lzmaProbBits  = 11
	lzmaProbInit  = 1 << (lzmaProbBits - 1)
	lzmaTopValue  = 1 << 24
	lzmaMoveBits  = 5
	lzmaNumStates = 12
	lzmaPosMax    = 1 << 4
	lzmaEndPosIdx = 14
	lzmaFullDist  = 1 << (lzmaEndPosIdx >> 1)
	lzmaAlignBits = 4
	lzmaMatchMin  = 2
)

type rangeDec struct {
	src   []byte
	pos   int
	rng   uint32
	code  uint32
	trunc bool
}

func (r *rangeDec) byte() byte {
	if r.pos >= len(r.src) {
		r.trunc = true
		return 0
	}
	b := r.src[r.pos]
	r.pos++
	return b
}

func (r *rangeDec) init() error {
	r.rng = 0xFFFFFFFF
	if r.byte() != 0 {
		return errLZMA
	}
	for i := 0; i < 4; i++ {
		r.code = r.code<<8 | uint32(r.byte())
	}
	if r.code == r.rng {
		return errLZMA
	}
	return nil
}

func (r *rangeDec) normalize() {
	if r.rng < lzmaTopValue {
		r.rng <<= 8
		r.code = r.code<<8 | uint32(r.byte())
	}
}

func (r *rangeDec) direct(n int) uint32 {
	var res uint32
	for ; n > 0; n-- {
		r.rng >>= 1
		r.code -= r.rng
		t := 0 - (r.code >> 31)
		r.code += r.rng & t
		res = res<<1 + t + 1
		r.normalize()
	}
	return res
}

func (r *rangeDec) bit(p *uint16) uint32 {
	v := uint32(*p)
	bound := (r.rng >> lzmaProbBits) * v
	var sym uint32
	if r.code < bound {
		v += (1<<lzmaProbBits - v) >> lzmaMoveBits
		r.rng = bound
	} else {
		v -= v >> lzmaMoveBits
		r.code -= bound
		r.rng -= bound
		sym = 1
	}
	*p = uint16(v)
	r.normalize()
	return sym
}

func newProbs(n int) []uint16 {
	p := make([]uint16, n)
	for i := range p {
		p[i] = lzmaProbInit
	}
	return p
}

func bitTree(r *rangeDec, probs []uint16, bits int) uint32 {
	m := uint32(1)
	for i := 0; i < bits; i++ {
		m = m<<1 + r.bit(&probs[m])
	}
	return m - (1 << bits)
}

func bitTreeReverse(r *rangeDec, probs []uint16, bits int) uint32 {
	m := uint32(1)
	var sym uint32
	for i := 0; i < bits; i++ {
		b := r.bit(&probs[m])
		m = m<<1 + b
		sym |= b << i
	}
	return sym
}

type lenDec struct {
	choice, choice2 uint16
	low, mid        [lzmaPosMax][]uint16
	high            []uint16
}

func newLenDec() *lenDec {
	d := &lenDec{choice: lzmaProbInit, choice2: lzmaProbInit, high: newProbs(1 << 8)}
	for i := range d.low {
		d.low[i] = newProbs(1 << 3)
		d.mid[i] = newProbs(1 << 3)
	}
	return d
}

func (d *lenDec) decode(r *rangeDec, posState uint32) uint32 {
	if r.bit(&d.choice) == 0 {
		return bitTree(r, d.low[posState], 3)
	}
	if r.bit(&d.choice2) == 0 {
		return 8 + bitTree(r, d.mid[posState], 3)
	}
	return 16 + bitTree(r, d.high, 8)
}

// lzmaDecode decodes raw LZMA1 data with the given properties byte. When
// size >= 0 it stops after size bytes; otherwise it runs to the end marker
// or the end of the input.
func lzmaDecode(props byte, src []byte, size int64) ([]byte, error) {
	if props >= 9*5*5 {
		return nil, errors.New("lzma: bad properties")
	}
	lc := uint32(props % 9)
	p := props / 9
	lp := uint32(p % 5)
	pb := uint32(p / 5)

	r := &rangeDec{src: src}
	if err := r.init(); err != nil {
		return nil, err
	}
	if size > maxUnityAlloc {
		return nil, errLZMA
	}
	var out []byte
	if size >= 0 {
		out = make([]byte, 0, size)
	}
	literal := newProbs(0x300 << (lc + lp))
	posSlot := make([][]uint16, 4)
	for i := range posSlot {
		posSlot[i] = newProbs(1 << 6)
	}
	posDecoders := newProbs(1 + lzmaFullDist - lzmaEndPosIdx)
	align := newProbs(1 << lzmaAlignBits)
	isMatch := newProbs(lzmaNumStates << 4)
	isRep := newProbs(lzmaNumStates)
	isRepG0 := newProbs(lzmaNumStates)
	isRepG1 := newProbs(lzmaNumStates)
	isRepG2 := newProbs(lzmaNumStates)
	isRep0Long := newProbs(lzmaNumStates << 4)
	lenD, repLenD := newLenDec(), newLenDec()

	var rep0, rep1, rep2, rep3 uint32
	state := uint32(0)
	pbMask, lpMask := uint32(1)<<pb-1, uint32(1)<<lp-1

	for {
		if size >= 0 && int64(len(out)) >= size {
			break
		}
		if size < 0 && r.pos >= len(r.src) && r.trunc {
			break
		}
		if r.trunc {
			return nil, errors.New("lzma: unexpected end of data")
		}
		posState := uint32(len(out)) & pbMask
		if r.bit(&isMatch[state<<4+posState]) == 0 {
			var prev uint32
			if len(out) > 0 {
				prev = uint32(out[len(out)-1])
			}
			litState := ((uint32(len(out)) & lpMask) << lc) + (prev >> (8 - lc))
			probs := literal[0x300*litState:]
			sym := uint32(1)
			if state >= 7 {
				if int(rep0) >= len(out) {
					return nil, errLZMA
				}
				matchByte := uint32(out[len(out)-int(rep0)-1])
				for sym < 0x100 {
					matchBit := (matchByte >> 7) & 1
					matchByte <<= 1
					b := r.bit(&probs[((1+matchBit)<<8)+sym])
					sym = sym<<1 | b
					if matchBit != b {
						break
					}
				}
			}
			for sym < 0x100 {
				sym = sym<<1 | r.bit(&probs[sym])
			}
			if len(out) >= maxUnityAlloc {
				return nil, errLZMA
			}
			out = append(out, byte(sym))
			switch {
			case state < 4:
				state = 0
			case state < 10:
				state -= 3
			default:
				state -= 6
			}
			continue
		}
		var length uint32
		if r.bit(&isRep[state]) != 0 {
			if len(out) == 0 {
				return nil, errLZMA
			}
			if r.bit(&isRepG0[state]) == 0 {
				if r.bit(&isRep0Long[state<<4+posState]) == 0 {
					if state < 7 {
						state = 9
					} else {
						state = 11
					}
					if len(out) >= maxUnityAlloc {
						return nil, errLZMA
					}
					out = append(out, out[len(out)-int(rep0)-1])
					continue
				}
			} else {
				var dist uint32
				if r.bit(&isRepG1[state]) == 0 {
					dist = rep1
				} else {
					if r.bit(&isRepG2[state]) == 0 {
						dist = rep2
					} else {
						dist = rep3
						rep3 = rep2
					}
					rep2 = rep1
				}
				rep1 = rep0
				rep0 = dist
			}
			length = repLenD.decode(r, posState)
			if state < 7 {
				state = 8
			} else {
				state = 11
			}
		} else {
			rep3, rep2, rep1 = rep2, rep1, rep0
			length = lenD.decode(r, posState)
			if state < 7 {
				state = 7
			} else {
				state = 10
			}
			lenState := length
			if lenState > 3 {
				lenState = 3
			}
			slot := bitTree(r, posSlot[lenState], 6)
			if slot < 4 {
				rep0 = slot
			} else {
				numDirect := int(slot>>1) - 1
				dist := (2 | (slot & 1)) << numDirect
				if slot < lzmaEndPosIdx {
					dist += bitTreeReverse(r, posDecoders[dist-slot:], numDirect)
				} else {
					dist += r.direct(numDirect-lzmaAlignBits) << lzmaAlignBits
					dist += bitTreeReverse(r, align, lzmaAlignBits)
				}
				rep0 = dist
			}
			if rep0 == 0xFFFFFFFF {
				break // end marker
			}
			if int(rep0) >= len(out) {
				return nil, errLZMA
			}
		}
		n := int(length + lzmaMatchMin)
		if (size >= 0 && int64(len(out)+n) > size) || len(out)+n > maxUnityAlloc {
			return nil, errLZMA
		}
		start := len(out) - int(rep0) - 1
		for k := 0; k < n; k++ {
			out = append(out, out[start+k])
		}
	}
	if r.trunc && size >= 0 {
		return nil, errors.New("lzma: unexpected end of data")
	}
	return out, nil
}
