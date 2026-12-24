package ongeki

import "image"

// unpackUserPlate returns the picture of a nameplate texture. The game does not
// store its colours as RGB: red is the alpha, green the brightness (Y), and
// blue the colour in half the width, Cb in the left half and Cr in the right
// one. ARTEMiS saves the texture as it is.
func unpackUserPlate(src *image.NRGBA) *image.NRGBA {
	w, h := src.Rect.Dx(), src.Rect.Dy()
	dst := image.NewNRGBA(image.Rect(0, 0, w, h))
	half := w / 2
	for y := range h {
		row := src.Pix[y*src.Stride:]
		// chroma is the value for column x, between the two nearest samples.
		chroma := func(start, x int) float64 {
			at := max((float64(x)+0.5)/2-0.5, 0)
			i := min(int(at), half-1)
			j := min(i+1, half-1)
			a, b := float64(row[(start+i)*4+2]), float64(row[(start+j)*4+2])
			return a + (b-a)*(at-float64(i)) - 128
		}
		for x := range w {
			luma, cb, cr := float64(row[x*4+1]), chroma(0, x), chroma(half, x)
			p := dst.Pix[y*dst.Stride+x*4:]
			p[0] = clamp8(luma + 1.402*cr)
			p[1] = clamp8(luma - 0.344136*cb - 0.714136*cr)
			p[2] = clamp8(luma + 1.772*cb)
			p[3] = row[x*4]
		}
	}
	return dst
}

func clamp8(v float64) uint8 { return uint8(min(max(v+0.5, 0), 255)) }
