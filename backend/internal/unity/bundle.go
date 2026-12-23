package unity

import (
	"bytes"
	"regexp"
	"strconv"
)

// FileType is UnityPy's FileType as decided by check_file_type.
type fileType int

const (
	typeResource fileType = iota
	typeAssets
	typeBundle
	typeWeb
	typeZip
)

const (
	maxUnityAlloc   = 256 << 20 // 256 MiB cap on header-driven allocations
	maxUnityEntries = 1 << 20
	maxBundleDepth  = 16
)

var (
	sigFA   = bytes.Repeat([]byte{0xfa}, 8)
	gzipMag = []byte{0x1f, 0x8b}
	brotMag = []byte{0x62, 0x72, 0x6f, 0x74, 0x6c, 0x69}
)

// checkFileType is UnityPy's ImportHelper.check_file_type.
func checkFileType(b []byte) fileType {
	if len(b) < 20 {
		return typeResource
	}
	sig := newReader(b, true).cstringMax(20)
	switch {
	case string(sig) == "UnityWeb", string(sig) == "UnityRaw", bytes.Equal(sig, sigFA), string(sig) == "UnityFS":
		return typeBundle
	case bytes.HasPrefix(sig, []byte("UnityWebData")), bytes.HasPrefix(sig, []byte("TuanjieWebData")):
		return typeWeb
	case string(sig) == "PK\x03\x04":
		return typeZip
	}
	if len(b) < 128 {
		return typeResource
	}
	if bytes.Equal(b[:2], gzipMag) || bytes.Equal(b[0x20:0x26], brotMag) {
		return typeWeb
	}
	r := newReader(b, true)
	metadataSize := int64(r.u32())
	fileSize := int64(r.u32())
	version := int64(r.u32())
	dataOffset := int64(r.u32())
	if version >= 22 {
		r.u8()
		r.take(3)
		metadataSize = int64(r.u32())
		fileSize = r.i64()
		dataOffset = r.i64()
		r.i64()
	}
	n := int64(len(b))
	if version < 0 || version > 100 || fileSize < 0 || fileSize > n || metadataSize < 0 || metadataSize > n ||
		version > n || dataOffset < 0 || dataOffset > n || fileSize < metadataSize || fileSize < dataOffset {
		return typeResource
	}
	return typeAssets
}

// bundleFile is a UnityFS / UnityWeb / UnityRaw archive.
type bundleFile struct {
	name          string
	signature     string
	version       uint32
	versionPlayer string
	versionEngine string
	files         []bundleEntry
}

type bundleEntry struct {
	path string
	file any // *SerializedFile, *bundleFile or []byte (raw resource)
}

var reVersion = regexp.MustCompile(`^(\d+)\.(\d+)\.(\d+)\w.+`)

// versionTuple is BundleFile.get_version_tuple (no fallback version is set,
// as in the Python reader, so an unknown version is an error).
func (bf *bundleFile) versionTuple() [3]int {
	v := bf.versionEngine
	var m []string
	if v != "" && v != "0.0.0" {
		m = reVersion.FindStringSubmatch(v)
	}
	if m == nil {
		fail("no valid Unity version found in bundle %s", bf.name)
	}
	var t [3]int
	for i := range t {
		t[i], _ = strconv.Atoi(m[i+1])
	}
	return t
}

func tupleLess(a [3]int, b ...int) bool {
	for i := 0; i < 3; i++ {
		bv := 0
		if i < len(b) {
			bv = b[i]
		} else {
			return false // a has more elements than b and they agree so far: a > b
		}
		if a[i] != bv {
			return a[i] < bv
		}
	}
	return false
}

func parseBundle(env *Env, name string, b []byte, depth int) *bundleFile {
	if depth > maxBundleDepth {
		fail("bundle %s: nesting depth exceeds %d", name, maxBundleDepth)
	}
	r := newReader(b, true)
	bf := &bundleFile{name: name}
	bf.signature = r.cstring()
	bf.version = r.u32()
	bf.versionPlayer = r.cstring()
	bf.versionEngine = r.cstring()
	var blocks []byte
	var dirs []dirInfo
	switch bf.signature {
	case "UnityWeb", "UnityRaw":
		dirs, blocks = bf.readWebRaw(r)
	case "UnityFS":
		dirs, blocks = bf.readFS(r)
	default:
		fail("unsupported bundle signature %q in %s", bf.signature, name)
	}
	for _, d := range dirs {
		if d.offset < 0 || d.size < 0 || d.offset+d.size > int64(len(blocks)) {
			fail("bundle %s: entry %s is outside the data", name, d.path)
		}
		sub := blocks[d.offset : d.offset+d.size]
		f := parseFile(env, bf, d.path, sub, depth+1)
		switch f.(type) {
		case *SerializedFile, []byte:
			env.registerCab(d.path, f)
		}
		replaced := false
		for i := range bf.files {
			if bf.files[i].path == d.path {
				bf.files[i].file = f
				replaced = true
			}
		}
		if !replaced {
			bf.files = append(bf.files, bundleEntry{d.path, f})
		}
	}
	return bf
}

type dirInfo struct {
	path         string
	offset, size int64
}

