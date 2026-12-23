// Package eamuse is the e-amusement servlet of core/eamuse.py: it decodes
// Konami cabinet requests (kbinxml, optionally RC4 and lz77), hands them to
// the dispatcher registered for the model's game code, and encodes the reply.
package eamuse

import (
	"context"
	"encoding/hex"
	"fmt"
	"net/http"
	"regexp"
	"runtime/debug"
	"strings"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse/eaapi"
	"github.com/PolarisPyra/Cozynet/backend/internal/httpx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"
)

// InfinitePaseliBalance is the signed 32-bit balance a cabinet shows for an
// unlimited wallet. Finite wallets use their database balance instead.
const InfinitePaseliBalance = 5730

var (
	redactElemRe = regexp.MustCompile(`(?i)<(pass|passwd|pin)(\b[^>]*)>[^<]*</(pass|passwd|pin)>`)
	redactAttrRe = regexp.MustCompile(`(?i)\b(pass|passwd|pin)="[^"]*"`)
)

func redactEamuseXML(s string) string {
	s = redactElemRe.ReplaceAllString(s, `<$1$2>[REDACTED]</$3>`)
	return redactAttrRe.ReplaceAllString(s, `$1="[REDACTED]"`)
}

// Protocol is EAProtocol: one decoded request.
type Protocol struct {
	Model    eaapi.Model
	Method   string // "module.method"
	PCBID    string // the root's srcid attribute
	HasPCBID bool
	Tag      string
	ClientIP string
	// Req is the request's root node (<call>). Handlers read their module
	// node from it, e.g. Req.Path("cardmng").
	Req    *eaapi.Node
	IsText bool
}

// Dispatcher is BaseDispatcher: one per game module.
type Dispatcher interface {
	// GameVersion maps a request to an internal version; -1 means the
	// datecode is too old, -2 too new.
	GameVersion(p *Protocol) int
	// Dispatch runs the handler for p.Method. A nil node with a nil error
	// is Python's None (no handler or no data): the empty response.
	Dispatch(ctx context.Context, p *Protocol, ver int) (*eaapi.Node, error)
}

// Module describes an e-amusement game package (a title with is_eamuse).
type Module struct {
	Name      string
	GameCodes []string
	IsEnabled func(gameCode string, core *config.Core, cfgDir string) bool
	New       func(env *title.Env) (Dispatcher, error)
}

var modules []Module

// Register adds a module. Call from init().
func Register(m Module) { modules = append(modules, m) }

// Servlet is EamuseServlet.
type Servlet struct {
	cfg         *config.Core
	data        *store.Data
	log         *logging.Logger
	secret      []byte
	dispatchers map[string]Dispatcher
}

// New builds the servlet and every enabled dispatcher.
func New(env *title.Env) (*Servlet, error) {
	cfg := env.Core
	secret, err := hex.DecodeString(cfg.Eamuse.SharedSecret())
	if err != nil {
		return nil, fmt.Errorf("eamuse.shared_secret is not hex: %w", err)
	}
	s := &Servlet{
		cfg: cfg, data: env.Data, secret: secret,
		log:         env.Logger("eamuse", "Eamuse", cfg.Eamuse.Loglevel()),
		dispatchers: map[string]Dispatcher{},
	}
	for _, m := range modules {
		var inst Dispatcher
		for _, code := range m.GameCodes {
			if !m.IsEnabled(code, cfg, env.CfgDir) {
				continue
			}
			if inst == nil {
				if inst, err = m.New(env); err != nil {
					return nil, fmt.Errorf("%s: %w", m.Name, err)
				}
			}
			s.dispatchers[code] = inst
		}
	}
	s.log.Infof("Serving %d game IDs", len(s.dispatchers))
	return s, nil
}

