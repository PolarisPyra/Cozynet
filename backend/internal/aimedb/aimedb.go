// Package aimedb is core/aimedb.py and core/adb_handlers: the AimeDB TCP
// service (AES-128-ECB framed packets) for card lookups and registration.
package aimedb

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
)

// Header sizes and command codes.
const (
	HeaderSize    = 0x20
	CmdGoodbye    = 0x66
	headerMagic   = 0xa13e
	defaultSegaSN = 0x04030201
)

// ADBStatus values.
const (
	StatusUnknown     = 0
	StatusGood        = 1
	StatusBanSysUser  = 4
	StatusBanSys      = 5
	StatusLockUser    = 10
	maxADBStatusValue = 10
)

var logStatusNames = []string{"NONE", "START", "CONTINUE", "END", "OTHER"}

// errClose ends the connection: the Python handler raised outside any
// try block and asyncio closed the transport.
type errClose struct{ msg string }

func (e *errClose) Error() string { return e.msg }

func closeErr(format string, args ...any) error { return &errClose{fmt.Sprintf(format, args...)} }

// headerError is ADBHeaderException.
type headerError struct{ msg string }

func (e *headerError) Error() string { return e.msg }

// Header is ADBHeader.
type Header struct {
	Magic       uint16
	ProtocolVer uint16
	Cmd         uint16
	Length      uint16
	Status      uint16
	GameID      string
	StoreID     uint32
	KeychipID   string
}

var (
	gameIDRe  = regexp.MustCompile(`^S[0-9A-Z]{3}P?$`)
	keychipRe = regexp.MustCompile(`^A[0-9]{2}[A-Z][0-9]{2}[A-HJ-NP-Z][0-9]{4}$`)
)

func decodeField(b []byte) (string, error) {
	if !utf8.Valid(b) {
		return "", closeErr("'utf-8' codec can't decode bytes %x", b)
	}
	return strings.ReplaceAll(string(b), "\x00", ""), nil
}

// ParseHeader is ADBHeader.from_data. A *headerError is an
// ADBHeaderException (answered with a default response); any other error
// closed the connection.
func ParseHeader(data []byte) (*Header, error) {
	if len(data) < HeaderSize {
		return nil, closeErr("unpack_from requires a buffer of at least 32 bytes for unpacking 32 bytes at offset 0 (actual buffer size is %d)", len(data))
	}
	h := &Header{
		Magic:       binary.LittleEndian.Uint16(data[0:]),
		ProtocolVer: binary.LittleEndian.Uint16(data[2:]),
		Cmd:         binary.LittleEndian.Uint16(data[4:]),
		Length:      binary.LittleEndian.Uint16(data[6:]),
		Status:      binary.LittleEndian.Uint16(data[8:]),
		StoreID:     binary.LittleEndian.Uint32(data[16:]),
	}
	if h.Status > maxADBStatusValue {
		return nil, &headerError{fmt.Sprintf("Status is incorrect! %d is not a valid ADBStatus", h.Status)}
	}
	var err error
	if h.GameID, err = decodeField(data[10:16]); err != nil {
		return nil, err
	}
	if h.KeychipID, err = decodeField(data[20:32]); err != nil {
		return nil, err
	}
	if h.Cmd != CmdGoodbye {
		if err := h.validate(); err != nil {
			return nil, err
		}
	}
	if int(h.Length) > len(data) {
		return nil, &headerError{fmt.Sprintf("Length is incorrect! Expect %d, got %d", h.Length, len(data))}
	}
	return h, nil
}

func (h *Header) validate() error {
	switch {
	case h.Magic != headerMagic:
		return &headerError{fmt.Sprintf("Magic %d != 0xa13e", h.Magic)}
	case h.ProtocolVer < 0x1000:
		return &headerError{fmt.Sprintf("Protocol version 0x%x is invalid!", h.ProtocolVer)}
	case !gameIDRe.MatchString(h.GameID):
		return &headerError{fmt.Sprintf("Game ID %s is invalid!", h.GameID)}
	case h.StoreID == 0:
		return &headerError{"Store ID cannot be 0!"}
	case !keychipRe.MatchString(h.KeychipID):
		return &headerError{fmt.Sprintf("Keychip ID %s is invalid!", h.KeychipID)}
	}
	return nil
}

func (h *Header) repr() string {
	return fmt.Sprintf("{'magic': %d, 'protocol_ver': %d, 'cmd': %d, 'length': %d, 'status': <ADBStatus.%d>, 'game_id': '%s', 'store_id': %d, 'keychip_id': '%s'}",
		h.Magic, h.ProtocolVer, h.Cmd, h.Length, h.Status, h.GameID, h.StoreID, h.KeychipID)
}

func padded(s string, n int) ([]byte, error) {
	if len(s) > n {
		return nil, closeErr("string %q is too long for %d bytes", s, n)
	}
	b := make([]byte, n)
	copy(b, s)
	return b, nil
}

// Make is ADBHeader.make; Cmd is the response code.
func (h *Header) Make() ([]byte, error) {
	game, err := padded(h.GameID, 6)
	if err != nil {
		return nil, err
	}
	kc, err := padded(h.KeychipID, 12)
	if err != nil {
		return nil, err
	}
	out := make([]byte, 0, HeaderSize)
	out = binary.LittleEndian.AppendUint16(out, h.Magic)
	out = binary.LittleEndian.AppendUint16(out, h.ProtocolVer)
	out = binary.LittleEndian.AppendUint16(out, h.Cmd)
	out = binary.LittleEndian.AppendUint16(out, h.Length)
	out = binary.LittleEndian.AppendUint16(out, h.Status)
	out = append(out, game...)
	out = binary.LittleEndian.AppendUint32(out, h.StoreID)
	return append(out, kc...), nil
}

