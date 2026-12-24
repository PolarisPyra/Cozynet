package imgcodec

import (
	"os"
	"path/filepath"
)

// Save writes an image file, all of it or nothing: a later import skips images
// that are there. Until it is complete its name starts with a dot.
func Save(file string, b []byte) error {
	part := filepath.Join(filepath.Dir(file), "."+filepath.Base(file)+".part")
	err := os.WriteFile(part, b, 0o644)
	if err == nil {
		err = os.Rename(part, file)
	}
	if err != nil {
		os.Remove(part)
	}
	return err
}