// Routes are the eamuse routes of core/app.py. GET "/" stays the caller's
// dummy route.
func (s *Servlet) Routes() []router.Route {
	return []router.Route{
		router.R("//{model:str}/{module:str}/{method:str}", s.handleSlash, "POST"),
		router.R("/", s.handleQuery, "POST"),
	}
}

func (s *Servlet) handleSlash(w http.ResponseWriter, r *http.Request) {
	body, _ := httpx.Body(r)
	method := r.PathValue("module") + "." + r.PathValue("method")
	s.handle(w, r, r.PathValue("model"), method, body)
}

// queryGet is Starlette's QueryParams.get: the last value of a key.
func queryGet(r *http.Request, k string) (string, bool) {
	v, ok := r.URL.Query()[k]
	if !ok || len(v) == 0 {
		return "", false
	}
	return v[len(v)-1], true
}

func (s *Servlet) handleQuery(w http.ResponseWriter, r *http.Request) {
	method := ""
	if f, ok := queryGet(r, "f"); ok {
		method = f
	} else {
		mod, ok1 := queryGet(r, "module")
		meth, ok2 := queryGet(r, "method")
		if ok1 && ok2 {
			method = mod + "." + meth
		}
	}
	model, _ := queryGet(r, "model")
	body, _ := httpx.Body(r)
	s.handle(w, r, model, method, body)
}

func (s *Servlet) parse(model, method string, body []byte, eainfo string, hasInfo bool, compress, ip string) (*Protocol, error) {
	m, err := eaapi.ParseModel(model)
	if err != nil {
		return nil, err
	}
	if m.Ext == 0 {
		return nil, fmt.Errorf("model %q has no datecode", model)
	}
	data := body
	if hasInfo {
		if data, err = eaapi.Crypt(data, eainfo, s.secret); err != nil {
			return nil, err
		}
	}
	if compress == "lz77" {
		if data, err = eaapi.Decompress(data); err != nil {
			return nil, err
		}
	}
	p := &Protocol{Model: m, Method: method, ClientIP: ip, IsText: len(data) > 0 && data[0] == '<'}
	s.log.Debugf("Method %s Model %s compressed %v eainfo %s client ip %s", method, m, compress == "lz77", eainfo, ip)
	root, _, err := eaapi.Decode(data)
	if err != nil {
		return nil, err
	}
	p.PCBID, p.HasPCBID = root.Lookup("srcid")
	p.Tag = root.Attr("tag")
	p.Req = root
	s.log.Debugf("Eamuse %s %s request", m, method)
	if s.log.Enabled(logging.Debug) {
		s.log.Debugf("%s", redactEamuseXML(root.String()))
	}
	return p, nil
}