// respHeader is ADBBaseResponse.from_req.
func respHeader(req *Header, code uint16, length uint16) *Header {
	return &Header{Magic: headerMagic, ProtocolVer: req.ProtocolVer, Cmd: code, Length: length, Status: StatusGood,
		GameID: req.GameID, StoreID: req.StoreID, KeychipID: req.KeychipID}
}

// defaultResponse is ADBBaseResponse().make().
func defaultResponse() []byte {
	b, _ := (&Header{Magic: headerMagic, ProtocolVer: 0x3087, Cmd: 0, Length: HeaderSize, Status: StatusGood,
		GameID: "SXXX", StoreID: 1, KeychipID: "A69E01A8888"}).Make()
	return b
}

// withBody sets the header length to cover body and joins them.
func withBody(h *Header, body []byte) ([]byte, error) {
	h.Length = uint16(HeaderSize + len(body))
	head, err := h.Make()
	if err != nil {
		return nil, err
	}
	return append(head, body...), nil
}

func need(data []byte, n int, what string) error {
	if len(data) < n {
		return closeErr("unpack_from requires a buffer of at least %d bytes for unpacking %s (actual buffer size is %d)", n, what, len(data))
	}
	return nil
}

func i32(v int64) ([]byte, error) {
	if v < -1<<31 || v >= 1<<31 {
		return nil, closeErr("%d out of range for Int32sl", v)
	}
	return binary.LittleEndian.AppendUint32(nil, uint32(int32(v))), nil
}

func u32(v int64) ([]byte, error) {
	if v < 0 || v >= 1<<32 {
		return nil, closeErr("%d out of range for Int32ul", v)
	}
	return binary.LittleEndian.AppendUint32(nil, uint32(v)), nil
}

type handlerFunc func(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error)

type handlerEntry struct {
	fn   handlerFunc
	resp uint16
	name string
}

// Defaults for Server.IdleTimeout and Server.WriteTimeout. The Python server
// had no timeouts; cabinets reconnect when a connection is closed, so an idle
// limit only drops connections nobody is using.
const (
	DefaultIdleTimeout  = 10 * time.Minute
	DefaultWriteTimeout = 30 * time.Second
	DefaultMaxConns     = 256
)

// Server is AimedbServlette.
type Server struct {
	Cfg  *config.Core
	Data *store.Data
	Log  *logging.Logger

	key      []byte
	handlers map[uint16]handlerEntry
	now      func() time.Time

	// IdleTimeout closes a connection that sends nothing for this long, and
	// WriteTimeout bounds sending one response. Zero disables either.
	IdleTimeout  time.Duration
	WriteTimeout time.Duration
	// MaxConns caps concurrent TCP connections; zero uses DefaultMaxConns.
	MaxConns int

	mu    sync.Mutex
	ln    net.Listener
	conns map[net.Conn]struct{}
	wg    sync.WaitGroup
}

// New is AimedbServlette.__init__. An empty aimedb.key is an error (Python
// logged "!!!KEY NOT SET!!!" and exited).
func New(cfg *config.Core, data *store.Data) (*Server, error) {
	s := &Server{Cfg: cfg, Data: data, now: time.Now, conns: map[net.Conn]struct{}{},
		IdleTimeout: DefaultIdleTimeout, WriteTimeout: DefaultWriteTimeout, MaxConns: DefaultMaxConns,
		Log: logging.New(cfg.Server.LogDir(), "aimedb", "Aimedb", cfg.Aimedb.Loglevel())}
	if cfg.Aimedb.Key() == "" {
		s.Log.Errorf("!!!KEY NOT SET!!!")
		return nil, errors.New("aimedb key not set")
	}
	s.key = []byte(cfg.Aimedb.Key())
	s.handlers = map[uint16]handlerEntry{
		0x01: {s.handleFelicaLookup, 0x03, "felica_lookup"},
		0x02: {s.handleFelicaRegister, 0x03, "felica_register"},
		0x04: {s.handleLookup, 0x06, "lookup"},
		0x05: {s.handleRegister, 0x06, "register"},
		0x07: {s.handleStatusLog, 0x08, "status_log"},
		0x09: {s.handleLog, 0x0A, "aime_log"},
		0x0B: {s.handleCampaign, 0x0C, "campaign"},
		0x0D: {s.handleCampaignClear, 0x0E, "campaign_clear"},
		0x0F: {s.handleLookupEx, 0x10, "lookup_ex"},
		0x11: {s.handleFelicaLookupEx, 0x12, "felica_lookup_ex"},
		0x13: {s.handleLogEx, 0x14, "aime_log_ex"},
		0x64: {s.handleHello, 0x65, "hello"},
	}
	return s, nil
}

// Addr is the listen address: aimedb.listen_address, else
// server.listen_address, with aimedb.port.
func (s *Server) Addr() string {
	host := s.Cfg.Aimedb.ListenAddress()
	if host == "" {
		host = s.Cfg.Server.ListenAddress()
	}
	return net.JoinHostPort(host, strconv.Itoa(s.Cfg.Aimedb.Port()))
}

