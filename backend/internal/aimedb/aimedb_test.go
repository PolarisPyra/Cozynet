package aimedb

import (
	"context"
	"crypto/aes"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"

	"github.com/golang-jwt/jwt/v5"
)

const testKey = "Copyright(C)SEGA"

var testSecret = []byte("0123456789abcdef0123456789abcdef")

func startServer(t *testing.T, withDB bool) (*Server, *db.DB, string) {
	cfg := config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{"log_dir": t.TempDir()},
		"aimedb": map[string]any{"key": testKey, "id_secret": base64.StdEncoding.EncodeToString(testSecret), "id_lifetime_seconds": 3600},
	}))
	d := &db.DB{Log: logging.Nop()}
	if withDB {
		dsn := os.Getenv("DIANA_TEST_PG")
		if dsn == "" {
			t.Skip("DIANA_TEST_PG not set")
		}
		var err error
		if d, err = db.OpenDSN(context.Background(), dsn, logging.New("", "", "Database", logging.Info)); err != nil {
			t.Fatal(err)
		}
		if _, err := d.MigrateUp(context.Background(), 0); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Close)
	}
	s, err := New(cfg, store.New(d, cfg))
	if err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go s.Serve(ln)
	t.Cleanup(func() { s.Close() })
	return s, d, ln.Addr().String()
}

func packet(cmd uint16, body []byte) []byte {
	h := &Header{Magic: 0xa13e, ProtocolVer: 0x3087, Cmd: cmd, Length: uint16(HeaderSize + len(body)), Status: 1,
		GameID: "SDBT", StoreID: 0x1234, KeychipID: "A69E01A8888"}
	b, _ := h.Make()
	return append(b, body...)
}

