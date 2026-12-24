package unreal

import (
	"fmt"
	"image"

	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
)

// Bulk data flags: the bytes are elsewhere, or compressed.
const bulkElsewhere = 0x1 | 0x2 | 0x100

// Texture decodes the texture at path (without extension) in full size.
func (g *Game) Texture(path string) (*image.NRGBA, error) {
	t, err := g.open(path)
	if err != nil {
		return nil, err
	}
	img, err := t.texture()
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return img, nil
}

func (t *table) texture() (*image.NRGBA, error) {
	t.properties()
	t.guid()
	t.skip(4)     // what was left out when cooking
	t.skip(4 + 8) // cooked, name of the pixel format
	t.skip(8)     // where the next format starts
	w, h := t.i32(), t.i32()
	t.skip(4) // slices
	format := t.str()
	t.skip(4) // first mip
	mips := t.i32()
	t.skip(4) // cooked
	flags := t.u32()
	t.skip(4)
	size := t.i32()
	t.skip(8) // offset
	data := t.take(size)
	switch {
	case t.err != nil:
		return nil, t.err
	case mips < 1 || w < 1 || h < 1 || w > 8192 || h > 8192:
		return nil, fmt.Errorf("bad texture of %dx%d with %d mips", w, h, mips)
	case flags&bulkElsewhere != 0:
		return nil, fmt.Errorf("bulk data with flags %#x is not supported", flags)
	}
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	bc := map[string]int{"PF_DXT1": 1, "PF_DXT3": 2, "PF_DXT5": 3, "PF_BC7": 7}[format]
	switch {
	case bc != 0:
		return img, imgcodec.DecodeBC(img, data, bc)
	case format == "PF_B8G8R8A8" && len(data) >= len(img.Pix):
		for i := 0; i < len(img.Pix); i += 4 {
			img.Pix[i], img.Pix[i+1], img.Pix[i+2], img.Pix[i+3] = data[i+2], data[i+1], data[i], data[i+3]
		}
		return img, nil
	}
	return nil, fmt.Errorf("pixel format %s of %d bytes is not supported", format, len(data))
}
