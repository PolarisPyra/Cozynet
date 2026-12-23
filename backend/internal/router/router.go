// Package router is a small Starlette-compatible router: routes are tried in
// order, the first whose path and method match wins, a path match with the
// wrong method gives 405, and {name}, {name:str}, {name:int},
// {name:float} and {name:path} segments become r.PathValue(name).
package router

import (
	"fmt"
	"net/http"
	"regexp"
	"runtime/debug"
	"strconv"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// Route is one path pattern bound to a handler.
type Route struct {
	Path    string
	Methods []string
	Handler http.HandlerFunc

	re    *regexp.Regexp
	names []string
	convs []string
}

// R builds a route. With no methods it answers GET (and HEAD), like
// Starlette's Route default.
func R(path string, h http.HandlerFunc, methods ...string) Route {
	return Route{Path: path, Methods: methods, Handler: h}
}

var paramRe = regexp.MustCompile(`\{([a-zA-Z_][a-zA-Z0-9_]*)(?::([a-zA-Z_][a-zA-Z0-9_]*))?\}`)

func (rt *Route) compile() error {
	var b strings.Builder
	b.WriteString("^")
	last := 0
	for _, m := range paramRe.FindAllStringSubmatchIndex(rt.Path, -1) {
		b.WriteString(regexp.QuoteMeta(rt.Path[last:m[0]]))
		name := rt.Path[m[2]:m[3]]
		conv := "str"
		if m[4] >= 0 {
			conv = rt.Path[m[4]:m[5]]
		}
		switch conv {
		case "str":
			b.WriteString("([^/]+)")
		case "int":
			b.WriteString("([0-9]+)")
		case "float":
			b.WriteString("([0-9]+(?:\\.[0-9]+)?)")
		case "path":
			b.WriteString("(.*)")
		default:
			return fmt.Errorf("route %s: unknown converter %s", rt.Path, conv)
		}
		rt.names = append(rt.names, name)
		rt.convs = append(rt.convs, conv)
		last = m[1]
	}
	b.WriteString(regexp.QuoteMeta(rt.Path[last:]))
	b.WriteString("$")
	re, err := regexp.Compile(b.String())
	if err != nil {
		return err
	}
	rt.re = re
	if len(rt.Methods) == 0 {
		rt.Methods = []string{"GET"}
	}
	for _, m := range rt.Methods {
		if m == "GET" {
			rt.Methods = append(rt.Methods, "HEAD")
			break
		}
	}
	return nil
}

func (rt *Route) allows(method string) bool {
	for _, m := range rt.Methods {
		if m == method {
			return true
		}
	}
	return false
}

// Router dispatches requests to routes.
type Router struct {
	routes []*Route
	Log    *logging.Logger
	// Debug makes 500 responses include the panic, like Starlette debug mode.
	Debug bool
}

// New creates an empty router.
func New(log *logging.Logger) *Router { return &Router{Log: log} }

// Add appends routes. It panics on a malformed pattern, which is a
// programming error caught at startup.
func (rr *Router) Add(routes ...Route) {
	for i := range routes {
		r := routes[i]
		if err := r.compile(); err != nil {
			panic(err)
		}
		rr.routes = append(rr.routes, &r)
	}
}

// Routes lists the registered patterns (diagnostics).
func (rr *Router) Routes() []string {
	out := make([]string, len(rr.routes))
	for i, r := range rr.routes {
		out[i] = strings.Join(r.Methods, ",") + " " + r.Path
	}
	return out
}

func (rr *Router) match(r *http.Request) (*Route, []string, bool) {
	var partial *Route
	var partialVals []string
	for _, rt := range rr.routes {
		m := rt.re.FindStringSubmatch(r.URL.Path)
		if m == nil {
			continue
		}
		if rt.allows(r.Method) {
			return rt, m[1:], true
		}
		if partial == nil {
			partial, partialVals = rt, m[1:]
		}
	}
	return partial, partialVals, false
}

func (rr *Router) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	rt, vals, full := rr.match(r)
	if rt == nil {
		// Starlette redirect_slashes: retry with the trailing slash toggled.
		alt := *r.URL
		if strings.HasSuffix(alt.Path, "/") {
			alt.Path = strings.TrimSuffix(alt.Path, "/")
		} else {
			alt.Path += "/"
		}
		if alt.Path != "" && alt.Path != r.URL.Path && !strings.HasPrefix(alt.Path, "//") && !strings.HasPrefix(alt.Path, "/\\") {
			r2 := r.Clone(r.Context())
			r2.URL = &alt
			if ar, _, ok := rr.match(r2); ar != nil && ok {
				http.Redirect(w, r, alt.String(), http.StatusTemporaryRedirect)
				return
			}
		}
		PlainText(w, http.StatusNotFound, "Not Found")
		return
	}
	if !full {
		w.Header().Set("Allow", strings.Join(rt.Methods, ", "))
		PlainText(w, http.StatusMethodNotAllowed, "Method Not Allowed")
		return
	}
	for i, name := range rt.names {
		v := vals[i]
		if rt.convs[i] == "int" {
			if n, err := strconv.Atoi(v); err == nil {
				v = strconv.Itoa(n)
			}
		}
		r.SetPathValue(name, v)
	}
	if !httpx.LimitBody(w, r) {
		return
	}
	defer func() {
		if p := recover(); p != nil {
			if p == http.ErrAbortHandler {
				panic(p)
			}
			if rr.Log != nil {
				rr.Log.Errorf("%s %s: panic: %v\n%s", r.Method, r.URL.Path, p, debug.Stack())
			}
			msg := "Internal Server Error"
			if rr.Debug {
				msg = fmt.Sprintf("%v", p)
			}
			PlainText(w, http.StatusInternalServerError, msg)
		}
	}()
	rt.Handler(w, r)
}

// PlainText writes a text/plain response.
func PlainText(w http.ResponseWriter, status int, s string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Content-Length", strconv.Itoa(len(s)))
	w.WriteHeader(status)
	_, _ = w.Write([]byte(s))
}
