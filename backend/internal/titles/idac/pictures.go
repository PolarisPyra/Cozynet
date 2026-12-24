package idac

import (
	"context"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"maps"
	"math"
	"os"
	"path"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"

	"golang.org/x/sync/errgroup"

	"github.com/PolarisPyra/Cozynet/backend/internal/assetname"
	"github.com/PolarisPyra/Cozynet/backend/internal/imgcodec"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/progress"
	"github.com/PolarisPyra/Cozynet/backend/internal/unreal"
)

// pictureDir is in the working directory, like the other games' images.
const pictureDir = "titles/idac/img"

// maxWidth is what a picture can have without being halved. Only the
// backgrounds of courses and chapters have more (1400 pixels).
const maxWidth = 1000

// picture is a texture of the game, with colors put in (avatar icons) or with
// others on it (team stickers).
type picture struct {
	texture string
	mask    string          // where the colors go, "" for none
	colors  [3]unreal.Color // base, light and shadow
	layers  []unreal.Layer  // instead of texture
}

// isPicture says whether a value names a package.
func isPicture(texture string) bool { return texture != "" && texture != "None" }

// picture returns the file name of a texture, nil without one.
func (g *gameData) picture(folder, texture string) any {
	if !isPicture(texture) || slices.Contains(placeholders, path.Base(texture)) {
		return nil
	}
	return g.add(folder, path.Base(texture), picture{texture: texture})
}

// add returns the file name of a picture, hashed as in the other games.
func (g *gameData) add(folder, name string, p picture) any {
	name = assetname.Hash(g.hmacKey, name+".webp")
	key := folder + "/" + name
	if old, ok := g.pictures[key]; ok && !reflect.DeepEqual(old, p) {
		g.fail(fmt.Errorf("two pictures are called %s", key))
	}
	g.pictures[key] = p
	return name
}

type textures interface {
	Texture(path string) (*image.NRGBA, error)
}

// savePictures writes the pictures that are not there yet.
func savePictures(ctx context.Context, log *logging.Logger, game textures, pictures map[string]picture) error {
	todo := maps.Clone(pictures)
	maps.DeleteFunc(todo, func(name string, _ picture) bool {
		_, err := os.Stat(filepath.Join(pictureDir, name))
		return err == nil
	})
	log.Infof("Writing %d pictures to %s, %d are already there", len(todo), pictureDir, len(pictures)-len(todo))
	bar := progress.From(ctx)
	bar.SetTotal(len(pictures))
	bar.Skip(len(pictures) - len(todo))
	work, ctx := errgroup.WithContext(ctx)
	work.SetLimit(runtime.GOMAXPROCS(0))
	for name, p := range todo {
		work.Go(func() error {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			img, err := p.draw(game)
			if err != nil {
				return err
			}
			if img.Rect.Dx() > maxWidth {
				img = halve(img)
			}
			b, err := imgcodec.EncodeWebP(img)
			if err != nil {
				return fmt.Errorf("%s: %w", name, err)
			}
			file := filepath.Join(pictureDir, name)
			if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
				return err
			}
			if err := imgcodec.Save(file, b); err != nil {
				return err
			}
			bar.Add(1)
			return nil
		})
	}
	return work.Wait()
}

func (p picture) draw(game textures) (*image.NRGBA, error) {
	if len(p.layers) > 0 {
		return p.stack(game)
	}
	img, err := game.Texture(p.texture)
	if err != nil || p.mask == "" {
		return img, err
	}
	mask, err := game.Texture(p.mask)
	if err != nil {
		return nil, err
	}
	tint(img, mask, p.colors)
	return img, nil
}

// tint puts colors under the line art. The mask's red is how much light there
// is, green how much shadow, and blue the area. It is stretched to the picture,
// as some are a row smaller.
func tint(img, mask *image.NRGBA, colors [3]unreal.Color) {
	mix := func(a, b float64, t uint8) float64 { return a + (b-a)*float64(t)/255 }
	size, from := img.Rect.Size(), mask.Rect.Size()
	for i := 0; i < len(img.Pix); i += 4 {
		x, y := i/4%size.X, i/4/size.X
		at := mask.PixOffset(x*from.X/size.X, y*from.Y/size.Y)
		px, m := img.Pix[i:i+4], mask.Pix[at:at+4]
		line := float64(px[3]) / 255
		under := float64(m[2]) / 255 * (1 - line)
		alpha := line + under
		if alpha == 0 {
			continue
		}
		for c := range 3 {
			v := mix(float64(colors[0][c]), float64(colors[1][c]), m[0])
			v = srgb(mix(v, float64(colors[2][c]), m[1]))
			px[c] = uint8(math.Round((float64(px[c])*line + v*255*under) / alpha))
		}
		px[3] = uint8(math.Round(alpha * 255))
	}
}

func srgb(v float64) float64 {
	v = min(max(v, 0), 1)
	if v <= 0.0031308 {
		return v * 12.92
	}
	return 1.055*math.Pow(v, 1/2.4) - 0.055
}

func halve(img *image.NRGBA) *image.NRGBA {
	small := image.NewNRGBA(image.Rect(0, 0, img.Rect.Dx()/2, img.Rect.Dy()/2))
	for y := range small.Rect.Dy() {
		for x := range small.Rect.Dx() {
			var sum [3]int
			alpha := 0
			for _, at := range [4]int{img.PixOffset(2*x, 2*y), img.PixOffset(2*x+1, 2*y), img.PixOffset(2*x, 2*y+1), img.PixOffset(2*x+1, 2*y+1)} {
				a := int(img.Pix[at+3])
				alpha += a
				for c := range sum {
					sum[c] += int(img.Pix[at+c]) * a
				}
			}
			if alpha > 0 {
				small.SetNRGBA(x, y, color.NRGBA{uint8(sum[0] / alpha), uint8(sum[1] / alpha), uint8(sum[2] / alpha), uint8(alpha / 4)})
			}
		}
	}
	return small
}

// stack draws the layers on each other, as large as the first one.
func (p picture) stack(game textures) (*image.NRGBA, error) {
	base, err := game.Texture(p.layers[0].Image)
	if err != nil {
		return nil, err
	}
	for _, l := range p.layers[1:] {
		img, err := game.Texture(l.Image)
		if err != nil {
			return nil, err
		}
		size := img.Rect.Size()
		at := image.Pt((base.Rect.Dx()-size.X)/2, (base.Rect.Dy()-size.Y)/2+int(math.Round(l.Top-p.layers[0].Top)))
		draw.Draw(base, image.Rectangle{Min: at, Max: at.Add(size)}, img, image.Point{}, draw.Over)
	}
	return base, nil
}
