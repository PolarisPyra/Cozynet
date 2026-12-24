// Package assetname names the pictures diana-read extracts. All games use it
// with the one key in core.yaml (cdn.asset_hmac_key).
package assetname

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"strings"
)

// Hash replaces the name before the extension with the hex of the first 16
// bytes of its HMAC-SHA256, like obfuscate_filename in ARTEMiS.
func Hash(key, name string) string {
	base, ext := SplitExt(name)
	m := hmac.New(sha256.New, []byte(key))
	m.Write([]byte(base))
	return hex.EncodeToString(m.Sum(nil)[:16]) + ext
}

// SplitExt is os.path.splitext: leading dots of the last component do not
// start an extension.
func SplitExt(p string) (base, ext string) {
	name := p[strings.LastIndexByte(p, '/')+1:]
	i := strings.LastIndexByte(name, '.')
	if i < 0 || strings.Trim(name[:i], ".") == "" {
		return p, ""
	}
	return p[:len(p)-len(name)+i], name[i:]
}