// Start is AimedbServlette.start: listen on Addr and serve in the
// background.
func (s *Server) Start() error {
	s.Log.Infof("Start on port %d", s.Cfg.Aimedb.Port())
	ln, err := net.Listen("tcp", s.Addr())
	if err != nil {
		s.Log.Errorf("Failed to listen on %s: %v", s.Addr(), err)
		return err
	}
	go s.Serve(ln)
	return nil
}

// Serve accepts connections on ln until it is closed.
func (s *Server) Serve(ln net.Listener) error {
	s.mu.Lock()
	s.ln = ln
	s.mu.Unlock()
	maxConns := s.MaxConns
	if maxConns <= 0 {
		maxConns = DefaultMaxConns
	}
	sem := make(chan struct{}, maxConns)
	for {
		c, err := ln.Accept()
		if err != nil {
			return err
		}
		select {
		case sem <- struct{}{}:
		default:
			s.Log.Warnf("Connection limit (%d) reached, rejecting %s", maxConns, peerIP(c))
			c.Close()
			continue
		}
		s.mu.Lock()
		s.conns[c] = struct{}{}
		s.mu.Unlock()
		s.wg.Add(1)
		go func() {
			defer func() {
				<-sem
				s.mu.Lock()
				delete(s.conns, c)
				s.mu.Unlock()
				s.wg.Done()
			}()
			s.serveConn(c)
		}()
	}
}

// Close stops the listener and drops open connections.
func (s *Server) Close() error {
	s.mu.Lock()
	var err error
	if s.ln != nil {
		err = s.ln.Close()
	}
	for c := range s.conns {
		c.Close()
	}
	s.mu.Unlock()
	s.wg.Wait()
	return err
}

func peerIP(c net.Conn) string {
	host, _, err := net.SplitHostPort(c.RemoteAddr().String())
	if err != nil {
		return c.RemoteAddr().String()
	}
	return host
}

// serveConn is dataReceived: one read of up to 4096 bytes is one request.
func (s *Server) serveConn(c net.Conn) {
	defer c.Close()
	addr := peerIP(c)
	s.Log.Debugf("Connection made from %s", addr)
	buf := make([]byte, 4096)
	for {
		if s.IdleTimeout > 0 {
			_ = c.SetReadDeadline(time.Now().Add(s.IdleTimeout))
		}
		n, err := c.Read(buf)
		if n == 0 {
			if err == nil {
				continue
			}
			var ne net.Error
			if errors.Is(err, io.EOF) {
				s.Log.Debugf("Connection closed")
			} else if errors.As(err, &ne) && ne.Timeout() {
				s.Log.Debugf("Connection from %s idle, disconnecting", addr)
			} else {
				s.Log.Debugf("Connection reset, disconnecting")
			}
			return
		}
		data := append([]byte(nil), buf[:n]...)
		if s.WriteTimeout > 0 {
			_ = c.SetWriteDeadline(time.Now().Add(s.WriteTimeout))
		}
		keep, perr := s.processData(context.Background(), data, addr, c)
		if perr != nil {
			s.Log.Errorf("Unhandled exception in client_connected_cb: %v", perr)
			return
		}
		if !keep {
			return
		}
	}
}

func ecb(block cipher.Block, data []byte, encrypt bool) ([]byte, error) {
	bs := block.BlockSize()
	if len(data)%bs != 0 {
		return nil, fmt.Errorf("Data must be aligned to block boundary in ECB mode")
	}
	out := make([]byte, len(data))
	for i := 0; i < len(data); i += bs {
		if encrypt {
			block.Encrypt(out[i:i+bs], data[i:i+bs])
		} else {
			block.Decrypt(out[i:i+bs], data[i:i+bs])
		}
	}
	return out, nil
}

// processData is AimedbServlette.process_data. keep is false after a
// goodbye; an error closes the connection.
func (s *Server) processData(ctx context.Context, data []byte, addr string, w net.Conn) (keep bool, err error) {
	defer func() {
		if p := recover(); p != nil {
			err = fmt.Errorf("panic: %v", p)
		}
	}()
	block, err := aes.NewCipher(s.key)
	if err != nil {
		return false, fmt.Errorf("Incorrect AES key length (%d bytes)", len(s.key))
	}
	decrypted, err := ecb(block, data, false)
	if err != nil {
		s.Log.Errorf("Failed to decrypt %x because %v", data, err)
		return true, nil
	}
	s.Log.Debugf("%s wrote %x", addr, decrypted)

	head, err := ParseHeader(decrypted)
	if err != nil {
		var he *headerError
		if !errors.As(err, &he) {
			return false, err
		}
		s.Log.Errorf("Error parsing ADB header: %v", err)
		enc, _ := ecb(block, defaultResponse(), true)
		if _, werr := w.Write(enc); werr != nil {
			return false, nil
		}
		return true, nil
	}

	if head.KeychipID == "ABCD1234567" || head.StoreID == 0xfff0 {
		s.Log.Warnf("Request from uninitialized AMLib: %s", head.repr())
	}
	if head.Cmd == CmdGoodbye {
		s.Log.Infof("Goodbye")
		return false, nil
	}

	entry, ok := s.handlers[head.Cmd]
	if !ok {
		// handle_default with resp_code None: building the response raised.
		s.Log.Warnf("No handler for cmd 0x%x", head.Cmd)
		return false, errors.New("ADBHeader.make: response_code is None")
	}
	if head.Cmd != 0x64 && !s.Cfg.Server.AllowUnregisteredSerials() {
		if s.Data.Arcade.GetMachine(ctx, head.KeychipID, 0) == nil {
			s.Log.Warnf("Rejected %s from unregistered keychip %s (%s) @ %s", entry.name, head.KeychipID, head.GameID, addr)
			return false, nil
		}
	}
	if entry.resp > 0 {
		s.Log.Infof("%s from %s (%s) @ %s", entry.name, head.KeychipID, head.GameID, addr)
	}
	resp, err := entry.fn(ctx, decrypted, head, entry.resp)
	if err != nil {
		return false, err
	}
	enc, err := ecb(block, resp, true)
	if err != nil {
		s.Log.Errorf("Failed to encrypt %x because %v", resp, err)
		return true, nil
	}
	s.Log.Debugf("Response %x", resp)
	if _, err := w.Write(enc); err != nil {
		return false, nil
	}
	return true, nil
}

