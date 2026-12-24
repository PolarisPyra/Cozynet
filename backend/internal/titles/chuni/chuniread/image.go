package chuniread

import (
	"bytes"
	"errors"
	"image"
	"image/draw"
	_ "image/gif" // Image.open formats
	_ "image/jpeg"
	_ "image/png"
	"math"
	"os"

	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
)

// errWebPSource is returned for WebP inputs, which the stdlib cannot decode.
var errWebPSource = errors.New("cannot decode WebP images")

func isWebP(b []byte) bool {
	return len(b) >= 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP"
}

// decodeImage is Image.open + load for DDS, PNG, JPEG and GIF data.
func decodeImage(b []byte) (*image.NRGBA, error) {
	if bytes.HasPrefix(b, []byte("DDS ")) {
		return decodeDDS(b)
	}
	if isWebP(b) {
		return nil, errWebPSource
	}
	src, _, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	if n, ok := src.(*image.NRGBA); ok && n.Rect.Min == (image.Point{}) {
		return n, nil
	}
	r := src.Bounds()
	dst := image.NewNRGBA(image.Rect(0, 0, r.Dx(), r.Dy()))
	draw.Draw(dst, dst.Rect, src, r.Min, draw.Src)
	return dst, nil
}

// convertImage is the body of copy_image: open src, optionally resize it by
// resizePercent (0 = no resize) and save it as WebP at dst.
func convertImage(src, dst string, resizePercent float64) error {
	b, err := os.ReadFile(src)
	if err != nil {
		return err
	}
	if isWebP(b) && resizePercent == 0 {
		// Pillow re-encoded the WebP; without a decoder the file is
		// copied as it is.
		return imgcodec.Save(dst, b)
	}
	img, err := decodeImage(b)
	if err != nil {
		return err
	}
	if resizePercent != 0 {
		w := int(float64(img.Rect.Dx()) * resizePercent)
		h := int(float64(img.Rect.Dy()) * resizePercent)
		if img, err = resizeBicubic(img, w, h); err != nil {
			return err
		}
	}
	return saveWebP(img, dst)
}

func saveWebP(img *image.NRGBA, dst string) error {
	out, err := encodeWebP(img)
	if err != nil {
		return err
	}
	return imgcodec.Save(dst, out)
}

// cropTop is img.crop((0, 0, width, height)); area outside the source is
// transparent black, as in Pillow.
func cropTop(img *image.NRGBA, width, height int) *image.NRGBA {
	dst := image.NewNRGBA(image.Rect(0, 0, width, height))
	draw.Draw(dst, dst.Rect, img, image.Point{}, draw.Src)
	return dst
}

// resizeBicubic is Pillow's Image.resize with the default BICUBIC filter:
// RGBA is premultiplied ("RGBa"), resampled horizontally then vertically
// with 8-bit fixed-point coefficients, and unpremultiplied again.
func resizeBicubic(img *image.NRGBA, w, h int) (*image.NRGBA, error) {
	if w <= 0 || h <= 0 {
		return nil, errors.New("height and width must be > 0")
	}
	sw, sh := img.Rect.Dx(), img.Rect.Dy()
	src := make([]uint8, sw*sh*4)
	for y := 0; y < sh; y++ {
		for x := 0; x < sw; x++ {
			p := img.Pix[y*img.Stride+x*4:]
			o := (y*sw + x) * 4
			a := uint32(p[3])
			src[o] = muldiv255(uint32(p[0]), a)
			src[o+1] = muldiv255(uint32(p[1]), a)
			src[o+2] = muldiv255(uint32(p[2]), a)
			src[o+3] = p[3]
		}
	}
	cur, cw := src, sw
	if w != sw {
		cur = resamplePass(cur, sw, sh, w, true)
		cw = w
	}
	if h != sh {
		cur = resamplePass(cur, cw, sh, h, false)
	}
	out := image.NewNRGBA(image.Rect(0, 0, w, h))
	for i := 0; i < w*h; i++ {
		p := cur[i*4:]
		q := out.Pix[i*4:]
		a := p[3]
		if a == 255 || a == 0 {
			q[0], q[1], q[2] = p[0], p[1], p[2]
		} else {
			q[0] = clip8i(255 * int(p[0]) / int(a))
			q[1] = clip8i(255 * int(p[1]) / int(a))
			q[2] = clip8i(255 * int(p[2]) / int(a))
		}
		q[3] = a
	}
	return out, nil
}

