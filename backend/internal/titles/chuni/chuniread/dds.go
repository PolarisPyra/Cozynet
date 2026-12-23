package chuniread

import (
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"math/bits"

	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
)

// decodeDDS decodes the top mip level of a DirectDraw Surface the way
// Pillow's DdsImagePlugin does for the formats the game data uses: BC1-BC5
// (DXT1/DXT3/DXT5/ATI1/ATI2, also through a DX10 header) and uncompressed
// RGB(A)/luminance bit masks. BC6H/BC7 and other DXGI formats are rejected.
func decodeDDS(b []byte) (*image.NRGBA, error) {
	le := binary.LittleEndian
	if len(b) < 128 || string(b[:4]) != "DDS " {
		return nil, errors.New("not a DDS file")
	}
	if le.Uint32(b[4:]) != 124 {
		return nil, fmt.Errorf("unsupported header size %d", le.Uint32(b[4:]))
	}
	height := int(le.Uint32(b[12:]))
	width := int(le.Uint32(b[16:]))
	if width <= 0 || height <= 0 || width > 1<<15 || height > 1<<15 {
		return nil, fmt.Errorf("unsupported DDS size %dx%d", width, height)
	}
	pfFlags := le.Uint32(b[80:])
	fourCC := string(b[84:88])
	bitCount := int(le.Uint32(b[88:]))
	masks := [4]uint32{le.Uint32(b[92:]), le.Uint32(b[96:]), le.Uint32(b[100:]), le.Uint32(b[104:])}
	data := b[128:]
	img := image.NewNRGBA(image.Rect(0, 0, width, height))

	const (
		ddpfAlphaPixels = 0x1
		ddpfFourCC      = 0x4
		ddpfRGB         = 0x40
		ddpfLuminance   = 0x20000
	)
	if pfFlags&ddpfFourCC != 0 {
		bc := 0
		switch fourCC {
		case "DXT1":
			bc = 1
		case "DXT2", "DXT3":
			bc = 2
		case "DXT4", "DXT5":
			bc = 3
		case "ATI1", "BC4U":
			bc = 4
		case "ATI2", "BC5U":
			bc = 5
		case "DX10":
			if len(data) < 20 {
				return nil, errors.New("truncated DX10 header")
			}
			dxgi := le.Uint32(data)
			data = data[20:]
			switch dxgi {
			case 70, 71, 72: // BC1_TYPELESS/UNORM/UNORM_SRGB
				bc = 1
			case 73, 74, 75:
				bc = 2
			case 76, 77, 78:
				bc = 3
			case 79, 80:
				bc = 4
			case 82, 83:
				bc = 5
			case 27, 28, 29: // R8G8B8A8
				return img, decodeMasked(img, data, 32, [4]uint32{0xff, 0xff00, 0xff0000, 0xff000000}, true, false)
			case 87, 91: // B8G8R8A8
				return img, decodeMasked(img, data, 32, [4]uint32{0xff0000, 0xff00, 0xff, 0xff000000}, true, false)
			case 88, 93: // B8G8R8X8
				return img, decodeMasked(img, data, 32, [4]uint32{0xff0000, 0xff00, 0xff, 0}, false, false)
			default:
				return nil, fmt.Errorf("unsupported DXGI format %d", dxgi)
			}
		default:
			return nil, fmt.Errorf("unsupported FourCC %q", fourCC)
		}
		return img, decodeBC(img, data, bc)
	}
	switch {
	case pfFlags&ddpfRGB != 0:
		return img, decodeMasked(img, data, bitCount, masks, pfFlags&ddpfAlphaPixels != 0 && masks[3] != 0, false)
	case pfFlags&ddpfLuminance != 0:
		// Pillow ignores the masks here: 8 bits are L, 16 bits with
		// alpha are L then A.
		switch {
		case bitCount == 8:
			return img, decodeMasked(img, data, 8, [4]uint32{0xff}, false, true)
		case bitCount == 16 && pfFlags&ddpfAlphaPixels != 0:
			return img, decodeMasked(img, data, 16, [4]uint32{0xff, 0, 0, 0xff00}, true, true)
		}
		return nil, fmt.Errorf("unsupported luminance bit count %d", bitCount)
	}
	return nil, fmt.Errorf("unsupported DDS pixel format flags %#x", pfFlags)
}

// decodeMasked reads uncompressed pixels of bitCount bits using channel bit
// masks (R, G, B, A); luminance images take R from the first mask.
func decodeMasked(img *image.NRGBA, data []byte, bitCount int, masks [4]uint32, hasAlpha, luminance bool) error {
	if bitCount%8 != 0 || bitCount < 8 || bitCount > 32 {
		return fmt.Errorf("unsupported DDS bit count %d", bitCount)
	}
	bpp := bitCount / 8
	w, h := img.Rect.Dx(), img.Rect.Dy()
	if len(data) < w*h*bpp {
		return errors.New("image file is truncated")
	}
	extract := func(px, mask uint32) uint8 {
		if mask == 0 {
			return 0
		}
		shift := bits.TrailingZeros32(mask)
		n := bits.OnesCount32(mask)
		v := (px & mask) >> shift
		if n == 8 {
			return uint8(v)
		}
		maxv := uint32(1)<<n - 1
		return uint8((uint64(v)*255 + uint64(maxv)/2) / uint64(maxv))
	}
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			o := (y*w + x) * bpp
			var px uint32
			for i := 0; i < bpp; i++ {
				px |= uint32(data[o+i]) << (8 * i)
			}
			p := img.Pix[y*img.Stride+x*4:]
			if luminance {
				l := extract(px, masks[0])
				p[0], p[1], p[2] = l, l, l
			} else {
				p[0], p[1], p[2] = extract(px, masks[0]), extract(px, masks[1]), extract(px, masks[2])
			}
			p[3] = 255
			if hasAlpha {
				p[3] = extract(px, masks[3])
			}
		}
	}
	return nil
}
func decodeBC(img *image.NRGBA, data []byte, bc int) error {
	return imgcodec.DecodeBC(img, data, bc)
}
