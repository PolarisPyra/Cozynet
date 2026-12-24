package imgcodec

import (
	"bytes"
	"image"

	"github.com/gen2brain/webp"
)

// EncodeWebPLossy writes img as a lossy WebP with quality 85, like ARTEMiS.
// For the large pictures (cards, jackets): a tenth of the size of EncodeWebP.
// Method 2 is more than twice as fast as the default 4, for 2% larger files.
func EncodeWebPLossy(img *image.NRGBA) ([]byte, error) {
	var b bytes.Buffer
	err := webp.Encode(&b, img, webp.Options{Quality: 85, Method: 2})
	return b.Bytes(), err
}
