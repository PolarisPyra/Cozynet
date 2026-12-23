package unity

import (
	"encoding/binary"
	"fmt"
	"image"

	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
)

// Texture formats (UnityPy TextureFormat) the Go reader decodes.
const (
	tfAlpha8   = 1
	tfARGB4444 = 2
	tfRGB24    = 3
	tfRGBA32   = 4
	tfARGB32   = 5
	tfRGB565   = 7
	tfBGR24    = 8
	tfDXT1     = 10
	tfDXT3     = 11
	tfDXT5     = 12
	tfRGBA4444 = 13
	tfBGRA32   = 14
	tfBC7      = 25
	tfBC4      = 26
	tfBC5      = 27
	tfR8       = 63
)

const buildTargetSwitch = 38

// Helpers for the dictionaries Object.Read returns.

func field(m map[string]any, key string) any {
	v, ok := m[key]
	if !ok {
		fail("missing field %s", key)
	}
	return v
}

func fInt(m map[string]any, key string) int64 {
	switch v := field(m, key).(type) {
	case int64:
		return v
	case uint64:
		return int64(v)
	case bool:
		if v {
			return 1
		}
		return 0
	}
	fail("field %s is not an integer", key)
	return 0
}

func fFloat(m map[string]any, key string) float64 {
	switch v := field(m, key).(type) {
	case float64:
		return v
	case int64:
		return float64(v)
	}
	fail("field %s is not a number", key)
	return 0
}

func fString(m map[string]any, key string) string {
	if v, ok := field(m, key).(string); ok {
		return v
	}
	fail("field %s is not a string", key)
	return ""
}

func fMap(m map[string]any, key string) map[string]any {
	if v, ok := field(m, key).(map[string]any); ok {
		return v
	}
	fail("field %s is not a structure", key)
	return nil
}

func fList(m map[string]any, key string) []any {
	switch v := field(m, key).(type) {
	case []any:
		return v
	case []byte:
		out := make([]any, len(v))
		for i, b := range v {
			out[i] = int64(b)
		}
		return out
	}
	fail("field %s is not a list", key)
	return nil
}

func fBytes(m map[string]any, key string) []byte {
	switch v := field(m, key).(type) {
	case []byte:
		return v
	case []any:
		b := make([]byte, len(v))
		for i, x := range v {
			n, ok := x.(int64)
			if !ok {
				fail("field %s is not a byte array", key)
			}
			b[i] = byte(n)
		}
		return b
	}
	fail("field %s is not a byte array", key)
	return nil
}

// pptr is a PPtr's file and path id.
type pptr struct{ fileID, pathID int64 }

func fPPtr(m map[string]any, key string) pptr {
	p := fMap(m, key)
	return pptr{fInt(p, "m_FileID"), fInt(p, "m_PathID")}
}

// textureImage is Texture2DConverter.get_image_from_texture2d.
func textureImage(o *Object, flip bool) (*pimage, error) {
	if o.ClassID != ClassTexture2D {
		return nil, fmt.Errorf("object %d is class %d, not a Texture2D", o.PathID, o.ClassID)
	}
	v, err := o.Read()
	if err != nil {
		return nil, err
	}
	var im *pimage
	err = func() (err error) {
		defer catch(&err)
		data := fBytes(v, "image data")
		if len(data) == 0 {
			sd, ok := v["m_StreamData"].(map[string]any)
			if !ok {
				return fmt.Errorf("no image data found")
			}
			data, err = o.File.resourceData(fString(sd, "path"), fInt(sd, "offset"), fInt(sd, "size"))
			if err != nil {
				return err
			}
		}
		if o.File.platform == buildTargetSwitch {
			if blob, ok := v["m_PlatformBlob"]; ok {
				b := fBytes(map[string]any{"b": blob}, "b")
				if len(b) >= 12 && binary.LittleEndian.Uint32(b[8:12]) > 0 {
					return fmt.Errorf("Switch-swizzled textures are not supported")
				}
			}
		}
		im, err = parseImageData(data, int(fInt(v, "m_Width")), int(fInt(v, "m_Height")), int(fInt(v, "m_TextureFormat")), flip)
		return err
	}()
	if err != nil {
		return nil, fmt.Errorf("Texture2D %d: %w", o.PathID, err)
	}
	return im, nil
}

// TextureImage decodes a Texture2D the way UnityPy's Texture2D.image does
// (rows flipped so the top of the picture comes first).
func TextureImage(o *Object) (*image.NRGBA, error) {
	im, err := textureImage(o, true)
	if err != nil {
		return nil, err
	}
	return im.NRGBA(), nil
}