// handleDefault is handle_default (also hello).
func (s *Server) handleDefault(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	return respHeader(h, respCode, HeaderSize).Make()
}

func (s *Server) handleHello(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	return s.handleDefault(ctx, data, h, respCode)
}

// mku32date packs a datetime as ((year-1900)*100+month)*10000 + day*100 + hour.
func mku32date(t time.Time) int64 {
	return int64(t.Day()*100+t.Hour()) + int64(((t.Year()-1900)*100)+int(t.Month()))*10000
}

func makeCampaign(id int64, name string, dates [5]int64) ([]byte, error) {
	if len(name) > 128 {
		return nil, closeErr("negative count")
	}
	out, err := u32(id)
	if err != nil {
		return nil, err
	}
	nb := make([]byte, 128)
	copy(nb, name)
	out = append(out, nb...)
	for _, d := range dates {
		b, err := u32(d)
		if err != nil {
			return nil, err
		}
		out = append(out, b...)
	}
	return append(out, make([]byte, 8)...), nil
}

// handleCampaign is handle_campaign.
func (s *Server) handleCampaign(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	if h.ProtocolVer >= 0x3030 {
		type camp struct {
			id    int64
			name  string
			dates [5]int64
		}
		camps := make([]camp, 3)
		rows := s.Data.Base.GetActiveCampaignsByGame(ctx, h.GameID)
		now := s.now()
		day := 24 * time.Hour
		defaults := []struct {
			col string
			def time.Time
		}{
			{"announce_date", now.Add(-7 * day)},
			{"start_date", now.Add(-5 * day)},
			{"end_date", now.Add(5 * day)},
			{"distrib_start_date", now.Add(-4 * day)},
			{"distrib_end_date", now.Add(7 * day)},
		}
		for x, row := range rows {
			name, ok := row.Get("name").(string)
			if !ok {
				return nil, closeErr("'NoneType' object has no attribute 'encode'")
			}
			c := camp{id: row.Int("id"), name: name}
			for i, d := range defaults {
				t := d.def
				if v, ok := row.Get(d.col).(time.Time); ok {
					t = v
				}
				c.dates[i] = mku32date(t)
			}
			camps[x] = c
			if x >= 2 {
				break
			}
		}
		var body []byte
		for _, c := range camps {
			b, err := makeCampaign(c.id, c.name, c.dates)
			if err != nil {
				return nil, err
			}
			body = append(body, b...)
		}
		return withBody(respHeader(h, 0x0C, 0x200), body)
	}

	if err := need(data, 0x24, "4 bytes at offset 32"); err != nil {
		return nil, err
	}
	campaignID := binary.LittleEndian.Uint32(data[0x20:])
	s.Log.Infof("Legacy campaign request for campaign (%d,) (protocol version 0x%x)", campaignID, h.ProtocolVer)
	// ADBOldCampaignRequest stored the id as a 1-tuple, which the campaign
	// query cannot bind: get_campaign_by_id failed and the info fields
	// stayed 0.
	s.Log.Errorf("Failed to look up campaign (%d,): campaign id is a tuple", campaignID)
	return withBody(respHeader(h, 0x0C, 0x30), make([]byte, 16))
}

// handleCampaignClear is handle_campaign_clear.
func (s *Server) handleCampaignClear(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	if err := need(data, 0x24, "4 bytes at offset 32"); err != nil {
		return nil, err
	}
	aimeID := int32(binary.LittleEndian.Uint32(data[0x20:]))
	// ADBCampaignClearRequest stored aime_id as a 1-tuple, so the progress
	// query failed and all three entries stay zero.
	s.Log.Errorf("Failed to look up campaign progress for aime_id (%d,): aime_id is a tuple", aimeID)
	return withBody(respHeader(h, 0x0E, 0x50), make([]byte, 3*16))
}

// lookupRequest is ADBLookupRequest.
type lookupRequest struct {
	accessCode   string
	serialNumber uint32
}

func parseLookup(data []byte) (*lookupRequest, error) {
	if err := need(data, 0x30, "6 bytes at offset 42"); err != nil {
		return nil, err
	}
	company := int8(data[0x2A])
	if company < 0 || company > 4 {
		return nil, closeErr("Invalid company code - %d is not a valid CompanyCodes", company)
	}
	return &lookupRequest{
		accessCode:   hex.EncodeToString(data[0x20:0x2A]),
		serialNumber: binary.LittleEndian.Uint32(data[0x2C:]),
	}, nil
}

