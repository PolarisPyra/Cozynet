package eaapi

import (
	"bytes"
	"encoding/hex"
	"encoding/xml"
	"fmt"
	"html"
	"io"
	"strconv"
	"strings"

	"golang.org/x/text/encoding"
	"golang.org/x/text/encoding/charmap"
	"golang.org/x/text/encoding/japanese"
)

func codec(enc Encoding) encoding.Encoding {
	switch enc {
	case EncLatin1:
		return charmap.ISO8859_1
	case EncEUCJP:
		return japanese.EUCJP
	case EncShiftJIS:
		return japanese.ShiftJIS
	}
	return nil // ASCII and UTF-8 pass through
}

func decodeString(b []byte, enc Encoding) (string, error) {
	c := codec(enc)
	if c == nil {
		return string(b), nil
	}
	out, err := c.NewDecoder().Bytes(b)
	if err != nil {
		return "", decErr("bad %s string: %v", enc.XMLName(), err)
	}
	return string(out), nil
}

// encodeString encodes s; characters the encoding lacks become "?".
func encodeString(s string, enc Encoding) ([]byte, error) {
	c := codec(enc)
	if c == nil {
		return []byte(s), nil
	}
	return encoding.ReplaceUnsupported(c.NewEncoder()).Bytes([]byte(s))
}

func encodingByXMLName(name string) (Encoding, bool) {
	switch strings.ToUpper(name) {
	case "ASCII", "US-ASCII":
		return EncASCII, true
	case "ISO-8859-1":
		return EncLatin1, true
	case "EUC-JP":
		return EncEUCJP, true
	case "SHIFT_JIS", "SHIFT-JIS":
		return EncShiftJIS, true
	case "UTF-8", "":
		return EncUTF8, true
	}
	return 0, false
}

func xmlDeclEncoding(packet []byte) string {
	if !bytes.HasPrefix(packet, []byte("<?xml")) {
		return ""
	}
	end := bytes.Index(packet, []byte("?>"))
	if end < 0 {
		return ""
	}
	decl := string(packet[:end])
	i := strings.Index(decl, "encoding=")
	if i < 0 || i+len("encoding=") >= len(decl) {
		return ""
	}
	rest := decl[i+len("encoding="):]
	q := rest[0]
	rest = rest[1:]
	if j := strings.IndexByte(rest, q); j >= 0 {
		return rest[:j]
	}
	return ""
}

func decodeText(packet []byte) (*Node, Encoding, error) {
	enc, ok := encodingByXMLName(xmlDeclEncoding(packet))
	if !ok {
		return nil, 0, decErr("unknown xml encoding")
	}
	d := xml.NewDecoder(bytes.NewReader(packet))
	d.CharsetReader = func(label string, in io.Reader) (io.Reader, error) {
		e, ok := encodingByXMLName(label)
		if !ok {
			return nil, fmt.Errorf("unknown charset %q", label)
		}
		if c := codec(e); c != nil {
			return c.NewDecoder().Reader(in), nil
		}
		return in, nil
	}

	type frame struct {
		node    *Node
		text    strings.Builder
		sawKid  bool
		count   int
		isArray bool
	}
	var stack []*frame
	var root *Node
	for {
		tok, err := d.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, 0, decErr("%v", err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			if len(stack) >= maxXMLDepth {
				return nil, 0, decErr("xml nesting exceeds maximum depth %d", maxXMLDepth)
			}
			f := &frame{node: &Node{Name: t.Name.Local, Type: Void}}
			typeName := "void"
			for _, a := range t.Attr {
				switch a.Name.Local {
				case "__type":
					typeName = a.Value
				case "__size":
				case "__count":
					f.isArray = true
					f.count, _ = strconv.Atoi(a.Value)
				default:
					f.node.Set(a.Name.Local, html.UnescapeString(a.Value))
				}
			}
			typ := TypeByName(typeName)
			if typ == nil {
				return nil, 0, decErr("invalid node type %q", typeName)
			}
			f.node.Type = typ
			f.node.Array = f.isArray
			if len(stack) > 0 {
				p := stack[len(stack)-1]
				p.sawKid = true
				p.node.Children = append(p.node.Children, f.node)
			} else {
				root = f.node
			}
			stack = append(stack, f)
		case xml.CharData:
			if len(stack) > 0 && !stack[len(stack)-1].sawKid {
				stack[len(stack)-1].text.Write(t)
			}
		case xml.EndElement:
			f := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			if err := parseTextValue(f.node, f.text.String()); err != nil {
				return nil, 0, err
			}
		}
	}
	if root == nil {
		return nil, 0, decErr("empty document")
	}
	return root, enc, nil
}

