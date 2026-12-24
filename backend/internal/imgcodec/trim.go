package imgcodec

import (
	"errors"
	"image"
	"image/draw"
)

// Trim cuts off the border that is more transparent than minAlpha.
func Trim(img *image.NRGBA, minAlpha uint8) (*image.NRGBA, error) {
	var box image.Rectangle
	for y := range img.Rect.Dy() {
		for x := range img.Rect.Dx() {
			if img.Pix[y*img.Stride+x*4+3] >= minAlpha {
				box = box.Union(image.Rect(x, y, x+1, y+1))
			}
		}
	}
	if box.Empty() {
		return nil, errors.New("the picture is empty")
	}
	dst := image.NewNRGBA(image.Rect(0, 0, box.Dx(), box.Dy()))
	draw.Draw(dst, dst.Rect, img, box.Min, draw.Src)
	return dst, nil
}
