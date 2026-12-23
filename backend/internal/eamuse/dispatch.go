package eamuse

import (
	"context"
	"reflect"
	"strings"
	"unicode"

	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse/eaapi"
)

// HandlerFunc is the signature of a handle_* method.
type HandlerFunc = func(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error)

// HandlerName maps "player24.read_score" to "HandlePlayer24ReadScore", the Go
// name of Python's handle_player24_read_score.
func HandlerName(method string) string {
	var b strings.Builder
	b.WriteString("Handle")
	for _, part := range strings.FieldsFunc(method, func(r rune) bool { return r == '.' || r == '_' }) {
		rs := []rune(part)
		rs[0] = unicode.ToUpper(rs[0])
		b.WriteString(string(rs))
	}
	return b.String()
}

// Call runs h's handler for p.Method (BaseDispatcher.dispatch). found is
// false when h has no such method.
func Call(ctx context.Context, h any, p *Protocol) (n *eaapi.Node, found bool, err error) {
	m := reflect.ValueOf(h).MethodByName(HandlerName(p.Method))
	if !m.IsValid() {
		return nil, false, nil
	}
	fn, ok := m.Interface().(HandlerFunc)
	if !ok {
		return nil, false, nil
	}
	n, err = fn(ctx, p.Req)
	return n, true, err
}
