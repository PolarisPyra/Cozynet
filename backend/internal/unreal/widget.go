package unreal

import (
	"errors"
	"fmt"
	"strings"
)

// Layer is a picture on a widget's canvas.
type Layer struct {
	Image string  // package of the texture or material
	Top   float64 // from the middle of the widget to the middle of the picture
}

// Layers returns the pictures on the canvas of the widget at path (without
// extension). They have to be centered on it, as on Initial D's team stickers.
func (g *Game) Layers(path string) ([]Layer, error) {
	t, err := g.open(path)
	if err != nil {
		return nil, err
	}
	raw, err := g.ReadFile(contentPath(path) + ".uasset")
	if err != nil {
		return nil, err
	}
	layers, err := t.layers(raw)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return layers, nil
}

func (t *table) layers(raw []byte) ([]Layer, error) {
	type object struct {
		name  string
		outer int
		body  []byte
	}
	var objects []object
	e := t.header.table(raw)
	e.skip(t.exportsAt)
	for n := t.exports; n > 0 && e.err == nil; n-- {
		e.skip(4 + 4 + 4) // class, parent and template
		o := object{outer: e.i32(), name: e.name()}
		e.skip(4) // flags
		size, at := e.i64(), e.i64()-int64(t.size)
		e.skip(12 + 16 + 4 + 8 + 20)
		if at >= 0 && size >= 0 && at <= int64(len(t.b)) && size <= int64(len(t.b))-at {
			o.body = t.b[at : at+size]
		}
		objects = append(objects, o)
	}
	if e.err != nil {
		return nil, e.err
	}
	var layers []Layer
	canvas := 0
	for _, slot := range objects {
		if !strings.HasPrefix(slot.name, "CanvasPanelSlot") {
			continue
		}
		if canvas == 0 {
			canvas = slot.outer
		}
		if slot.outer != canvas { // the package has every widget twice
			continue
		}
		s := t.header.table(slot.body)
		row := Row{Values: s.properties()}
		content, ok := row.Values["Content"].(objectRef)
		if s.err != nil || !ok || int(content) >= len(objects) {
			return nil, errors.New("a slot of the canvas can't be read")
		}
		c := t.header.table(objects[content].body)
		image := Row{Values: c.properties()}.Struct("Brush").Str("ResourceObject")
		if c.err != nil {
			return nil, c.err
		}
		if image != "" {
			top, _ := row.Struct("LayoutData").Struct("Offsets").Values["Top"].(float64)
			layers = append(layers, Layer{image, top})
		}
	}
	return layers, nil
}
