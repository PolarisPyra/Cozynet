package idac

import (
	_ "embed"
	"fmt"
	"strings"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

//go:embed data/schema_v341.txt
var schemaText string

type field struct {
	name string
	kind byte   // i, l, s, b, '{', '[' or '*'
	ref  string // structure name of { and [; "i" is a list of ints
}

// schema is the reply layout of a game version. The client reads typed
// fields, so shape sends every field it knows, with the right type.
type schema map[string][]field

var schemaV341 = mustSchema(schemaText)

func mustSchema(text string) schema {
	s := schema{}
	for line := range strings.Lines(text) {
		words := strings.Fields(line)
		if len(words) == 0 || words[0] == "#" {
			continue
		}
		var fs []field
		for _, w := range words[1:] {
			i := strings.IndexAny(w, ":{[*")
			f := field{name: w[:i], kind: w[i]}
			switch w[i] {
			case ':':
				f.kind = w[i+1]
			case '{', '[':
				f.ref = w[i+1 : len(w)-1]
			}
			fs = append(fs, f)
		}
		s[words[0]] = fs
	}
	for name, fs := range s {
		for _, f := range fs {
			if f.ref != "" && f.ref != "i" && s[f.ref] == nil {
				panic(fmt.Sprintf("idac: schema %s: unknown structure %q", name, f.ref))
			}
		}
	}
	return s
}

// shape returns o with exactly the fields of the structure.
func (s schema) shape(name string, o *jsonx.Obj) *jsonx.Obj {
	out := jsonx.New()
	for _, f := range s[name] {
		v := o.Get(f.name)
		switch f.kind {
		case 'i', 'l':
			out.Set(f.name, toInt(v))
		case 's':
			if v == nil {
				v = ""
			}
			out.Set(f.name, jsonx.ToStr(v))
		case 'b':
			out.Set(f.name, jsonx.Truthy(v))
		case '{':
			out.Set(f.name, s.shape(f.ref, jsonx.AsObj(v)))
		case '[':
			list := []any{}
			for _, e := range jsonx.AsList(v) {
				if f.ref == "i" {
					list = append(list, toInt(e))
				} else {
					list = append(list, s.shape(f.ref, jsonx.AsObj(e)))
				}
			}
			out.Set(f.name, list)
		default:
			if o.Has(f.name) {
				out.Set(f.name, v)
			}
		}
	}
	return out
}

func toInt(v any) int64 {
	if t, ok := v.(time.Time); ok {
		return t.Unix()
	}
	return jsonx.ToInt(v)
}
