package unity

import "errors"

var errLZ4 = errors.New("lz4: corrupt block")

// lz4Block decompresses one raw LZ4 block into exactly size bytes.
func lz4Block(src []byte, size int) ([]byte, error) {
	if size < 0 || size > maxUnityAlloc {
		return nil, errLZ4
	}
	dst := make([]byte, 0, size)
	i := 0
	for i < len(src) {
		token := src[i]
		i++
		lit := int(token >> 4)
		if lit == 15 {
			for {
				if i >= len(src) {
					return nil, errLZ4
				}
				b := src[i]
				i++
				lit += int(b)
				if b != 255 {
					break
				}
			}
		}
		if i+lit > len(src) || len(dst)+lit > size {
			return nil, errLZ4
		}
		dst = append(dst, src[i:i+lit]...)
		i += lit
		if i == len(src) {
			break // last sequence has literals only
		}
		if i+2 > len(src) {
			return nil, errLZ4
		}
		off := int(src[i]) | int(src[i+1])<<8
		i += 2
		if off == 0 || off > len(dst) {
			return nil, errLZ4
		}
		ml := int(token & 15)
		if ml == 15 {
			for {
				if i >= len(src) {
					return nil, errLZ4
				}
				b := src[i]
				i++
				ml += int(b)
				if b != 255 {
					break
				}
			}
		}
		ml += 4
		if len(dst)+ml > size {
			return nil, errLZ4
		}
		p := len(dst) - off
		for k := 0; k < ml; k++ {
			dst = append(dst, dst[p+k])
		}
	}
	if len(dst) != size {
		return nil, errors.New("lz4: decompressed size mismatch")
	}
	return dst, nil
}