func crypt(t *testing.T, data []byte, enc bool) []byte {
	block, _ := aes.NewCipher([]byte(testKey))
	out, err := ecb(block, data, enc)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// exchange sends one encrypted packet and reads an encrypted reply of n bytes.
func exchange(t *testing.T, c net.Conn, pkt []byte, n int) []byte {
	t.Helper()
	if _, err := c.Write(crypt(t, pkt, true)); err != nil {
		t.Fatal(err)
	}
	c.SetReadDeadline(time.Now().Add(5 * time.Second))
	buf := make([]byte, n)
	if _, err := io.ReadFull(c, buf); err != nil {
		t.Fatalf("read reply: %v", err)
	}
	return crypt(t, buf, false)
}

func checkHeader(t *testing.T, resp []byte, cmd, length, status uint16) {
	t.Helper()
	h, err := ParseHeader(resp)
	if err != nil {
		t.Fatal(err)
	}
	if h.Cmd != cmd || h.Length != length || h.Status != status || h.GameID != "SDBT" || h.KeychipID != "A69E01A8888" || h.StoreID != 0x1234 || h.ProtocolVer != 0x3087 {
		t.Fatalf("header %s, want cmd 0x%x length 0x%x status %d", h.repr(), cmd, length, status)
	}
}

func lookupBody(ac string, serial uint32) []byte {
	b, _ := hex.DecodeString(ac)
	b = append(b, 0, 0) // company, firmware
	return binary.LittleEndian.AppendUint32(b, serial)
}

func TestHelloAndBadHeader(t *testing.T) {
	_, _, addr := startServer(t, false)
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	checkHeader(t, exchange(t, c, packet(0x64, nil), 0x20), 0x65, 0x20, 1)

	// A bad magic is answered with the default response on the same connection.
	bad := packet(0x64, nil)
	bad[0] = 0
	resp := exchange(t, c, bad, 0x20)
	h, _ := ParseHeader(resp)
	if h == nil || h.Cmd != 0 || h.GameID != "SXXX" || h.KeychipID != "A69E01A8888" || h.ProtocolVer != 0x3087 {
		t.Fatalf("default response %x", resp)
	}
	checkHeader(t, exchange(t, c, packet(0x64, nil), 0x20), 0x65, 0x20, 1)

	// An unknown command closes the connection.
	c.Write(crypt(t, packet(0x55, nil), true))
	c.SetReadDeadline(time.Now().Add(5 * time.Second))
	if n, err := c.Read(make([]byte, 16)); err == nil {
		t.Fatalf("connection still open, read %d bytes", n)
	}
}

func TestLookupRegisterFelica(t *testing.T) {
	s, d, addr := startServer(t, true)
	ctx := context.Background()
	const ac = "01035000000000098710"
	const idm = uint64(0x012E4CD8A30A8C2B)
	idmAC := fmt.Sprintf("%020d", idm)
	cleanup := func() {
		for _, code := range []string{ac, idmAC} {
			if row := d.One(ctx, "SELECT \"user\" FROM aime_card WHERE access_code = $1", code); row != nil {
				d.Run(ctx, "DELETE FROM aime_card WHERE access_code = $1", code)
				d.Run(ctx, "DELETE FROM aime_user WHERE id = $1", row.Int("user"))
			}
		}
	}
	cleanup()
	t.Cleanup(cleanup)

	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	checkHeader(t, exchange(t, c, packet(0x64, nil), 0x20), 0x65, 0x20, 1)

	// Unknown card: user_id -1.
	resp := exchange(t, c, packet(0x04, lookupBody(ac, 0x11223344)), 0x30)
	checkHeader(t, resp, 0x06, 0x30, 1)
	if uid := int32(binary.LittleEndian.Uint32(resp[0x20:])); uid != -1 {
		t.Fatalf("lookup before register: %d", uid)
	}

	// Register.
	resp = exchange(t, c, packet(0x05, lookupBody(ac, 0x11223344)), 0x30)
	checkHeader(t, resp, 0x06, 0x30, 1)
	uid := int64(int32(binary.LittleEndian.Uint32(resp[0x20:])))
	if uid <= 0 {
		t.Fatalf("register: %d", uid)
	}
	card := d.One(ctx, "SELECT * FROM aime_card WHERE access_code = $1", ac)
	if card == nil || card.Int("user") != uid || card.Int("chip_id") != 0x11223344 {
		t.Fatalf("card row %v", card)
	}

	// Lookup finds it now.
	resp = exchange(t, c, packet(0x04, lookupBody(ac, 0x04030201)), 0x30)
	if got := int64(int32(binary.LittleEndian.Uint32(resp[0x20:]))); got != uid {
		t.Fatalf("lookup after register: %d want %d", got, uid)
	}

	// lookup_ex returns a JWT signed with the id secret.
	s.now = func() time.Time { return time.Unix(1700000000, 0) }
	resp = exchange(t, c, packet(0x0F, lookupBody(ac, 0x04030201)), 0x130)
	checkHeader(t, resp, 0x10, 0x130, 1)
	if got := int64(int32(binary.LittleEndian.Uint32(resp[0x20:]))); got != uid {
		t.Fatalf("lookup_ex: %d", got)
	}
	tok := strings.TrimRight(string(resp[0x28:0x128]), "\x00")
	claims := jwt.MapClaims{}
	p := jwt.NewParser(jwt.WithoutClaimsValidation())
	if _, err := p.ParseWithClaims(tok, claims, func(*jwt.Token) (any, error) { return testSecret, nil }); err != nil {
		t.Fatalf("token %q: %v", tok, err)
	}
	if fmt.Sprint(claims["aime_id"]) != fmt.Sprint(uid) || claims["game"] != "SDBT" || claims["keychip_id"] != "A69E01A8888" ||
		fmt.Sprint(claims["place_id"]) != "4660" || fmt.Sprint(claims["exp"]) != "1.7000036e+09" {
		t.Fatalf("claims %v", claims)
	}
	payload, _ := base64.RawURLEncoding.DecodeString(strings.Split(tok, ".")[1])
	if !strings.HasPrefix(string(payload), `{"aime_id":`) {
		t.Fatalf("payload order %s", payload)
	}

	// FeliCa lookup of an unknown IDm: the access code derived from it.
	fb := binary.BigEndian.AppendUint64(nil, idm)
	fb = binary.BigEndian.AppendUint64(fb, 0x00F1000000014300)
	resp = exchange(t, c, packet(0x01, fb), 0x30)
	checkHeader(t, resp, 0x03, 0x30, 1)
	if got := hex.EncodeToString(resp[0x24:0x2E]); got != idmAC {
		t.Fatalf("felica access code %s want %s", got, idmAC)
	}

	// Goodbye closes the connection.
	c.Write(crypt(t, packet(0x66, nil), true))
	c.SetReadDeadline(time.Now().Add(5 * time.Second))
	if _, err := c.Read(make([]byte, 16)); err == nil {
		t.Fatal("connection still open after goodbye")
	}
}

// TestIdleTimeout checks that a connection that sends nothing is closed after
// IdleTimeout, while one that keeps talking stays usable.
func TestIdleTimeout(t *testing.T) {
	s, _, addr := startServer(t, false)
	if s.IdleTimeout != DefaultIdleTimeout || s.WriteTimeout != DefaultWriteTimeout {
		t.Fatalf("defaults: idle %v write %v", s.IdleTimeout, s.WriteTimeout)
	}
	s.IdleTimeout = 300 * time.Millisecond

	idle, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer idle.Close()
	start := time.Now()
	idle.SetReadDeadline(time.Now().Add(5 * time.Second))
	if _, err := idle.Read(make([]byte, 1)); err != io.EOF {
		t.Fatalf("idle connection: read err %v, want EOF from the server closing it", err)
	}
	if d := time.Since(start); d > 3*time.Second {
		t.Fatalf("idle connection closed after %v", d)
	}

	// A hello every 200ms (under the 300ms limit) keeps the connection open.
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	for i := 0; i < 4; i++ {
		resp := exchange(t, c, packet(0x64, nil), HeaderSize)
		checkHeader(t, resp, 0x65, HeaderSize, 1)
		time.Sleep(200 * time.Millisecond)
	}
}