// parseImageData is Texture2DConverter.parse_image_data for the formats in
// CONV_TABLE that the readers can meet (uncompressed and BCn).
func parseImageData(data []byte, width, height, format int, flip bool) (im *pimage, err error) {
	defer catch(&err)
	if width == 0 || height == 0 {
		return newPImage(modeRGBA, 0, 0), nil
	}
	if len(data) == 0 {
		return nil, fmt.Errorf("Texture2D has no image data")
	}
	ow, oh := width, height
	bc := 0
	switch format {
	case tfDXT1:
		bc = 1
	case tfDXT3:
		bc = 2
	case tfDXT5:
		bc = 3
	case tfBC4:
		bc = 4
	case tfBC5:
		bc = 5
	case tfBC7:
		bc = 7
	}
	if bc != 0 {
		width = (width + 3) &^ 3
		height = (height + 3) &^ 3
	}
	if width < 0 || height < 0 {
		return nil, fmt.Errorf("bad texture size %dx%d", ow, oh)
	}
	if bc != 0 {
		mode := modeRGBA
		switch bc {
		case 4:
			mode = modeL
		case 5:
			mode = modeRGB
		}
		im = newPImage(mode, width, height)
		n := &image.NRGBA{Pix: im.pix, Stride: width * 4, Rect: image.Rect(0, 0, width, height)}
		if err := imgcodec.DecodeBC(n, data, bc); err != nil {
			return nil, err
		}
	} else {
		im, err = unpackRaw(data, width, height, format)
		if err != nil {
			return nil, err
		}
	}
	if ow != width || oh != height {
		im = im.crop(0, 0, float64(ow), float64(oh))
	}
	if flip {
		im = im.flipTopBottom()
	}
	return im, nil
}

// unpackRaw is Image.frombytes(mode, size, data, "raw", rawmode) plus the
// channel swaps of CONV_TABLE.
func unpackRaw(data []byte, w, h, format int) (*pimage, error) {
	bpp := 0
	mode := modeRGBA
	switch format {
	case tfAlpha8, tfR8:
		bpp = 1
	case tfARGB4444, tfRGBA4444, tfRGB565:
		bpp = 2
	case tfRGB24, tfBGR24:
		bpp = 3
	case tfRGBA32, tfARGB32, tfBGRA32:
		bpp = 4
	default:
		return nil, fmt.Errorf("texture format %d is not supported by the Go reader", format)
	}
	switch format {
	case tfRGB24, tfBGR24, tfRGB565, tfR8:
		mode = modeRGB
	}
	if len(data) < w*h*bpp {
		return nil, fmt.Errorf("not enough image data")
	}
	im := newPImage(mode, w, h)
	for i := 0; i < w*h; i++ {
		in := data[i*bpp : i*bpp+bpp]
		out := im.pix[i*4 : i*4+4]
		switch format {
		case tfAlpha8:
			out[3] = in[0]
		case tfR8:
			out[0], out[3] = in[0], 255
		case tfRGB24:
			out[0], out[1], out[2], out[3] = in[0], in[1], in[2], 255
		case tfBGR24:
			out[0], out[1], out[2], out[3] = in[2], in[1], in[0], 255
		case tfRGBA32:
			copy(out, in)
		case tfARGB32:
			out[0], out[1], out[2], out[3] = in[1], in[2], in[3], in[0]
		case tfBGRA32:
			out[0], out[1], out[2], out[3] = in[2], in[1], in[0], in[3]
		case tfRGB565:
			p := int(in[0]) | int(in[1])<<8
			out[0] = byte(((p >> 11) & 31) * 255 / 31)
			out[1] = byte(((p >> 5) & 63) * 255 / 63)
			out[2] = byte((p & 31) * 255 / 31)
			out[3] = 255
		case tfARGB4444, tfRGBA4444:
			p := int(in[0]) | int(in[1])<<8
			c := [4]byte{byte((p & 15) * 17), byte(((p >> 4) & 15) * 17), byte(((p >> 8) & 15) * 17), byte(((p >> 12) & 15) * 17)}
			if format == tfARGB4444 {
				out[0], out[1], out[2], out[3] = c[2], c[1], c[0], c[3]
			} else {
				out[0], out[1], out[2], out[3] = c[3], c[2], c[1], c[0]
			}
		}
	}
	return im, nil
}