func (s *Servlet) handle(w http.ResponseWriter, r *http.Request, model, method string, body []byte) {
	ctx := r.Context()
	ip := httpx.ClientIP(r)
	module := strings.SplitN(method, ".", 2)[0]
	eainfo, hasInfo := r.Header.Get("x-eamuse-info"), len(r.Header.Values("x-eamuse-info")) > 0

	p, err := s.parse(model, method, body, eainfo, hasInfo, r.Header.Get("x-compress"), ip)
	if err != nil {
		s.log.Errorf("Failed to parse %s - %s request: %v", model, method, err)
		s.fault(w, module, eaapi.FaultMalformedRequest, eainfo, hasInfo)
		return
	}
	if !s.cfg.Server.AllowUnregisteredSerials() && s.data.Arcade.GetBemaniMachine(ctx, p.PCBID) == nil {
		s.log.Warnf("Unknown PCBID %s running %s tried to access %s", p.PCBID, p.Model, p.Method)
		s.fault(w, module, eaapi.FaultEARegistrationNeeded, eainfo, hasInfo)
		return
	}
	d, ok := s.dispatchers[p.Model.GameCode]
	if !ok {
		s.log.Warnf("Unsupported game %s", p.Model.GameCode)
		s.fault(w, module, eaapi.FaultGameUnsupported, eainfo, hasInfo)
		return
	}
	ver := d.GameVersion(p)
	switch ver {
	case -1:
		s.log.Errorf("%s does not dispatch %d (too old)", p.Model.GameCode, p.Model.Ext)
		s.fault(w, module, eaapi.FaultGameOld, eainfo, hasInfo)
		return
	case -2:
		s.log.Errorf("%s does not dispatch %d (too new)", p.Model.GameCode, p.Model.Ext)
		s.fault(w, module, eaapi.FaultGameUnsupported, eainfo, hasInfo)
		return
	}

	resp, err := s.dispatch(ctx, d, p, ver)
	if err != nil {
		s.log.Errorf("Error with %s dispatching %s - %v", p.Model.GameCode, p.Method, err)
		s.fault(w, module, eaapi.FaultBadGame, eainfo, hasInfo)
		return
	}
	if resp == nil {
		s.log.Warnf("%s returned no data for %s", p.Model.GameCode, p.Method)
		s.empty(w, module, eainfo, hasInfo)
		return
	}
	if resp.Name != "response" {
		if _, ok := resp.Lookup("status"); !ok {
			resp.Set("status", "0")
		}
		root := eaapi.V("response")
		if p.HasPCBID {
			root.Set("dstid", p.PCBID)
		}
		resp = root.Append(resp)
	} else if _, ok := resp.Lookup("dstid"); p.HasPCBID && !ok {
		resp.Set("dstid", p.PCBID)
	}
	if s.log.Enabled(logging.Debug) {
		s.log.Debugf("Eamuse response: %s", redactEamuseXML(resp.String()))
	}
	var enc []byte
	if p.IsText {
		enc, err = eaapi.EncodeText(resp, eaapi.EncShiftJIS)
	} else {
		enc, err = eaapi.Encode(resp, eaapi.EncShiftJIS)
	}
	if err != nil {
		s.log.Errorf("Failed to encode %s response for %s: %v", p.Model.GameCode, p.Method, err)
		s.fault(w, module, eaapi.FaultBadGame, eainfo, hasInfo)
		return
	}
	s.send(w, enc, eainfo, hasInfo)
}

func (s *Servlet) dispatch(ctx context.Context, d Dispatcher, p *Protocol, ver int) (n *eaapi.Node, err error) {
	defer func() {
		if rec := recover(); rec != nil {
			s.log.Errorf("panic in %s %s: %v\n%s", p.Model.GameCode, p.Method, rec, debug.Stack())
			n, err = nil, fmt.Errorf("panic: %v", rec)
		}
	}()
	return d.Dispatch(ctx, p, ver)
}

// send is gen_resp. A crypt failure here can't happen: the same info
// already decrypted the request (fault replies to a bad info are sent plain).
func (s *Servlet) send(w http.ResponseWriter, packet []byte, eainfo string, hasInfo bool) {
	if hasInfo {
		if c, err := eaapi.Crypt(packet, eainfo, s.secret); err == nil {
			packet = c
		}
	}
	w.Header().Set("x-compress", "none")
	if eainfo != "" {
		w.Header().Set("x-eamuse-info", eainfo)
	}
	httpx.Raw(w, packet)
}

// fault is gen_fault_resp: always binary.
func (s *Servlet) fault(w http.ResponseWriter, module, fault, eainfo string, hasInfo bool) {
	root := eaapi.V("response", "fault", fault).Append(eaapi.V(module))
	enc, _ := eaapi.Encode(root, eaapi.EncShiftJIS)
	s.send(w, enc, eainfo, hasInfo)
}

// empty is gen_empty_resp.
func (s *Servlet) empty(w http.ResponseWriter, module, eainfo string, hasInfo bool) {
	root := eaapi.V("response").Append(eaapi.V(module))
	enc, _ := eaapi.Encode(root, eaapi.EncShiftJIS)
	s.send(w, enc, eainfo, hasInfo)
}
