package ongeki

import (
	"image"
	"image/color"
	"testing"
)

func TestUnpackUserPlate(t *testing.T) {
	// 4 pixels: brightness, then two Cb and two Cr samples in blue.
	src := image.NewNRGBA(image.Rect(0, 0, 4, 1))
	for x, p := range []color.NRGBA{{255, 76, 85, 255}, {255, 76, 85, 255}, {0, 76, 255, 255}, {128, 76, 255, 255}} {
		src.SetNRGBA(x, 0, p)
	}
	got := unpackUserPlate(src)
	for x, alpha := range []uint8{255, 255, 0, 128} {
		// Y 76, Cb 85, Cr 255 is pure red.
		if p := got.NRGBAAt(x, 0); p.R < 253 || p.G > 2 || p.B > 2 || p.A != alpha {
			t.Errorf("pixel %d is %v", x, p)
		}
	}
}
