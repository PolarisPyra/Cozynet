package chuniread

import (
	"image"

	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
)

// encodeWebP writes img as a lossless WebP (VP8L) file; see imgcodec.EncodeWebP.
func encodeWebP(img *image.NRGBA) ([]byte, error) { return imgcodec.EncodeWebP(img) }
