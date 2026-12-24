package imgcodec

import (
	"bytes"
	"image"
	"image/color"
	"testing"

	"github.com/gen2brain/webp"
)

func TestEncodeWebPLossy(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 64, 48))
	for y := range 48 {
		for x := range 64 {
			img.SetNRGBA(x, y, color.NRGBA{uint8(x * 4), uint8(y * 5), 90, 255})
		}
	}
	img.SetNRGBA(0, 0, color.NRGBA{})
	b, err := EncodeWebPLossy(img)
	if err != nil {
		t.Fatal(err)
	}
	got, err := webp.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	if got.Bounds() != img.Bounds() {
		t.Fatalf("size %v", got.Bounds())
	}
	if _, _, _, a := got.At(0, 0).RGBA(); a != 0 {
		t.Errorf("the transparent pixel has alpha %d", a)
	}
	near := func(a, b uint8) bool { return max(a, b)-min(a, b) < 16 }
	w, g := img.NRGBAAt(40, 30), color.NRGBAModel.Convert(got.At(40, 30)).(color.NRGBA)
	if !near(w.R, g.R) || !near(w.G, g.G) || !near(w.B, g.B) || g.A != 255 {
		t.Errorf("pixel is %v, want about %v", g, w)
	}
}