// lookupResponse is ADBLookupResponse.make (0x06).
func lookupResponse(h *Header, userID int64, status uint16) ([]byte, error) {
	uid, err := i32(userID)
	if err != nil {
		return nil, err
	}
	rh := respHeader(h, 0x06, 0x30)
	rh.Status = status
	body := append(uid, 0) // portal_reg NO_REG
	return withBody(rh, append(body, make([]byte, 11)...))
}

// lookupExResponse is ADBLookupExResponse.make (0x10).
func lookupExResponse(h *Header, userID int64, status uint16, authKey []byte) ([]byte, error) {
	uid, err := i32(userID)
	if err != nil {
		return nil, err
	}
	if len(authKey) != 256 {
		return nil, closeErr("Error in path (parsing) -> auth_key: expected 256 elements, found %d", len(authKey))
	}
	rh := respHeader(h, 0x10, 0x130)
	rh.Status = status
	body := append(uid, 0, 0, 0, 0)
	body = append(body, authKey...)
	body = binary.LittleEndian.AppendUint32(body, 0xFFFFFFFF)
	body = binary.LittleEndian.AppendUint32(body, 0xFFFFFFFF)
	return withBody(rh, body)
}

func cardStatus(banned, locked bool) uint16 {
	switch {
	case banned && locked:
		return StatusBanSysUser
	case banned:
		return StatusBanSys
	case locked:
		return StatusLockUser
	}
	return StatusGood
}

func deref(b *bool) bool { return b != nil && *b }

// handleLookup is handle_lookup.
func (s *Server) handleLookup(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	req, err := parseLookup(data)
	if err != nil {
		return nil, err
	}
	if req.accessCode == "00000000000000000000" {
		s.Log.Warnf("All-zero access code from %s", h.KeychipID)
		return lookupResponse(h, -1, StatusBanSys)
	}
	userID, found := s.Data.Card.GetUserIdFromCard(ctx, req.accessCode)
	banned := deref(s.Data.Card.GetCardBanned(ctx, req.accessCode))
	locked := deref(s.Data.Card.GetCardLocked(ctx, req.accessCode))
	if found && userID > 0 && !banned && s.Data.Perm != nil && s.Data.Perm.IsUserCabinetRestricted(ctx, userID, store.GameKeyFromCode(h.GameID)) {
		banned = true
	}
	retID := int64(-1)
	if found {
		retID = userID
	}
	s.Log.Infof("access_code %s -> user_id %d", req.accessCode, retID)
	if found && userID > 0 && !banned && !locked {
		s.Data.Card.UpdateCardLastLogin(ctx, req.accessCode)
		if (strings.HasPrefix(req.accessCode, "010") || strings.HasPrefix(req.accessCode, "3")) && req.serialNumber != defaultSegaSN {
			if card := s.Data.Card.GetCardByAccessCode(ctx, req.accessCode); card != nil && card.IsNil("chip_id") {
				s.Data.Card.SetChipIdByAccessCode(ctx, req.accessCode, int64(req.serialNumber))
				s.Log.Infof("Attempt to set chip id to %08X for access code %s", req.serialNumber, req.accessCode)
			}
		}
	}
	return lookupResponse(h, retID, cardStatus(banned, locked))
}

// authKey is the 256 byte zero-padded Sega auth key, or zeros when no key
// could be made.
func (s *Server) authKey(userID int64, h *Header) []byte {
	key := make([]byte, 256)
	tok, ok := CreateSegaAuthKey(s.Log, userID, h.GameID, int64(h.StoreID), h.KeychipID, s.Cfg.Aimedb.IDSecret(), int64(s.Cfg.Aimedb.IDLifetimeSeconds()), s.now())
	if !ok {
		return key
	}
	s.Log.Debugf("Generated auth token for user %d", userID)
	if len(tok) > 256 {
		return []byte(tok)
	}
	copy(key, tok)
	return key
}

// handleLookupEx is handle_lookup_ex.
func (s *Server) handleLookupEx(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	req, err := parseLookup(data)
	if err != nil {
		return nil, err
	}
	if req.accessCode == "00000000000000000000" {
		s.Log.Warnf("All-zero access code from %s", h.KeychipID)
		return lookupExResponse(h, -1, StatusBanSys, make([]byte, 256))
	}
	userID, found := s.Data.Card.GetUserIdFromCard(ctx, req.accessCode)
	banned := deref(s.Data.Card.GetCardBanned(ctx, req.accessCode))
	locked := deref(s.Data.Card.GetCardLocked(ctx, req.accessCode))
	if found && userID > 0 && !banned && s.Data.Perm != nil && s.Data.Perm.IsUserCabinetRestricted(ctx, userID, store.GameKeyFromCode(h.GameID)) {
		banned = true
	}
	retID := int64(-1)
	if found {
		retID = userID
	}
	s.Log.Infof("access_code %s -> user_id %d", req.accessCode, retID)
	key := make([]byte, 256)
	if found && userID > 0 && !banned && !locked && s.Cfg.Aimedb.IDSecret() != "" {
		key = s.authKey(userID, h)
	}
	if found && userID > 0 && !banned && !locked {
		s.Data.Card.UpdateCardLastLogin(ctx, req.accessCode)
	}
	return lookupExResponse(h, retID, cardStatus(banned, locked), key)
}

