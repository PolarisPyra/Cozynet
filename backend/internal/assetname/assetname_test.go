package assetname

import "testing"

func TestHash(t *testing.T) {
	// Reference values from hmac.digest(b"secret", basename, "sha256")[:16].hex().
	for in, want := range map[string]string{
		"ui_jacket_000123":       "97e76f077f8c09983c9c43c9493663bf",
		"ui_jacket_000123.webp":  "97e76f077f8c09983c9c43c9493663bf.webp",
		"CHU_UI_Jacket_0001.dds": "a98f13ed9b54837e4e5da5da7e64af76.dds",
		"dir/a.b.png":            "e3986dac11ad187dfa5b756bff046e36.png",
		".hidden":                "0f43e72ac6ada15f6d72323cb79ccbe8",
	} {
		if got := Hash("secret", in); got != want {
			t.Errorf("Hash(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestSplitExt(t *testing.T) {
	for in, want := range map[string][2]string{
		"CHU_UI_Jacket_0001.dds": {"CHU_UI_Jacket_0001", ".dds"},
		"x.tar.gz":               {"x.tar", ".gz"},
		".hidden":                {".hidden", ""},
		"a/.b":                   {"a/.b", ""},
		"a.b/c":                  {"a.b/c", ""},
		"dir/a.b.png":            {"dir/a.b", ".png"},
	} {
		if b, e := SplitExt(in); b != want[0] || e != want[1] {
			t.Errorf("SplitExt(%q) = %q, %q", in, b, e)
		}
	}
}