func (bf *bundleFile) readWebRaw(r *binReader) ([]dirInfo, []byte) {
	if bf.version >= 4 {
		r.take(16)
		r.u32()
	}
	r.u32() // minimumStreamedBytes
	headerSize := int(r.u32())
	r.u32() // numberOfLevelsToDownloadBeforeStreaming
	levelCount := int(r.i32())
	if levelCount < 1 || levelCount > maxUnityEntries {
		fail("bundle %s: invalid level count %d", bf.name, levelCount)
	}
	r.pos += 4 * 2 * (levelCount - 1)
	compressedSize := int(r.u32())
	if compressedSize < 0 || compressedSize > maxUnityAlloc {
		fail("bundle %s: compressed size %d exceeds limit", bf.name, compressedSize)
	}
	r.u32() // uncompressedSize
	if bf.version >= 2 {
		r.u32()
	}
	if bf.version >= 3 {
		r.u32()
	}
	r.pos = headerSize
	data := r.bytes(compressedSize)
	if bf.signature == "UnityWeb" {
		data = decompressLZMA(data, true, -1)
	}
	br := newReader(data, true)
	n := int(br.i32())
	if n < 0 || n > maxUnityEntries {
		fail("bundle %s: invalid directory count %d", bf.name, n)
	}
	dirs := make([]dirInfo, 0, n)
	for i := 0; i < n; i++ {
		path := br.cstring()
		off := int64(br.u32())
		size := int64(br.u32())
		dirs = append(dirs, dirInfo{path, off, size})
	}
	return dirs, data
}

// decompressLZMA is CompressionHelper.decompress_lzma: props byte, u32
// dictionary size, optionally a u64 uncompressed size, then the data.
func decompressLZMA(b []byte, withSize bool, size int64) []byte {
	if len(b) < 5 {
		fail("lzma data too short")
	}
	props, data := b[0], b[5:]
	if withSize {
		if len(b) < 13 {
			fail("lzma data too short")
		}
		size = int64(newReader(b[5:13], false).u64())
		data = b[13:]
	}
	if size > maxUnityAlloc {
		fail("lzma uncompressed size %d exceeds limit", size)
	}
	out, err := lzmaDecode(props, data, size)
	if err != nil {
		fail("%v", err)
	}
	return out
}

func decompressBlock(data []byte, size int, flags uint32) []byte {
	switch flags & 0x3F {
	case 0:
		return data
	case 1:
		out := decompressLZMA(data, false, int64(size))
		return out
	case 2, 3:
		out, err := lz4Block(data, size)
		if err != nil {
			fail("%v", err)
		}
		return out
	case 4:
		fail("LZHAM compressed bundles are not supported")
	}
	fail("unknown compression flag %d", flags&0x3F)
	return nil
}

func (bf *bundleFile) readFS(r *binReader) ([]dirInfo, []byte) {
	r.i64() // size
	compressedSize := int(r.u32())
	uncompressedSize := int(r.u32())
	if compressedSize < 0 || compressedSize > maxUnityAlloc || uncompressedSize < 0 || uncompressedSize > maxUnityAlloc {
		fail("bundle %s: header block size exceeds limit", bf.name)
	}
	flags := r.u32()
	v := bf.versionTuple()
	oldFlags := tupleLess(v, 2020) ||
		(v[0] == 2020 && tupleLess(v, 2020, 3, 34)) ||
		(v[0] == 2021 && tupleLess(v, 2021, 3, 2)) ||
		(v[0] == 2022 && tupleLess(v, 2022, 1, 1))
	encFlag := uint32(0x1400)
	if oldFlags {
		encFlag = 0x200
	}
	if flags&encFlag != 0 {
		fail("bundle %s is encrypted; encrypted bundles are not supported", bf.name)
	}
	if bf.version >= 7 {
		r.align(16)
	} else if !tupleLess(v, 2019, 4) {
		pre := r.pos
		pad := r.take((16 - pre%16) % 16)
		if bytes.Count(pad, []byte{0}) != len(pad) {
			r.pos = pre
		}
	}
	start := r.pos
	var info []byte
	if flags&0x80 != 0 {
		r.pos = len(r.b) - compressedSize
		info = r.take(compressedSize)
		r.pos = start
	} else {
		info = r.take(compressedSize)
	}
	info = decompressBlock(info, uncompressedSize, flags)
	ir := newReader(info, true)
	ir.take(16)
	nb := int(ir.i32())
	if nb < 0 || nb > maxUnityEntries {
		fail("bundle %s: invalid block count %d", bf.name, nb)
	}
	type block struct {
		usize, csize uint32
		flags        uint16
	}
	blocks := make([]block, 0, nb)
	for i := 0; i < nb; i++ {
		blocks = append(blocks, block{ir.u32(), ir.u32(), ir.u16()})
	}
	nn := int(ir.i32())
	if nn < 0 || nn > maxUnityEntries {
		fail("bundle %s: invalid directory count %d", bf.name, nn)
	}
	dirs := make([]dirInfo, 0, nn)
	for i := 0; i < nn; i++ {
		off := ir.i64()
		size := ir.i64()
		ir.u32()
		dirs = append(dirs, dirInfo{ir.cstring(), off, size})
	}
	if !oldFlags && flags&0x200 != 0 {
		r.align(16)
	}
	var data []byte
	for _, blk := range blocks {
		if int64(blk.csize) > maxUnityAlloc || int64(blk.usize) > maxUnityAlloc || int64(len(data))+int64(blk.usize) > maxUnityAlloc {
			fail("bundle %s: decompressed size exceeds limit", bf.name)
		}
		raw := r.take(int(blk.csize))
		data = append(data, decompressBlock(raw, int(blk.usize), uint32(blk.flags))...)
	}
	return dirs, data
}

// parseFile is ImportHelper.parse_file for data inside the environment.
func parseFile(env *Env, parent *bundleFile, name string, b []byte, depth int) any {
	switch checkFileType(b) {
	case typeAssets:
		for _, ext := range []string{".resS", ".resource", ".config", ".xml", ".dat"} {
			if len(name) >= len(ext) && name[len(name)-len(ext):] == ext {
				return b
			}
		}
		return parseSerialized(env, parent, name, b)
	case typeBundle:
		return parseBundle(env, name, b, depth)
	case typeWeb:
		fail("%s: Unity web files are not supported", name)
	}
	return b
}