func parseTextValue(n *Node, text string) error {
	t := n.Type
	switch t.Kind {
	case 0:
		return nil
	case 's':
		n.Str = html.UnescapeString(text)
		return nil
	case 'S':
		b, err := hex.DecodeString(strings.TrimSpace(text))
		if err != nil {
			return decErr("bad blob in %s", n.Name)
		}
		n.Bin = b
		return nil
	}
	var fields []string
	if t == IPv4 {
		for _, f := range strings.Fields(text) {
			fields = append(fields, strings.Split(f, ".")...)
		}
	} else {
		fields = strings.Fields(text)
	}
	if !n.Array && len(fields) < t.Count {
		fields = append(fields, make([]string, t.Count-len(fields))...)
	}
	for _, f := range fields {
		if t.isFloat() {
			v, _ := strconv.ParseFloat(f, 64)
			n.Floats = append(n.Floats, v)
			continue
		}
		var v int64
		if f != "" {
			if t.Kind == 'Q' {
				u, err := strconv.ParseUint(f, 10, 64)
				if err != nil {
					return decErr("bad %s value %q in %s", t.Name(), f, n.Name)
				}
				v = int64(u)
			} else {
				x, err := strconv.ParseInt(f, 10, 64)
				if err != nil {
					return decErr("bad %s value %q in %s", t.Name(), f, n.Name)
				}
				v = x
			}
		}
		n.Ints = append(n.Ints, v)
	}
	return nil
}

func (n *Node) elemString(i int) string {
	t := n.Type
	switch {
	case t.Bool:
		if n.Ints[i] != 0 {
			return "1"
		}
		return "0"
	case t.isFloat():
		f := n.Floats[i]
		if t.Kind == 'f' && (t.Count <= 3) {
			return strconv.FormatFloat(f, 'f', 6, 64)
		}
		s := strconv.FormatFloat(f, 'g', -1, 64)
		if !strings.ContainsAny(s, ".eEn") {
			s += ".0"
		}
		return s
	case t.Kind == 'Q':
		return strconv.FormatUint(uint64(n.Ints[i]), 10)
	}
	return strconv.FormatInt(n.Ints[i], 10)
}

func (n *Node) valueString() string {
	t := n.Type
	switch t.Kind {
	case 0:
		return ""
	case 's':
		return html.EscapeString(n.Str)
	case 'S':
		return hex.EncodeToString(n.Bin)
	}
	if t == IPv4 {
		var parts []string
		ints := n.Ints
		if !n.Array {
			ints = fixedInts(ints, 4)
		}
		for i := 0; i+3 < len(ints); i += 4 {
			parts = append(parts, fmt.Sprintf("%d.%d.%d.%d", ints[i], ints[i+1], ints[i+2], ints[i+3]))
		}
		return strings.Join(parts, " ")
	}
	k := len(n.Ints)
	if t.isFloat() {
		k = len(n.Floats)
	}
	if !n.Array {
		if t.isFloat() {
			n = &Node{Type: t, Floats: fixedFloats(n.Floats, t.Count)}
		} else {
			n = &Node{Type: t, Ints: fixedInts(n.Ints, t.Count)}
		}
		k = t.Count
	}
	parts := make([]string, k)
	for i := range parts {
		parts[i] = n.elemString(i)
	}
	return strings.Join(parts, " ")
}

func (n *Node) writeXML(sb *strings.Builder, pretty bool, indent, depth int) {
	if depth > maxXMLDepth {
		return
	}
	pad := ""
	if pretty {
		pad = strings.Repeat(" ", indent)
	}
	sb.WriteString(pad + "<" + n.Name)
	if n.Type != Void {
		sb.WriteString(` __type="` + n.Type.Name() + `"`)
	}
	if n.Type == Blob {
		fmt.Fprintf(sb, ` __size="%d"`, len(n.Bin))
	}
	if n.Array {
		fmt.Fprintf(sb, ` __count="%d"`, n.Count())
	}
	for _, a := range n.Attrs {
		sb.WriteString(" " + a.Name + `="` + html.EscapeString(a.Value) + `"`)
	}
	if n.Type == Void && len(n.Children) == 0 {
		if pretty {
			sb.WriteString(" ")
		}
		sb.WriteString("/>")
		return
	}
	sb.WriteString(">")
	if n.Type != Void {
		sb.WriteString(n.valueString())
	}
	for _, c := range n.Children {
		if pretty {
			sb.WriteString("\n")
		}
		c.writeXML(sb, pretty, indent+4, depth+1)
	}
	if len(n.Children) > 0 && pretty {
		sb.WriteString("\n" + pad)
	}
	sb.WriteString("</" + n.Name + ">")
}

// XML renders the tree as eaapi's text XML with a declaration for enc.
func (n *Node) XML(enc Encoding, pretty bool) string {
	if enc == 0 {
		enc = EncShiftJIS
	}
	var sb strings.Builder
	sb.WriteString(`<?xml version="1.0" encoding="` + enc.XMLName() + `"?>`)
	if pretty {
		sb.WriteString("\n")
	}
	n.writeXML(&sb, pretty, 0, 1)
	return sb.String()
}

// String is the pretty text form, for logs.
func (n *Node) String() string { return n.XML(EncShiftJIS, true) }

// EncodeText renders the tree as text XML bytes in enc.
func EncodeText(n *Node, enc Encoding) ([]byte, error) {
	if enc == 0 {
		enc = EncShiftJIS
	}
	return encodeString(n.XML(enc, false), enc)
}