func muldiv255(a, b uint32) uint8 {
	t := a*b + 128
	return uint8(((t >> 8) + t) >> 8)
}

func clip8i(v int) uint8 {
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return uint8(v)
}

func bicubicFilter(x float64) float64 {
	const a = -0.5
	if x < 0 {
		x = -x
	}
	if x < 1 {
		return ((a+2)*x-(a+3))*x*x + 1
	}
	if x < 2 {
		return (((x-5)*x+8)*x - 4) * a
	}
	return 0
}

const precisionBits = 32 - 8 - 2

// resampleCoeffs is Pillow's precompute_coeffs + normalize_coeffs_8bpc.
func resampleCoeffs(inSize, outSize int) (bounds []int, kk []int32, ksize int) {
	scale := float64(inSize) / float64(outSize)
	filterscale := math.Max(scale, 1)
	support := 2 * filterscale
	ksize = int(math.Ceil(support))*2 + 1
	bounds = make([]int, outSize*2)
	kk = make([]int32, outSize*ksize)
	pre := make([]float64, ksize)
	for xx := 0; xx < outSize; xx++ {
		center := (float64(xx) + 0.5) * scale
		ss := 1 / filterscale
		xmin := int(center - support + 0.5)
		if xmin < 0 {
			xmin = 0
		}
		xmax := int(center + support + 0.5)
		if xmax > inSize {
			xmax = inSize
		}
		xmax -= xmin
		ww := 0.0
		for x := 0; x < xmax; x++ {
			v := bicubicFilter((float64(x+xmin) - center + 0.5) * ss)
			pre[x] = v
			ww += v
		}
		for x := 0; x < ksize; x++ {
			k := 0.0
			if x < xmax && ww != 0 {
				k = pre[x] / ww
			}
			if k < 0 {
				kk[xx*ksize+x] = int32(-0.5 + k*(1<<precisionBits))
			} else {
				kk[xx*ksize+x] = int32(0.5 + k*(1<<precisionBits))
			}
		}
		bounds[xx*2] = xmin
		bounds[xx*2+1] = xmax
	}
	return bounds, kk, ksize
}

func clip8(v int64) uint8 {
	if v >= 1<<precisionBits<<8 {
		return 255
	}
	if v <= 0 {
		return 0
	}
	return uint8(v >> precisionBits)
}

// resamplePass resizes 4-channel pixels along one axis.
func resamplePass(src []uint8, w, h, out int, horizontal bool) []uint8 {
	inSize := h
	if horizontal {
		inSize = w
	}
	bounds, kk, ksize := resampleCoeffs(inSize, out)
	var dst []uint8
	if horizontal {
		dst = make([]uint8, out*h*4)
		for y := 0; y < h; y++ {
			for xx := 0; xx < out; xx++ {
				xmin, xmax := bounds[xx*2], bounds[xx*2+1]
				k := kk[xx*ksize:]
				for c := 0; c < 4; c++ {
					ss := int64(1) << (precisionBits - 1)
					for x := 0; x < xmax; x++ {
						ss += int64(src[(y*w+x+xmin)*4+c]) * int64(k[x])
					}
					dst[(y*out+xx)*4+c] = clip8(ss)
				}
			}
		}
		return dst
	}
	dst = make([]uint8, w*out*4)
	for yy := 0; yy < out; yy++ {
		ymin, ymax := bounds[yy*2], bounds[yy*2+1]
		k := kk[yy*ksize:]
		for x := 0; x < w; x++ {
			for c := 0; c < 4; c++ {
				ss := int64(1) << (precisionBits - 1)
				for y := 0; y < ymax; y++ {
					ss += int64(src[((y+ymin)*w+x)*4+c]) * int64(k[y])
				}
				dst[(yy*w+x)*4+c] = clip8(ss)
			}
		}
	}
	return dst
}
