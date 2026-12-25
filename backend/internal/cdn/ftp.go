// Package cdn uploads the images the importers extract to an FTP storage
// (for example a Bunny storage zone), skipping files that already exist.
package cdn

import (
	"bufio"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/textproto"
	"os"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Client is a minimal FTP client: passive mode, binary transfers and,
// with TLS set, explicit FTPS (AUTH TLS, PROT P) as FileZilla uses it.
type Client struct {
	mlsd    bool // server lists MLST in FEAT
	host    string
	conn    net.Conn
	tp      *textproto.Conn
	tlsConf *tls.Config // nil: plain FTP
	timeout time.Duration
	opts    Options
}

// Options configure Dial, NewBunny and Open.
type Options struct {
	Protocol string // "", "auto", "bunny", "ftp"
	Host     string
	Port     int
	User     string
	Password string
	TLS      bool
	Timeout  time.Duration
	// TLSConfig overrides the default (ServerName = Host); tests use it.
	TLSConfig *tls.Config
	// BaseURL overrides https://<Host> for Bunny HTTP; tests use it.
	BaseURL string
}

// Dial connects and logs in.
func Dial(o Options) (*Client, error) {
	if o.Timeout == 0 {
		o.Timeout = 30 * time.Second
	}
	addr := net.JoinHostPort(o.Host, strconv.Itoa(o.Port))
	conn, err := net.DialTimeout("tcp", addr, o.Timeout)
	if err != nil {
		return nil, err
	}
	c := &Client{host: o.Host, conn: conn, tp: textproto.NewConn(conn), timeout: o.Timeout, opts: o}
	if _, _, err := c.read(220); err != nil {
		c.conn.Close()
		return nil, fmt.Errorf("greeting: %w", err)
	}
	if o.TLS {
		if _, err := c.cmd(234, "AUTH TLS"); err != nil {
			c.conn.Close()
			return nil, fmt.Errorf("AUTH TLS: %w", err)
		}
		conf := o.TLSConfig
		if conf == nil {
			conf = &tls.Config{ServerName: o.Host}
		}
		conf = conf.Clone()
		if conf.ClientSessionCache == nil {
			// Many servers want the data connections to resume the
			// control connection's TLS session.
			conf.ClientSessionCache = tls.NewLRUClientSessionCache(8)
		}
		tc := tls.Client(conn, conf)
		_ = tc.SetDeadline(time.Now().Add(o.Timeout))
		if err := tc.Handshake(); err != nil {
			conn.Close()
			return nil, fmt.Errorf("TLS handshake: %w", err)
		}
		c.conn, c.tp, c.tlsConf = tc, textproto.NewConn(tc), conf
	}
	code, msg, err := c.send("USER " + o.User)
	if err == nil && code == 331 {
		code, msg, err = c.send("PASS " + o.Password)
	}
	if err != nil {
		c.Close()
		return nil, err
	}
	if code != 230 {
		c.Close()
		return nil, fmt.Errorf("login failed: %d %s", code, msg)
	}
	if o.TLS {
		// After login: Bunny forgets PROT P sent before USER and then
		// sends empty listings.
		for _, line := range []string{"PBSZ 0", "PROT P"} {
			if _, err := c.cmd(200, line); err != nil {
				c.Close()
				return nil, err
			}
		}
	}
	if _, err := c.cmd(200, "TYPE I"); err != nil {
		c.Close()
		return nil, err
	}
	// Only try MLSD when FEAT lists it. A rejected MLSD still leaves the
	// passive data connection open, and Bunny then hands it to the next
	// LIST, which comes back empty and never gets its 226.
	if code, msg, err := c.send("FEAT"); err != nil {
		c.Close()
		return nil, err
	} else if code == 211 {
		for _, l := range strings.Split(msg, "\n") {
			if strings.HasPrefix(strings.ToUpper(strings.TrimSpace(l)), "MLST") {
				c.mlsd = true
			}
		}
	}
	return c, nil
}

// Close sends QUIT and closes the connection.
func (c *Client) Close() error {
	_, _, _ = c.send("QUIT")
	return c.conn.Close()
}

func (c *Client) send(line string) (int, string, error) {
	if strings.ContainsAny(line, "\r\n\x00") {
		return 0, "", errors.New("ftp: command contains CR/LF or NUL")
	}
	_ = c.conn.SetDeadline(time.Now().Add(c.timeout))
	if debug {
		shown := line
		if strings.HasPrefix(line, "PASS ") {
			shown = "PASS ****"
		}
		fmt.Fprintf(os.Stderr, "ftp> %s\n", shown)
	}
	if err := c.tp.PrintfLine("%s", line); err != nil {
		return 0, "", err
	}
	return c.read(0)
}

func (c *Client) read(expect int) (int, string, error) {
	_ = c.conn.SetDeadline(time.Now().Add(c.timeout))
	code, msg, err := c.readReply()
	if err == nil && expect != 0 && code != expect {
		err = &textproto.Error{Code: code, Msg: msg}
	}
	if debug {
		fmt.Fprintf(os.Stderr, "ftp< %d %s (err=%v)\n", code, msg, err)
	}
	return code, msg, err
}

// readReply reads one reply, which may span lines ("220-..." up to "220 ...").
// textproto's ReadResponse is not used because it rejects Bunny's 426, which
// has a tab after the code.
func (c *Client) readReply() (int, string, error) {
	line, err := c.tp.ReadLine()
	if err != nil {
		return 0, "", err
	}
	if len(line) < 3 {
		return 0, "", fmt.Errorf("ftp: bad reply %q", line)
	}
	num, rest := line[:3], line[3:]
	code, err := strconv.Atoi(num)
	if err != nil || code < 100 || (rest != "" && !strings.ContainsRune(" \t-", rune(rest[0]))) {
		return 0, "", fmt.Errorf("ftp: bad reply %q", line)
	}
	if rest == "" {
		return code, "", nil
	}
	msg := rest[1:]
	for more := rest[0] == '-'; more; {
		if line, err = c.tp.ReadLine(); err != nil {
			return 0, "", err
		}
		if end, ok := strings.CutPrefix(line, num); ok && (end == "" || end[0] == ' ' || end[0] == '\t') {
			line, more = strings.TrimLeft(end, " \t"), false
		}
		msg += "\n" + line
	}
	return code, msg, nil
}

// debug prints the control connection dialogue (DIANA_FTP_DEBUG=1).
var debug = os.Getenv("DIANA_FTP_DEBUG") != ""

// cmd sends line and wants exactly the reply code expect.
func (c *Client) cmd(expect int, line string) (string, error) {
	code, msg, err := c.send(line)
	if err != nil {
		return "", err
	}
	if code != expect {
		verb, _, _ := strings.Cut(line, " ")
		if verb == "PASS" {
			line = "PASS ****"
		}
		return "", &ReplyError{Cmd: line, Code: code, Msg: msg}
	}
	return msg, nil
}

// dataConn opens a passive data connection (EPSV, then PASV). The host
// of the control connection is used, as FileZilla does, since servers
// behind NAT often announce a private address in PASV.
func (c *Client) dataConn() (net.Conn, error) {
	host, _, _ := net.SplitHostPort(c.conn.RemoteAddr().String())
	var port int
	if msg, err := c.cmd(229, "EPSV"); err == nil {
		i, j := strings.Index(msg, "(|||"), strings.LastIndex(msg, "|)")
		if i < 0 || j < i+4 {
			return nil, fmt.Errorf("EPSV reply %q", msg)
		}
		port, err = strconv.Atoi(msg[i+4 : j])
		if err != nil {
			return nil, fmt.Errorf("EPSV reply %q", msg)
		}
	} else {
		msg, err := c.cmd(227, "PASV")
		if err != nil {
			return nil, err
		}
		i, j := strings.Index(msg, "("), strings.Index(msg, ")")
		if i < 0 || j < i {
			return nil, fmt.Errorf("PASV reply %q", msg)
		}
		f := strings.Split(msg[i+1:j], ",")
		if len(f) != 6 {
			return nil, fmt.Errorf("PASV reply %q", msg)
		}
		hi, _ := strconv.Atoi(strings.TrimSpace(f[4]))
		lo, _ := strconv.Atoi(strings.TrimSpace(f[5]))
		port = hi<<8 | lo
	}
	dc, err := net.DialTimeout("tcp", net.JoinHostPort(host, strconv.Itoa(port)), c.timeout)
	if err != nil {
		return nil, err
	}
	if c.tlsConf != nil {
		return &pendingTLS{Conn: tls.Client(dc, c.tlsConf)}, nil
	}
	return dc, nil
}

// pendingTLS is a data connection whose TLS handshake runs in the
// background from the moment it is opened: some servers only answer the
// transfer command once the handshake is done, others only start it after
// the command, so neither order may block.
type pendingTLS struct {
	*tls.Conn
	once sync.Once
	done chan error
}

func (p *pendingTLS) start(timeout time.Duration) {
	p.once.Do(func() {
		p.done = make(chan error, 1)
		_ = p.Conn.SetDeadline(time.Now().Add(timeout))
		go func() { p.done <- p.Conn.Handshake() }()
	})
}

func (p *pendingTLS) wait() error {
	err := <-p.done
	p.done <- err
	return err
}

func (p *pendingTLS) Read(b []byte) (int, error) {
	if err := p.wait(); err != nil {
		return 0, err
	}
	return p.Conn.Read(b)
}

func (p *pendingTLS) Write(b []byte) (int, error) {
	if err := p.wait(); err != nil {
		return 0, err
	}
	return p.Conn.Write(b)
}

// endUpload tells the server that the file is complete but keeps the
// connection open. Closing it with TLS session tickets unread would reset
// it, and the server then drops the file (426).
func endUpload(dc net.Conn) error {
	if p, ok := dc.(*pendingTLS); ok {
		if err := p.CloseWrite(); err != nil {
			return err
		}
		dc = p.NetConn()
	}
	if t, ok := dc.(*net.TCPConn); ok {
		return t.CloseWrite()
	}
	return nil
}

// transfer runs a command that uses a data connection, which fn reads or
// writes. A download is closed before the 226 reply is read, an upload
// after it (see endUpload).
func (c *Client) transfer(line string, upload bool, fn func(net.Conn) error) error {
	dc, err := c.dataConn()
	if err != nil {
		return err
	}
	if p, ok := dc.(*pendingTLS); ok {
		p.start(c.timeout)
	}
	code, msg, err := c.send(line)
	if err != nil {
		dc.Close()
		return err
	}
	if code != 125 && code != 150 {
		dc.Close()
		return &ReplyError{Cmd: line, Code: code, Msg: msg}
	}
	if p, ok := dc.(*pendingTLS); ok {
		if err := p.wait(); err != nil {
			dc.Close()
			c.read(0)
			return fmt.Errorf("%s: data connection TLS: %w", line, err)
		}
	}
	_ = dc.SetDeadline(time.Now().Add(10 * c.timeout))
	t0 := time.Now()
	ferr := fn(dc)
	if debug {
		fmt.Fprintf(os.Stderr, "ftp: data done after %s (err=%v)\n", time.Since(t0).Round(time.Millisecond), ferr)
	}
	var cerr error
	if upload && ferr == nil {
		ferr = endUpload(dc)
		code, msg, err = c.read(0)
		dc.Close()
	} else {
		cerr = dc.Close()
		code, msg, err = c.read(0)
	}
	if debug {
		fmt.Fprintf(os.Stderr, "ftp: data closed (err=%v)\n", cerr)
	}
	switch {
	case ferr != nil && err == nil && code >= 400:
		return &ReplyError{Cmd: line, Code: code, Msg: msg} // the server says why
	case ferr != nil:
		return ferr
	case cerr != nil:
		return cerr
	case err != nil:
		return err
	case code != 226 && code != 250:
		return &ReplyError{Cmd: line, Code: code, Msg: msg}
	}
	return nil
}

// ReplyError is an unexpected FTP reply.
type ReplyError struct {
	Cmd  string
	Code int
	Msg  string
}

func (e *ReplyError) Error() string { return fmt.Sprintf("%s: %d %s", e.Cmd, e.Code, e.Msg) }

// List returns the names in dir (files and folders) with their sizes, -1
// if the server gives none. A folder that does not exist gives an empty list.
func (c *Client) List(dir string) (map[string]int64, error) {
	entries, err := c.ListEntries(dir)
	if err != nil {
		return nil, err
	}
	names := make(map[string]int64, len(entries))
	for k, e := range entries {
		names[k] = e.Size
	}
	return names, nil
}

// ListEntries returns the entries in dir with their sizes and directory flag.
// A folder that does not exist gives an empty map.
func (c *Client) ListEntries(dir string) (map[string]Entry, error) {
	entries := map[string]Entry{}
	read := func(line string, parse func(string) (string, Entry)) error {
		return c.transfer(line, false, func(dc net.Conn) error {
			sc := bufio.NewScanner(dc)
			sc.Buffer(make([]byte, 0, 64*1024), 1<<20)
			for sc.Scan() {
				if debug && len(entries) < 3 {
					fmt.Fprintf(os.Stderr, "ftp data: %q\n", sc.Text())
				}
				if n, e := parse(strings.TrimRight(sc.Text(), "\r")); n != "" && n != "." && n != ".." {
					entries[n] = e
				}
			}
			return sc.Err()
		})
	}
	parseList := func(l string) (string, Entry) {
		name, size := parseListLine(l)
		return name, Entry{Size: size, IsDir: strings.HasPrefix(l, "d")}
	}
	// Bunny rejects path arguments to MLSD/NLST/LIST (450), so change into
	// the folder and list it without one. A folder that is missing is empty.
	code, msg, err := c.send("CWD " + dir)
	if err != nil {
		return nil, err
	}
	if code == 550 || code == 450 {
		return entries, nil
	}
	if code != 250 {
		return nil, fmt.Errorf("CWD %s: %d %s", dir, code, msg)
	}
	if !c.mlsd {
		err = read("LIST", parseList)
		if re, ok := err.(*ReplyError); ok && re.Code == 550 {
			return map[string]Entry{}, nil
		}
		return entries, err
	}
	err = read("MLSD", func(l string) (string, Entry) {
		facts, name, _ := strings.Cut(l, " ")
		e := Entry{Size: -1}
		for _, f := range strings.Split(facts, ";") {
			k, v, _ := strings.Cut(f, "=")
			switch {
			case strings.EqualFold(k, "size"):
				if n, err := strconv.ParseInt(v, 10, 64); err == nil {
					e.Size = n
				}
			case strings.EqualFold(k, "type"):
				e.IsDir = strings.EqualFold(v, "dir") || strings.EqualFold(v, "cdir") || strings.EqualFold(v, "pdir")
			}
		}
		return name, e
	})
	if re, ok := err.(*ReplyError); ok && re.Code >= 400 && re.Code != 550 {
		// No MLSD: parse a Unix-style LIST. (NLST is skipped on purpose:
		// Bunny opens its data connection but never sends the 226.)
		entries = map[string]Entry{}
		err = read("LIST", parseList)
	}
	if re, ok := err.(*ReplyError); ok && re.Code == 550 {
		return map[string]Entry{}, nil
	}
	return entries, err
}

// MkdirAll creates dir and its parents; existing folders are fine.
func (c *Client) MkdirAll(dir string) error {
	cur := ""
	if strings.HasPrefix(dir, "/") {
		cur = "/"
	}
	for _, part := range strings.Split(strings.Trim(dir, "/"), "/") {
		if part == "" {
			continue
		}
		cur = path.Join(cur, part)
		code, msg, err := c.send("MKD " + cur)
		if err != nil {
			return err
		}
		if code != 257 && code != 550 && code != 521 {
			return fmt.Errorf("MKD %s: %d %s", cur, code, msg)
		}
	}
	return nil
}

// Store uploads r to the remote file name.
func (c *Client) Store(name string, r io.Reader) error {
	return c.transfer("STOR "+name, true, func(dc net.Conn) error {
		_, err := io.Copy(dc, r)
		return err
	})
}

// Delete removes the remote file name. A missing file (550) is not an error.
func (c *Client) Delete(name string) error {
	code, msg, err := c.send("DELE " + name)
	if err != nil {
		return err
	}
	if code == 250 || code == 550 {
		return nil
	}
	return &ReplyError{Cmd: "DELE " + name, Code: code, Msg: msg}
}

// parseListLine returns the name and size from a Unix "ls -l" style LIST line
// ("drwxr-xr-x 2 user group 4096 Sep 28 2025 name"), or "" if it isn't one.
func parseListLine(l string) (name string, size int64) {
	rest := l
	size = -1
	for i := 0; i < 8; i++ {
		rest = strings.TrimLeft(rest, " ")
		sp := strings.IndexByte(rest, ' ')
		if sp < 0 {
			return "", -1
		}
		if i == 4 {
			if n, err := strconv.ParseInt(rest[:sp], 10, 64); err == nil {
				size = n
			}
		}
		rest = rest[sp:]
	}
	name = strings.TrimLeft(rest, " ")
	if strings.HasPrefix(l, "l") {
		name, _, _ = strings.Cut(name, " -> ")
	}
	return name, size
}