// felicaRequest is ADBFelicaLookupRequest.
type felicaRequest struct{ idm, pmm string }

func parseFelica(data []byte) (*felicaRequest, error) {
	if err := need(data, 0x30, "16 bytes at offset 32"); err != nil {
		return nil, err
	}
	return &felicaRequest{
		idm: strings.ToUpper(strconv.FormatUint(binary.BigEndian.Uint64(data[0x20:]), 16)),
		pmm: strings.ToUpper(strconv.FormatUint(binary.BigEndian.Uint64(data[0x28:]), 16)),
	}, nil
}

func zfill16(s string) string {
	if len(s) >= 16 {
		return s
	}
	return strings.Repeat("0", 16-len(s)) + s
}

func acBytes(ac string) ([]byte, error) {
	b, err := hex.DecodeString(ac)
	if err != nil {
		return nil, closeErr("non-hexadecimal number found in fromhex() arg")
	}
	if len(b) != 10 {
		return nil, closeErr("Error in path (building) -> access_code: expected 10 elements, found %d", len(b))
	}
	return b, nil
}

// felicaLookupResponse is ADBFelicaLookupResponse.make (0x03).
func felicaLookupResponse(h *Header, ac string, status uint16) ([]byte, error) {
	acb, err := acBytes(ac)
	if err != nil {
		return nil, err
	}
	rh := respHeader(h, 0x03, 0x30)
	rh.Status = status
	body := append(make([]byte, 4), acb...)
	return withBody(rh, append(body, 0, 0))
}

// felicaLookupExResponse is ADBFelicaLookupExResponse.make (0x12).
func felicaLookupExResponse(h *Header, userID int64, ac string, status uint16, authKey []byte) ([]byte, error) {
	uid, err := i32(userID)
	if err != nil {
		return nil, err
	}
	acb, err := acBytes(ac)
	if err != nil {
		return nil, err
	}
	if len(authKey) != 256 {
		return nil, closeErr("Error in path (building) -> auth_key: expected 256 elements, found %d", len(authKey))
	}
	rh := respHeader(h, 0x12, 0x130)
	rh.Status = status
	body := append(uid, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF)
	body = append(body, acb...)
	body = append(body, 0, 1) // portal_status NO_REG, company SEGA
	body = append(body, make([]byte, 8)...)
	return withBody(rh, append(body, authKey...))
}

// handleFelicaLookup is handle_felica_lookup.
func (s *Server) handleFelicaLookup(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	req, err := parseFelica(data)
	if err != nil {
		return nil, err
	}
	idm := zfill16(req.idm)
	if idm == "0000000000000000" {
		s.Log.Warnf("All-zero IDm from %s", h.KeychipID)
		return felicaLookupResponse(h, "00000000000000000000", StatusBanSys)
	}
	var ac string
	if card := s.Data.Card.GetCardByIdm(ctx, idm); card == nil || card.Len() == 0 {
		ac, err = store.ToAccessCode(idm)
		if err != nil {
			return nil, closeErr("%v", err)
		}
		if test := s.Data.Card.GetCardByAccessCode(ctx, ac); test != nil && test.Len() > 0 && (test.IsNil("idm") || test.Str("idm") == "") {
			s.Data.Card.SetIdmByAccessCode(ctx, ac, idm)
		}
	} else {
		ac = card.Str("access_code")
	}
	s.Log.Infof("idm %s pmm %s -> access_code %s", idm, zfill16(req.pmm), ac)
	return felicaLookupResponse(h, ac, StatusGood)
}

