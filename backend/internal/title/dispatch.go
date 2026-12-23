package title

import (
	"context"
	"reflect"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// HandlerFunc is the Go shape of a Python title handler:
// async def handle_xxx_request(self, data: Dict) -> Dict.
// Return nil for Python's None.
type HandlerFunc = func(ctx context.Context, data *jsonx.Obj) any

// FindHandler looks a handler up by Go method name on a version object, the
// way the Python servlets used getattr(handler_cls, "handle_..._request").
// Methods promoted from embedded (parent version) structs are found, and a
// method defined on the outer struct overrides them, which matches Python
// class inheritance. Use HandlerName to turn the Python name into the Go
// one.
func FindHandler(v any, goName string) (HandlerFunc, bool) {
	m := reflect.ValueOf(v).MethodByName(goName)
	if !m.IsValid() {
		return nil, false
	}
	f, ok := m.Interface().(func(context.Context, *jsonx.Obj) any)
	return f, ok
}

// HandlerName converts a Python method name ("handle_get_user_preview_api_request")
// into the Go method name ("HandleGetUserPreviewApiRequest").
func HandlerName(pyName string) string { return jsonx.Camelize(pyName) }
