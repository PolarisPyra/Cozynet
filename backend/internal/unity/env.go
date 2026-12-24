// Package unity reads Unity asset bundles and serialized files far enough to
// extract textures and sprites, following UnityPy 1.23 (the library the
// Python reader uses): UnityFS/UnityWeb/UnityRaw bundles with LZMA or LZ4
// blocks, serialized files with or without type trees, Texture2D decoding
// for the common uncompressed and BCn formats, and Sprite cropping, atlas
// lookup and mesh rendering.
//
// Not supported: encrypted bundles, LZHAM, Unity web files, managed
// references, and the crunched, ETC, ASTC, PVRTC, ATC, EAC, BC6H, half and
// float texture formats (an error names the format).
package unity

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Env is a set of loaded files (UnityPy's Environment).
type Env struct {
	files []envFile
	cabs  map[string]any // simplified name -> *SerializedFile or []byte

	// textures decoded for sprites, keyed by texture and alpha texture
	// (UnityPy keeps the same cache per assets file, keyed by path id)
	spriteTextures map[[2]*Object]*pimage
}

type envFile struct {
	name string
	file any
}

func newEnv() *Env { return &Env{cabs: map[string]any{}} }

// simplifyName is UnityPy's simplify_name: ntpath.basename(name).lower().
func simplifyName(name string) string {
	if i := strings.LastIndexAny(name, "/\\"); i >= 0 {
		name = name[i+1:]
	}
	return strings.ToLower(name)
}

func (e *Env) registerCab(name string, f any) { e.cabs[simplifyName(name)] = f }

func (e *Env) getCab(name string) any { return e.cabs[simplifyName(name)] }

// LoadFile loads one file (Environment().load_file(path)).
func LoadFile(path string) (*Env, error) {
	e := newEnv()
	return e, e.load(path)
}

// LoadFiles loads several files into one environment, so that they find each
// other: a player's assets files keep their pictures in a .resS file next to
// them and use sprites of other assets files.
func LoadFiles(paths ...string) (*Env, error) {
	e := newEnv()
	for _, p := range paths {
		if err := e.load(p); err != nil {
			return nil, err
		}
	}
	return e, nil
}

// folderFiles lists the files under dir the way UnityPy's fsspec walk does:
// dir itself may be a symlink to a directory, but a symlink below it is
// listed as a file, not followed. The paths are sorted.
func folderFiles(dir string) ([]string, error) {
	root := dir
	if fi, err := os.Lstat(dir); err == nil && fi.Mode()&fs.ModeSymlink != 0 {
		if root, err = filepath.EvalSymlinks(dir); err != nil {
			return nil, err
		}
	}
	var paths []string
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.IsDir() {
			rel, err := filepath.Rel(root, p)
			if err != nil {
				return err
			}
			paths = append(paths, filepath.Join(dir, rel))
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.Strings(paths)
	return paths, nil
}

// LoadFolder loads every file under dir, like Environment(dir). Files are
// read in sorted path order (Python used the order its walk returned).
// Files that fail to load are reported through onError and skipped.
func LoadFolder(dir string, onError func(path string, err error)) (*Env, error) {
	e := newEnv()
	paths, err := folderFiles(dir)
	if err != nil {
		return nil, err
	}
	for _, p := range paths {
		if err := e.load(p); err != nil && onError != nil {
			onError(p, err)
		}
	}
	return e, nil
}

func (e *Env) load(path string) (err error) {
	defer catch(&err)
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if checkFileType(b) == typeZip {
		return fmt.Errorf("%s: zip archives are not supported", path)
	}
	f := parseFile(e, nil, path, b, 0)
	switch f.(type) {
	case *SerializedFile, []byte:
		e.registerCab(path, f)
	}
	e.files = append(e.files, envFile{path, f})
	return nil
}

// Objects lists every object of every serialized file, walking files and
// bundle entries in load order (Environment.objects).
func (e *Env) Objects() []*Object {
	var out []*Object
	var walk func(f any)
	walk = func(f any) {
		switch f := f.(type) {
		case *SerializedFile:
			out = append(out, f.objects...)
		case *bundleFile:
			for _, sub := range f.files {
				walk(sub.file)
			}
		}
	}
	for _, f := range e.files {
		walk(f.file)
	}
	return out
}

// resolve follows a PPtr (m_FileID, m_PathID) from sf, like PPtr.deref.
func (sf *SerializedFile) resolve(fileID int64, pathID int64) (*Object, error) {
	if pathID == 0 {
		return nil, fmt.Errorf("PPtr can't deref with m_PathID == 0")
	}
	dst := sf
	if fileID != 0 {
		idx := fileID - 1
		if idx < 0 || idx >= int64(len(sf.externals)) {
			return nil, fmt.Errorf("failed to resolve pointer - invalid m_FileID %d", fileID)
		}
		ext := sf.externals[idx]
		clean := strings.TrimPrefix(ext, "archive:/")
		clean = strings.TrimPrefix(clean, "assets/")
		if i := strings.LastIndex(clean, "/"); i >= 0 {
			clean = clean[i+1:]
		}
		clean = strings.ToLower(clean)
		var found any
		if sf.parent != nil {
			for _, f := range sf.parent.files {
				if strings.ToLower(f.path) == clean {
					found = f.file
					break
				}
			}
		}
		if found == nil {
			found = sf.env.getCab(clean)
		}
		s, ok := found.(*SerializedFile)
		if !ok {
			return nil, fmt.Errorf("failed to resolve pointer - %s not found", ext)
		}
		dst = s
	}
	o := dst.byPathID[pathID]
	if o == nil {
		return nil, fmt.Errorf("no object %d in %s", pathID, dst.Name)
	}
	return o, nil
}

// resourceData is ResourceReader.get_resource_data, limited to files already
// in the environment (Python would also try to load them from disk).
func (sf *SerializedFile) resourceData(path string, offset int64, size int64) ([]byte, error) {
	base := path
	if i := strings.LastIndexAny(base, "/\\"); i >= 0 {
		base = base[i+1:]
	}
	name := base
	if i := strings.LastIndex(base, "."); i > 0 {
		name = base[:i]
	}
	for _, n := range []string{base, name + ".resource", name + ".assets.resS", name + ".resS"} {
		var b []byte
		switch c := sf.env.getCab(n).(type) {
		case []byte:
			b = c
		case *SerializedFile:
			b = c.data
		default:
			continue
		}
		if offset < 0 || size < 0 || offset > int64(len(b)) {
			return nil, fmt.Errorf("resource %s: offset %d outside the file", n, offset)
		}
		end := offset + size
		if end > int64(len(b)) {
			end = int64(len(b)) // Python's read_bytes returns what is there
		}
		return b[offset:end], nil
	}
	return nil, fmt.Errorf("resource file %s not found", base)
}