// register creates a user and card atomically inside a transaction so a
// failed card insert does not leave an orphaned aime_user row.
func (s *Server) register(ctx context.Context, ac string) int64 {
	var userID int64 = -1
	err := s.Data.DB.Tx(ctx, func(tx pgx.Tx) error {
		var uid int64
		if err := tx.QueryRow(ctx, `INSERT INTO aime_user (username, email, password, permissions) VALUES (NULL, NULL, NULL, 1) RETURNING id`).Scan(&uid); err != nil {
			return fmt.Errorf("create user: %w", err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO aime_card ("user", access_code) VALUES ($1, $2)`, uid, ac); err != nil {
			return fmt.Errorf("create card: %w", err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO diana_user_roles ("user", role_id) SELECT $1, id FROM diana_roles WHERE name = 'member' ON CONFLICT ("user", role_id) DO NOTHING`, uid); err != nil {
			return fmt.Errorf("assign member role: %w", err)
		}
		userID = uid
		return nil
	})
	if err != nil {
		s.Log.Errorf("Failed to register card %s: %v", ac, err)
		return -1
	}
	return userID
}

// handleFelicaRegister is handle_felica_register.
func (s *Server) handleFelicaRegister(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	req, err := parseFelica(data)
	if err != nil {
		return nil, err
	}
	idm := zfill16(req.idm)
	if idm == "0000000000000000" {
		s.Log.Warnf("All-zero IDm from %s", h.KeychipID)
		return felicaLookupResponse(h, "00000000000000000000", StatusBanSys)
	}
	ac, err := store.ToAccessCode(req.idm)
	if err != nil {
		return nil, closeErr("%v", err)
	}
	if !s.Cfg.Server.AllowUserRegistration() {
		s.Log.Infof("Registration blocked!: access code %s (IDm: %s PMm: %s)", ac, req.idm, req.pmm)
		// user_id was never assigned on this path: the "user_id > 0" check
		// raised UnboundLocalError and the connection was dropped.
		return nil, closeErr("cannot access local variable 'user_id' where it is not associated with a value")
	}
	userID := s.register(ctx, ac)
	s.Log.Infof("Register access code %s (IDm: %s PMm: %s) -> user_id %d", ac, req.idm, req.pmm, userID)
	if userID > 0 {
		s.Data.Card.UpdateCardLastLogin(ctx, ac)
	}
	return felicaLookupResponse(h, ac, StatusGood)
}

// handleFelicaLookupEx is handle_felica_lookup_ex.
func (s *Server) handleFelicaLookupEx(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	if err := need(data, 0x6C, "44 bytes at offset 64"); err != nil {
		return nil, err
	}
	if c := data[0x40+40]; c > 4 {
		return nil, closeErr("%d is not a valid CompanyCodes", c)
	}
	idm := zfill16(strings.ToUpper(strconv.FormatUint(binary.BigEndian.Uint64(data[0x30:]), 16)))
	dfc := strings.ToUpper(strconv.FormatUint(uint64(binary.BigEndian.Uint16(data[0x38:])), 16))
	if idm == "0000000000000000" {
		s.Log.Warnf("All-zero IDm from %s", h.KeychipID)
		return felicaLookupExResponse(h, -1, "00000000000000000000", StatusBanSys, make([]byte, 256))
	}
	var accessCode string
	var userID int64 = -1
	card := s.Data.Card.GetCardByIdm(ctx, idm)
	if card == nil || card.Len() == 0 {
		var err error
		if accessCode, err = store.ToAccessCode(idm); err != nil {
			return nil, closeErr("%v", err)
		}
		card = s.Data.Card.GetCardByAccessCode(ctx, accessCode)
		if card != nil && card.Len() > 0 {
			userID = card.Int("user")
			if card.IsNil("idm") || card.Str("idm") == "" {
				s.Data.Card.SetIdmByAccessCode(ctx, accessCode, idm)
			}
		}
	} else {
		userID = card.Int("user")
		accessCode = card.Str("access_code")
	}
	s.Log.Infof("idm %s dfc %s -> access_code %s user_id %d", idm, dfc, accessCode, userID)
	status := uint16(StatusGood)
	banned := false
	locked := false
	if userID > 0 {
		banned = card.Bool("is_banned") || (s.Data.Perm != nil && s.Data.Perm.IsUserCabinetRestricted(ctx, userID, store.GameKeyFromCode(h.GameID)))
		locked = card.Bool("is_locked")
		status = cardStatus(banned, locked)
	}
	key := make([]byte, 256)
	if userID > 0 && !banned && !locked && s.Cfg.Aimedb.IDSecret() != "" {
		key = s.authKey(userID, h)
	}
	if userID > 0 && !banned && !locked {
		s.Data.Card.UpdateCardLastLogin(ctx, accessCode)
	}
	return felicaLookupExResponse(h, userID, accessCode, status, key)
}

// handleRegister is handle_register.
func (s *Server) handleRegister(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	req, err := parseLookup(data)
	if err != nil {
		return nil, err
	}
	if req.accessCode == "00000000000000000000" {
		s.Log.Warnf("All-zero access code from %s", h.KeychipID)
		return lookupResponse(h, -1, StatusBanSys)
	}
	userID := int64(-1)
	if s.Cfg.Server.AllowUserRegistration() {
		userID = s.register(ctx, req.accessCode)
		s.Log.Infof("Register access code %s -> user_id %d", req.accessCode, userID)
	} else {
		s.Log.Infof("Registration blocked!: access code %s", req.accessCode)
	}
	if userID > 0 {
		if (strings.HasPrefix(req.accessCode, "010") || strings.HasPrefix(req.accessCode, "3")) && req.serialNumber != defaultSegaSN {
			s.Data.Card.SetChipIdByAccessCode(ctx, req.accessCode, int64(req.serialNumber))
			s.Log.Infof("Attempt to set chip id to %d for access code %s", req.serialNumber, req.accessCode)
		} else if strings.HasPrefix(req.accessCode, "0008") {
			idm, err := store.ToIdm(req.accessCode)
			if err != nil {
				return nil, closeErr("%v", err)
			}
			s.Data.Card.SetIdmByAccessCode(ctx, req.accessCode, idm)
			s.Log.Infof("Attempt to set IDm to %s for access code %s", idm, req.accessCode)
		}
	}
	status := uint16(StatusGood)
	if userID <= 0 {
		status = StatusBanSys // closest to "You cannot register"
	} else {
		s.Data.Card.UpdateCardLastLogin(ctx, req.accessCode)
	}
	return lookupResponse(h, userID, status)
}

func logStatus(v uint32) (string, error) {
	if v >= uint32(len(logStatusNames)) {
		return "", closeErr("%d is not a valid LogStatus", v)
	}
	return logStatusNames[v], nil
}

// handleStatusLog is handle_status_log.
func (s *Server) handleStatusLog(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	if err := need(data, 0x28, "8 bytes at offset 32"); err != nil {
		return nil, err
	}
	st, err := logStatus(binary.LittleEndian.Uint32(data[0x24:]))
	if err != nil {
		return nil, err
	}
	s.Log.Infof("User %d logged %s event", binary.LittleEndian.Uint32(data[0x20:]), st)
	return respHeader(h, respCode, HeaderSize).Make()
}

// handleLog is handle_log.
func (s *Server) handleLog(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	if err := need(data, 0x3C, "28 bytes at offset 32"); err != nil {
		return nil, err
	}
	st, err := logStatus(binary.LittleEndian.Uint32(data[0x24:]))
	if err != nil {
		return nil, err
	}
	s.Log.Infof("User %d logged %s event, credit_ct: %d bet_ct: %d won_ct: %d", binary.LittleEndian.Uint32(data[0x20:]), st,
		int32(binary.LittleEndian.Uint32(data[0x30:])), int32(binary.LittleEndian.Uint32(data[0x34:])), int32(binary.LittleEndian.Uint32(data[0x38:])))
	return respHeader(h, respCode, HeaderSize).Make()
}

const (
	numLogs     = 20
	logExLength = 48
)

// handleLogEx is handle_log_ex.
func (s *Server) handleLogEx(ctx context.Context, data []byte, h *Header, respCode uint16) ([]byte, error) {
	type amLogEx struct {
		aimeID                uint32
		status                string
		creditCt, betCt, wonC int32
	}
	logs := make([]amLogEx, 0, numLogs)
	for x := 0; x < numLogs; x++ {
		start := 0x20 + logExLength*x
		if len(data) < start+logExLength {
			return nil, closeErr("unpack requires a buffer of 48 bytes")
		}
		e := data[start : start+logExLength]
		st, err := logStatus(binary.LittleEndian.Uint32(e[4:]))
		if err != nil {
			return nil, err
		}
		logs = append(logs, amLogEx{binary.LittleEndian.Uint32(e[0:]), st,
			int32(binary.LittleEndian.Uint32(e[16:])), int32(binary.LittleEndian.Uint32(e[20:])), int32(binary.LittleEndian.Uint32(e[24:]))})
	}
	if err := need(data, 0x3E4, "4 bytes at offset 992"); err != nil {
		return nil, err
	}
	n := binary.LittleEndian.Uint32(data[0x3E0:])
	s.Log.Infof("Recieved %d or %d logs", n, len(logs))
	for x := uint32(0); x < n; x++ {
		if x >= numLogs {
			return nil, closeErr("list index out of range")
		}
		l := logs[x]
		s.Log.Debugf("User %d logged %s event, credit_ct: %d bet_ct: %d won_ct: %d", l.aimeID, l.status, l.creditCt, l.betCt, l.wonC)
	}
	body := bytes.Repeat([]byte{1}, numLogs)
	return withBody(respHeader(h, 0x14, 0x40), append(body, make([]byte, 12)...))
}

// segaClaims keeps the payload key order of the Python dict.
type segaClaims struct {
	AimeID    int64  `json:"aime_id"`
	Game      string `json:"game"`
	PlaceID   int64  `json:"place_id"`
	KeychipID string `json:"keychip_id"`
	Exp       int64  `json:"exp"`
}

func (c segaClaims) GetExpirationTime() (*jwt.NumericDate, error) {
	return jwt.NewNumericDate(time.Unix(c.Exp, 0)), nil
}
func (c segaClaims) GetIssuedAt() (*jwt.NumericDate, error)  { return nil, nil }
func (c segaClaims) GetNotBefore() (*jwt.NumericDate, error) { return nil, nil }
func (c segaClaims) GetIssuer() (string, error)              { return "", nil }
func (c segaClaims) GetSubject() (string, error)             { return "", nil }
func (c segaClaims) GetAudience() (jwt.ClaimStrings, error)  { return nil, nil }

// b64decodeLoose is base64.b64decode without validate.
func b64decodeLoose(s string) ([]byte, error) {
	clean := make([]byte, 0, len(s))
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '+' || c == '/' || c == '=' {
			clean = append(clean, c)
		}
	}
	if i := bytes.IndexByte(clean, '='); i >= 0 {
		end := i
		for end < len(clean) && clean[end] == '=' {
			end++
		}
		clean = clean[:end]
	}
	return base64.StdEncoding.DecodeString(string(clean))
}

// CreateSegaAuthKey is core/utils.py create_sega_auth_key: an HS256 JWT
// over {aime_id, game, place_id, keychip_id, exp} signed with the base64
// decoded secret. ok is false (and the error logged) where Python
// returned None.
func CreateSegaAuthKey(log *logging.Logger, aimeID int64, game string, placeID int64, keychipID, b64Secret string, expSeconds int64, now time.Time) (string, bool) {
	secret, err := b64decodeLoose(b64Secret)
	if err != nil {
		log.Errorf("Unknown exception occoured when encoding Sega Auth Key! Incorrect padding")
		return "", false
	}
	claims := segaClaims{AimeID: aimeID, Game: game, PlaceID: placeID, KeychipID: keychipID, Exp: now.Unix() + expSeconds}
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(secret)
	if err != nil {
		if errors.Is(err, jwt.ErrInvalidKey) || errors.Is(err, jwt.ErrInvalidKeyType) {
			log.Errorf("Failed to encode Sega Auth Key because the secret is invalid!")
		} else {
			log.Errorf("Unknown exception occoured when encoding Sega Auth Key! %v", err)
		}
		return "", false
	}
	return tok, true
}
