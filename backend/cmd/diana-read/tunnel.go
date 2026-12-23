package main

import (
	"bytes"
	"fmt"
	"net"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

// sshTunnel is an "ssh -N -L" child process that forwards a free local
// port to the database on a remote host. It runs the system ssh so host
// aliases, keys and agents from ~/.ssh/config work as they do in a shell.
type sshTunnel struct {
	Port   int
	cmd    *exec.Cmd
	done   chan struct{}
	stderr *lockedBuffer
}

type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return strings.TrimSpace(l.b.String())
}

// openTunnel starts ssh to host forwarding 127.0.0.1:<free port> to remote
// (host:port as seen from the ssh server) and waits until the local port
// accepts connections.
func openTunnel(host, remote string, timeout time.Duration) (*sshTunnel, error) {
	if host == "" || strings.HasPrefix(host, "-") {
		return nil, fmt.Errorf("--ssh %q: invalid host", host)
	}
	if strings.HasPrefix(remote, "-") {
		return nil, fmt.Errorf("--ssh-db %q: invalid remote address", remote)
	}
	if _, _, err := net.SplitHostPort(remote); err != nil {
		return nil, fmt.Errorf("--ssh-db %q: %v", remote, err)
	}
	port, err := freePort()
	if err != nil {
		return nil, err
	}
	t := &sshTunnel{Port: port, done: make(chan struct{}), stderr: &lockedBuffer{}}
	t.cmd = exec.Command("ssh", "-N",
		"-o", "ExitOnForwardFailure=yes",
		"-o", "BatchMode=yes",
		"-o", "ServerAliveInterval=30",
		"-L", "127.0.0.1:"+strconv.Itoa(port)+":"+remote,
		"--", host)
	t.cmd.Stdin = nil
	t.cmd.Stdout = nil
	t.cmd.Stderr = t.stderr
	if err := t.cmd.Start(); err != nil {
		return nil, fmt.Errorf("starting ssh: %v", err)
	}
	go func() { _ = t.cmd.Wait(); close(t.done) }()

	addr := net.JoinHostPort("127.0.0.1", strconv.Itoa(port))
	deadline := time.Now().Add(timeout)
	for {
		select {
		case <-t.done:
			return nil, fmt.Errorf("ssh %s exited before the tunnel was up: %s", host, orNone(t.stderr.String()))
		default:
		}
		if c, err := net.DialTimeout("tcp", addr, 500*time.Millisecond); err == nil {
			c.Close()
			return t, nil
		}
		if time.Now().After(deadline) {
			t.Close()
			return nil, fmt.Errorf("ssh tunnel to %s not up after %s: %s", host, timeout, orNone(t.stderr.String()))
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// Stderr is what ssh printed so far (e.g. "administratively prohibited"
// when the server has AllowTcpForwarding no).
func (t *sshTunnel) Stderr() string { return t.stderr.String() }

// Close stops ssh and waits for it to exit.
func (t *sshTunnel) Close() {
	select {
	case <-t.done:
		return
	default:
	}
	_ = t.cmd.Process.Signal(os.Interrupt)
	select {
	case <-t.done:
	case <-time.After(3 * time.Second):
		_ = t.cmd.Process.Kill()
		<-t.done
	}
}

func freePort() (int, error) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port, nil
}

func orNone(s string) string {
	if s == "" {
		return "(no output)"
	}
	return s
}
